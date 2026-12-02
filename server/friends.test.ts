import { describe, expect, it } from 'vitest';
import type { FriendsView } from '../src/features/friends/types';
import { createSession, userIdFor } from './auth';
import { friends } from './friends';
import type { Deps, Store } from './types';

function setup(onChange?: (ids: string[]) => void) {
  const files = new Map<string, string>();
  let now = Date.parse('2026-12-02T12:00:00Z');
  const store: Store = {
    get: async (path) => files.get(path) ?? null,
    put: async (path, body) => void files.set(path, body),
    compareAndSet: async (changes) => {
      if (changes.some(({ path, previous }) => (files.get(path) ?? null) !== previous))
        return false;
      for (const { path, next } of changes) files.set(path, next);
      return true;
    },
  };
  const d: Deps = { store, secret: 'friends-test-secret', now: () => now, signupOpen: true };
  const id = (login: string) => userIdFor(d.secret, login);
  for (const login of ['anna', 'boris', 'vera']) {
    files.set(`creds/${id(login)}.json`, JSON.stringify({ salt: 'salt', hash: 'hash' }));
  }
  return async (login: string, body?: object, claimedLogin = login) => {
    now++;
    return friends(
      d,
      new Request('https://eat.example/api/friends', {
        method: body ? 'POST' : 'GET',
        headers: {
          authorization: `Bearer ${createSession(d.secret, id(login), now)}`,
          'x-account-login': claimedLogin,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
      onChange,
    );
  };
}
const date = '2026-12-02';
const achievement = { action: 'publish', date, milestone: 'protein' };

describe('friends feed', () => {
  it('requires mutual approval, publishes an idempotent summary and hides it after removal', async () => {
    const changes: string[][] = [];
    const request = setup((ids) => changes.push(ids));
    expect((await request('anna', undefined, 'boris')).status).toBe(401);
    expect((await request('anna', achievement)).status).toBe(409);
    expect((await request('anna', { action: 'invite', login: 'boris' })).status).toBe(200);
    expect(await (await request('boris')).json()).toMatchObject({
      contacts: [{ login: 'anna', status: 'incoming' }],
      posts: [],
    });
    expect((await request('anna', { action: 'accept', login: 'boris' })).status).toBe(404);
    expect((await request('boris', { action: 'accept', login: 'anna' })).status).toBe(200);
    await Promise.all([
      request('anna', { ...achievement, calories: 2400, protein: 150, weight: 75 }),
      request('anna', achievement),
    ]);
    expect(changes).toHaveLength(3);
    expect(changes[0]).toHaveLength(2);
    expect(changes[2]).toEqual(changes[0]);
    expect(await (await request('boris')).json()).toEqual({
      contacts: [{ login: 'anna', status: 'accepted', since: expect.any(Number) }],
      posts: [
        { login: 'anna', mine: false, date, milestone: 'protein', createdAt: expect.any(Number) },
      ],
    });
    expect(await (await request('vera')).json()).toEqual({ contacts: [], posts: [] });

    expect((await request('boris', { action: 'remove', login: 'anna' })).status).toBe(200);
    expect(await (await request('boris')).json()).toEqual({ contacts: [], posts: [] });
    expect(await (await request('anna')).json()).toMatchObject({
      contacts: [],
      posts: [{ mine: true }],
    });
    await request('anna', { action: 'invite', login: 'boris' });
    await request('boris', { action: 'accept', login: 'anna' });
    expect(await (await request('boris')).json()).toMatchObject({ posts: [] });
    await request('anna', { ...achievement, action: 'withdraw' });
    expect(await (await request('anna')).json()).toMatchObject({ posts: [] });
  });

  it('merges concurrent invitations without overwriting either request', async () => {
    const request = setup();
    const replies = await Promise.all([
      request('anna', { action: 'invite', login: 'boris' }),
      request('anna', { action: 'invite', login: 'vera' }),
    ]);
    expect(replies.map((response) => response.status)).toEqual([200, 200]);
    const { contacts } = (await (await request('anna')).json()) as FriendsView;
    expect(contacts).toHaveLength(2);
    expect(contacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ login: 'vera', status: 'outgoing' }),
        expect.objectContaining({ login: 'boris', status: 'outgoing' }),
      ]),
    );
  });
});
