import { isValidLogin, normalizeLogin, userIdFor } from './auth.js';
import { readCreds, userOf } from './handlers.js';
import { json, readJson } from './http.js';
import { milestones } from '../src/features/friends/types.js';
import type { Contact, FeedPost, FriendPost, Milestone } from '../src/features/friends/types.js';
import type { Deps } from './types.js';

const CONTACT_LIMIT = 32;
const POST_LIMIT = 18;
const FEED_LIMIT = 40;
const POST_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const pathFor = (id: string) => `friends/${id}.json`;

type Profile = { contacts: Record<string, Contact>; posts: FriendPost[] };
const parse = (raw: string | null): Profile =>
  raw ? (JSON.parse(raw) as Profile) : { contacts: {}, posts: [] };

function recent(posts: FriendPost[], now: number) {
  return posts.filter(({ createdAt }) => createdAt > now - POST_AGE_MS);
}

async function view(d: Deps, id: string, login: string, me: Profile): Promise<Response> {
  const now = d.now();
  const contacts = Object.values(me.contacts).sort((a, b) => b.since - a.since);
  const friends = Object.entries(me.contacts).filter(([, c]) => c.status === 'accepted');
  const snapshots =
    (await d.store.getMany?.(friends.map(([id]) => pathFor(id)))) ??
    (await Promise.all(friends.map(([id]) => d.store.get(pathFor(id)))));
  const mine: FeedPost[] = recent(me.posts, now).map((post) => ({ ...post, login, mine: true }));
  const posts: FeedPost[] = [];
  const latestFirst = (a: FeedPost, b: FeedPost) => b.createdAt - a.createdAt;
  for (const [i, [, contact]] of friends.entries()) {
    if (!snapshots[i]) continue;
    const friend = parse(snapshots[i] ?? null);
    const reciprocal = friend.contacts[id];
    if (reciprocal?.status !== 'accepted' || reciprocal.since !== contact.since) continue;
    for (const post of recent(friend.posts, now)) {
      if (post.createdAt > contact.since)
        posts.push({ ...post, login: contact.login, mine: false });
    }
  }
  return json({
    contacts,
    posts: [...mine, ...posts.sort(latestFirst).slice(0, FEED_LIMIT - mine.length)].sort(
      latestFirst,
    ),
  });
}

function validDate(date: unknown, now: number): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const millis = Date.parse(date);
  return (
    Number.isFinite(millis) &&
    new Date(millis).toISOString().slice(0, 10) === date &&
    Math.abs(millis - now) < 2 * 24 * 60 * 60 * 1000
  );
}

export async function friends(
  d: Deps,
  req: Request,
  onChange?: (ids: string[]) => void,
): Promise<Response> {
  const id = await userOf(d, req);
  const login = normalizeLogin(req.headers.get('x-account-login') ?? '');
  if (!id || !isValidLogin(login) || userIdFor(d.secret, login) !== id)
    return json({ error: 'unauthorized' }, 401);
  const store = d.store;
  if (!store.compareAndSet) return json({ error: 'unavailable' }, 503);
  const mine = pathFor(id);
  if (req.method === 'GET') return view(d, id, login, parse(await store.get(mine)));

  const body = await readJson(req);
  if (!body) return json({ error: 'bad_request' }, 400);
  const now = d.now();
  const action = body.action;
  if (action === 'publish' || action === 'withdraw') {
    const milestone = body.milestone as Milestone;
    const date = body.date;
    if (!milestones.includes(milestone) || typeof date !== 'string' || date.length !== 10)
      return json({ error: 'bad_request' }, 400);
    if (action === 'publish' && !validDate(date, now)) return json({ error: 'bad_request' }, 400);
    for (let attempt = 0; attempt < 4; attempt++) {
      const old = await store.get(mine);
      const me = parse(old);
      const exists = me.posts.some((p) => p.date === date && p.milestone === milestone);
      if (action === 'publish') {
        if (exists) return json({ ok: true });
        if (!Object.values(me.contacts).some((c) => c.status === 'accepted'))
          return json({ error: 'no_friends' }, 409);
        me.posts = [{ milestone, date, createdAt: now }, ...recent(me.posts, now)].slice(
          0,
          POST_LIMIT,
        );
      } else {
        if (!exists) return json({ ok: true });
        me.posts = me.posts.filter((p) => p.date !== date || p.milestone !== milestone);
      }
      if (await store.compareAndSet([{ path: mine, previous: old, next: JSON.stringify(me) }])) {
        onChange?.([
          id,
          ...Object.entries(me.contacts)
            .filter(([, contact]) => contact.status === 'accepted')
            .map(([friendId]) => friendId),
        ]);
        return json({ ok: true });
      }
    }
    return json({ error: 'try_again' }, 409);
  }

  if (action !== 'invite' && action !== 'accept' && action !== 'remove')
    return json({ error: 'bad_request' }, 400);
  const otherLogin = normalizeLogin(typeof body.login === 'string' ? body.login : '');
  if (!isValidLogin(otherLogin) || otherLogin === login) return json({ error: 'bad_login' }, 400);
  const otherId = userIdFor(d.secret, otherLogin);
  const theirs = pathFor(otherId);
  if (action === 'invite' && !(await readCreds(d, otherId)))
    return json({ error: 'not_found' }, 404);

  for (let attempt = 0; attempt < 4; attempt++) {
    const [oldMine, oldTheirs] = await Promise.all([store.get(mine), store.get(theirs)]);
    const me = parse(oldMine);
    const other = parse(oldTheirs);
    const existing = me.contacts[otherId];
    if (action === 'remove') {
      if (!existing && !other.contacts[id]) return json({ ok: true });
      me.contacts = Object.fromEntries(
        Object.entries(me.contacts).filter(([key]) => key !== otherId),
      );
      other.contacts = Object.fromEntries(
        Object.entries(other.contacts).filter(([key]) => key !== id),
      );
    } else if (action === 'invite') {
      if (existing?.status === 'incoming') return json({ error: 'already_invited_you' }, 409);
      if (existing) return json({ ok: true });
      if (Object.keys(me.contacts).length >= CONTACT_LIMIT) return json({ error: 'limit' }, 409);
      if (Object.keys(other.contacts).length >= CONTACT_LIMIT)
        return json({ error: 'not_found' }, 404);
      me.contacts[otherId] = { login: otherLogin, status: 'outgoing', since: now };
      other.contacts[id] = { login, status: 'incoming', since: now };
    } else {
      if (existing?.status === 'accepted') return json({ ok: true });
      if (existing?.status !== 'incoming' || other.contacts[id]?.status !== 'outgoing')
        return json({ error: 'not_found' }, 404);
      me.contacts[otherId] = { login: otherLogin, status: 'accepted', since: now };
      other.contacts[id] = { login, status: 'accepted', since: now };
    }
    if (
      await store.compareAndSet([
        { path: mine, previous: oldMine, next: JSON.stringify(me) },
        { path: theirs, previous: oldTheirs, next: JSON.stringify(other) },
      ])
    ) {
      onChange?.([id, otherId]);
      return json({ ok: true });
    }
  }
  return json({ error: 'try_again' }, 409);
}
