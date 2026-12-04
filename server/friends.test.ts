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
  return async (login: string, body?: object, claimedLogin = login, query = '') => {
    now++;
    return friends(
      d,
      new Request('https://eat.example/api/friends' + query, {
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

describe('private shared items', () => {
  it('delivers a sanitized copy once and only to the selected confirmed friend', async () => {
    const changes: string[][] = [];
    const request = setup((ids) => changes.push(ids));
    const food = {
      name: 'Творог',
      per100g: { kcal: 90, protein: 18, fat: 1, carbs: 3 },
      servings: [],
    };
    const share = {
      action: 'send_share',
      login: 'boris',
      requestId: '7bb28a22-f56a-4c5a-bb6d-b7705323e86c',
      item: { kind: 'food', food: { ...food, store: 'личное поле', price: 150, useCount: 15 } },
    };
    await request('anna', { action: 'invite', login: 'boris' });
    expect((await request('anna', share)).status).toBe(403);
    await request('boris', { action: 'accept', login: 'anna' });
    await request('anna', { action: 'invite', login: 'vera' });
    await request('vera', { action: 'accept', login: 'anna' });
    const count = changes.length;
    const responses = await Promise.all([request('anna', share), request('anna', share)]);
    expect(responses.map(({ status }) => status)).toEqual([200, 200]);
    expect(changes.slice(count)).toEqual([[changes[0]?.[1]]]);
    const { shares } = (await (await request('boris')).json()) as FriendsView;
    expect(shares).toEqual([
      {
        id: expect.stringMatching(/^[a-f0-9]{64}$/),
        login: 'anna',
        createdAt: expect.any(Number),
        item: { kind: 'food', food },
      },
    ]);
    for (const login of ['anna', 'vera']) {
      expect(await (await request(login)).json()).not.toHaveProperty('shares');
    }
    const dismiss = { action: 'dismiss_share', id: shares?.[0]?.id };
    await request('vera', dismiss);
    expect(await (await request('boris')).json()).toHaveProperty('shares');
    await request('boris', dismiss);
    expect(await (await request('boris')).json()).not.toHaveProperty('shares');
    await request('boris', { action: 'remove', login: 'anna' });
    expect((await request('anna', share)).status).toBe(403);
  });

  it('rejects malformed nutrition and oversized requests', async () => {
    const request = setup();
    await request('anna', { action: 'invite', login: 'boris' });
    await request('boris', { action: 'accept', login: 'anna' });
    const share = {
      action: 'send_share',
      login: 'boris',
      requestId: '7bb28a22-f56a-4c5a-bb6d-b7705323e86c',
    };
    const invalid = await request('anna', {
      ...share,
      item: { kind: 'food', food: { name: 'Творог', servings: [], per100g: { kcal: -5 } } },
    });
    expect(await invalid.json()).toEqual({ error: 'invalid_share' });
    const oversized = await request('anna', { ...share, item: 'я'.repeat(17000) });
    expect(oversized.status).toBe(400);
    expect(await (await request('boris')).json()).not.toHaveProperty('shares');
  });
});

it('returns mobile notification types only to the authenticated recipient', async () => {
  const request = setup();
  const read = (login: string) => request(login, undefined, login, '?notifications=1');
  await request('anna', { action: 'invite', login: 'boris' });
  expect(await (await read('boris')).json()).toEqual({
    notifications: [{ id: expect.stringMatching(/^invite\/anna\//), kind: 'invite' }],
  });
  await request('boris', { action: 'accept', login: 'anna' });
  await request('anna', {
    action: 'send_share',
    login: 'boris',
    requestId: '7bb28a22-f56a-4c5a-bb6d-b7705323e86c',
    item: {
      kind: 'food',
      food: {
        name: 'Творог',
        per100g: { kcal: 90, protein: 18, fat: 1, carbs: 3 },
        servings: [],
      },
    },
  });
  expect(await (await read('boris')).json()).toEqual({
    notifications: [{ id: expect.stringMatching(/^share\/[a-f0-9]{64}$/), kind: 'food' }],
  });
  expect(await (await read('anna')).json()).toEqual({ notifications: [] });
  expect(await (await read('vera')).json()).toEqual({ notifications: [] });
  expect((await request('vera', undefined, 'boris', '?notifications=1')).status).toBe(401);
});
