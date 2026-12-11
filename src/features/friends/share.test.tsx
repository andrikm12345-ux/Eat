import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { ACCOUNT } from '../../services/account';
import { saveSharedItem } from '../../services/sharedItems';
import { renderApp } from '../../test/renderApp';
import type { ReceivedShare } from './sharedItem';

const session = { login: 'boris', token: 'test.token' };
const per100g = { kcal: 100, protein: 6, fat: 2, carbs: 12 };
const food = { name: 'Бобы', per100g, servings: [{ label: 'Банка', grams: 200 }] };

async function signIn() {
  await repos.settings.set(ACCOUNT.login, session.login);
  await repos.settings.set(ACCOUNT.token, session.token);
}

afterEach(() => vi.unstubAllGlobals());

it('sends a food from My Foods to the selected confirmed friend', async () => {
  await signIn();
  await repos.foods.add({ ...food, source: 'user', verified: true, store: 'Магазин' });
  const request = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/api/friends' && options?.method === 'POST') return Response.json({ ok: true });
    if (url === '/api/friends')
      return Response.json({
        posts: [],
        contacts: [
          { login: 'anna', status: 'accepted' },
          { login: 'vera', status: 'incoming' },
        ],
      });
    return Response.json({}, { status: 404 });
  });
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('WebSocket', undefined);
  const user = userEvent.setup();
  await renderApp('/foods');
  await user.click(await screen.findByRole('button', { name: 'Действия: Бобы' }));
  await user.click(
    within(screen.getByRole('dialog', { name: 'Бобы' })).getByRole('button', {
      name: 'Поделиться',
    }),
  );
  const dialog = screen.getByRole('dialog', { name: ru.friends.shareItem });
  const select = await within(dialog).findByLabelText(ru.friends.chooseFriend);
  expect(within(dialog).queryByRole('option', { name: '@vera' })).toBeNull();
  await user.selectOptions(select, 'anna');
  await user.click(within(dialog).getByRole('button', { name: ru.friends.shareItem }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  const sent = request.mock.calls.find(
    ([path, options]) => path === '/api/friends' && options?.method === 'POST',
  );
  expect(JSON.parse(String(sent?.[1]?.body))).toEqual({
    action: 'send_share',
    login: 'anna',
    requestId: expect.any(String),
    item: { kind: 'food', food },
  });
});

it('opens an incoming recipe and saves an editable, deduplicated copy with its ingredients', async () => {
  await signIn();
  const recipe: ReceivedShare = {
    id: 'r1',
    login: 'anna',
    createdAt: Date.now(),
    item: {
      kind: 'recipe',
      name: 'Тушёные бобы',
      ingredients: [{ food, grams: 200 }],
      cookedWeightG: 160,
      servingsCount: 2,
      steps: ['Тушить 25 минут.'],
    },
  };
  const template: ReceivedShare = {
    id: 't1',
    login: 'anna',
    createdAt: Date.now(),
    item: {
      kind: 'template',
      name: 'Полдник',
      items: [{ name: 'Бобы', grams: 100, snapshot: per100g }],
    },
  };
  vi.stubGlobal('fetch', async (url: string) =>
    url === '/api/friends'
      ? Response.json({ contacts: [], posts: [], shares: [recipe, template] })
      : Response.json({}, { status: 404 }),
  );
  vi.stubGlobal('WebSocket', undefined);
  const user = userEvent.setup();
  await renderApp('/friends?view=received');
  expect(await screen.findByText('Тушёные бобы')).toBeVisible();
  const list = screen.getByRole('list', { name: ru.friends.received });
  const recipeCard = within(list).getByText('Тушёные бобы').closest('li')!;
  const templateCard = within(list).getByText('Полдник').closest('li')!;
  await user.click(within(recipeCard).getByText(ru.recipes.ingredients));
  expect(within(recipeCard).getByText('Тушить 25 минут.')).toBeVisible();
  const save = within(recipeCard).getByRole('button', { name: ru.friends.saveItem });
  await waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
  expect(
    await within(recipeCard).findByRole('button', { name: ru.friends.savedItem }),
  ).toBeDisabled();
  const saveTemplate = within(templateCard).getByRole('button', { name: ru.friends.saveItem });
  await waitFor(() => expect(saveTemplate).toBeEnabled());
  await user.click(saveTemplate);
  await within(templateCard).findByRole('button', { name: ru.friends.savedItem });
  await saveSharedItem(repos, session, recipe);
  const [saved] = await repos.recipes.list();
  expect(await repos.recipes.list()).toHaveLength(1);
  expect(await repos.foods.list()).toHaveLength(1);
  expect(saved).toMatchObject({
    per100g: { kcal: 125 },
    servingsCount: 2,
    steps: [{ text: 'Тушить 25 минут.' }],
  });
  expect(await repos.templates.list()).toMatchObject([
    { name: 'Полдник', items: [{ snapshot: per100g }] },
  ]);
});
