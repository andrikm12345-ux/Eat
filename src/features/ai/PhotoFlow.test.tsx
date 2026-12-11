import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_KEYS } from '../../ai/settings';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { renderApp } from '../../test/renderApp';

// The feature is switched off in the product; these tests run it with the flag on.
vi.mock('../flags', () => ({ VISION_AI_ENABLED: true }));
vi.mock('./images', () => ({
  toImageBlocks: async (files: File[]) =>
    files.map((file) => ({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: btoa(file.name) },
    })),
}));

beforeEach(() => {
  // jsdom has no object URLs (the photo picker previews thumbnails with them).
  URL.createObjectURL = vi.fn((file: File) => `blob:preview/${file.name}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

const reply = (obj: unknown) =>
  vi.fn(
    async () =>
      new Response(
        JSON.stringify({
          content: [{ type: 'text', text: JSON.stringify(obj) }],
          stop_reason: 'end_turn',
        }),
        { status: 200 },
      ),
  );

async function setup() {
  await repos.settings.set(AI_KEYS.enabled, true);
  await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
  await repos.settings.set(AI_KEYS.consent, true);
}

async function pickPhoto(user: ReturnType<typeof userEvent.setup>) {
  await user.upload(
    await screen.findByTestId('photo-input'),
    new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
  );
}

describe('combined photo screen (flag on)', () => {
  it('sends separate camera shots of the name and label in the same request', async () => {
    await setup();
    const response = reply({
      kind: 'label',
      label: {
        name: 'Пельмени с курочкой',
        per100g: { kcal: 218, protein: 9, fat: 11, carbs: 20.7 },
        per: '100g',
        confidence: 'high',
        warnings: [],
      },
    });
    const request = vi.fn((_: RequestInfo | URL, __: RequestInit) => response());
    vi.stubGlobal('fetch', request);
    const user = userEvent.setup();
    await renderApp('/add/ai-photo');
    const camera = await screen.findByTestId('photo-input-camera');
    await user.upload(camera, new File(['front'], 'front.jpg', { type: 'image/jpeg' }));
    await user.upload(camera, new File(['label'], 'label.jpg', { type: 'image/jpeg' }));
    await user.click(screen.getByRole('button', { name: ru.ai.photo.go }));
    expect(await screen.findByRole('heading', { name: ru.ai.photo.productTitle })).toBeVisible();
    expect(screen.getByLabelText(ru.foods.name)).toHaveValue('Пельмени с курочкой');
    const body = JSON.parse(String(request.mock.calls[0]?.[1].body));
    expect(body.messages[0].content.slice(0, 2)).toMatchObject([
      { type: 'image', source: { data: btoa('front.jpg') } },
      { type: 'image', source: { data: btoa('label.jpg') } },
    ]);
  });

  it('a meal photo goes to the review screen', async () => {
    await setup();
    vi.stubGlobal(
      'fetch',
      reply({
        kind: 'meal',
        meal: {
          items: [
            {
              name: 'Плов',
              grams: 300,
              per100g: { kcal: 160, protein: 6, fat: 6, carbs: 21 },
              confidence: 'medium',
              assumed: false,
              searchHint: 'плов',
            },
          ],
          mealGuess: 'обед',
          notes: '',
        },
      }),
    );
    const user = userEvent.setup();
    await renderApp('/add/ai-photo?date=2026-03-01&time=13:00');
    await pickPhoto(user);
    await user.click(screen.getByRole('button', { name: ru.ai.photo.go }));
    expect(await screen.findByRole('heading', { name: ru.review.title })).toBeVisible();
    expect(await repos.entries.byDate('2026-03-01')).toHaveLength(0);
  });

  it('a label photo opens the product form and saves to My foods with the barcode', async () => {
    await setup();
    vi.stubGlobal(
      'fetch',
      reply({
        kind: 'label',
        label: {
          name: 'Кефир 1%',
          brand: 'Простоквашино',
          barcode: null,
          per100g: { kcal: 40, protein: 3, fat: 1, carbs: 4 },
          serving: null,
          confidence: 'high',
          warnings: [],
        },
      }),
    );
    const user = userEvent.setup();
    await renderApp('/add/ai-photo?barcode=4610282720266');
    await pickPhoto(user);
    await user.click(screen.getByRole('button', { name: ru.ai.photo.go }));
    expect(await screen.findByRole('heading', { name: ru.ai.photo.productTitle })).toBeVisible();
    await user.click(screen.getByRole('button', { name: ru.foods.onlySave }));
    await waitFor(async () =>
      expect(await repos.foods.byBarcode('4610282720266')).toMatchObject({
        name: 'Кефир 1%',
        source: 'ai_label',
      }),
    );
  });

  it('a label photo: the grams recalculate the portion and one button logs it', async () => {
    await setup();
    vi.stubGlobal(
      'fetch',
      reply({
        kind: 'label',
        label: {
          name: 'Кефир 1%',
          brand: null,
          barcode: null,
          per100g: { kcal: 40, protein: 3, fat: 1, carbs: 4 },
          serving: null,
          confidence: 'high',
          warnings: [],
        },
      }),
    );
    const user = userEvent.setup();
    await renderApp('/add/ai-photo?date=2026-03-01&time=09:30');
    await pickPhoto(user);
    await user.click(screen.getByRole('button', { name: ru.ai.photo.go }));
    expect(await screen.findByRole('heading', { name: ru.ai.photo.productTitle })).toBeVisible();
    const grams = screen.getByLabelText(ru.foods.eatenGrams);
    await user.clear(grams);
    await user.type(grams, '250');
    // 40 kcal per 100 g x 250 g = 100 kcal
    await waitFor(() =>
      expect(
        screen.getByText(ru.units.kcal, { selector: 'small' }).parentElement,
      ).toHaveTextContent(/^100\s*ккал$/),
    );
    await user.click(screen.getByRole('button', { name: ru.foods.addToDiary }));
    await waitFor(async () => {
      const list = await repos.entries.list();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ date: '2026-03-01', time: '09:30' });
      expect(list[0]!.items[0]).toMatchObject({ name: 'Кефир 1%', grams: 250 });
      expect(list[0]!.totals.kcal).toBeCloseTo(100, 0);
    });
  });

  it('shows the error with a manual way out', async () => {
    await setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 401 })),
    );
    const user = userEvent.setup();
    await renderApp('/add/ai-photo');
    await pickPhoto(user);
    await user.click(screen.getByRole('button', { name: ru.ai.photo.go }));
    expect(await screen.findByText(/Ключ API не принят/)).toBeVisible();
  });

  it('explains a broken preview and lets the user replace that photo', async () => {
    await setup();
    const user = userEvent.setup();
    await renderApp('/add/ai-photo');
    await pickPhoto(user);
    const preview = screen.getByRole('button', { name: `${ru.ai.photo.open} 1` });
    fireEvent.error(preview.querySelector('img')!);
    expect(preview).toHaveTextContent(ru.ai.photo.previewError);
    await user.click(screen.getByRole('button', { name: `${ru.ai.photo.remove} 1` }));
    expect(screen.getByRole('button', { name: ru.ai.photo.go })).toBeDisabled();
    await pickPhoto(user);
    expect(
      screen.getByRole('button', { name: `${ru.ai.photo.open} 1` }).querySelector('img'),
    ).toBeVisible();
  });

  it('a tap on a thumbnail opens the photo; the cross in its corner removes it', async () => {
    await setup();
    const user = userEvent.setup();
    await renderApp('/add/ai-photo?date=2026-03-01&time=13:00');
    await user.upload(await screen.findByTestId('photo-input'), [
      new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
      new File(['b'], 'b.jpg', { type: 'image/jpeg' }),
    ]);
    await user.click(screen.getByRole('button', { name: `${ru.ai.photo.open} 1` }));
    expect(await screen.findByText(ru.ai.photo.viewTitle(1, 2))).toBeVisible();
    // Opening removes nothing.
    expect(screen.getAllByRole('button', { name: /^Открыть фото/ })).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: `${ru.ai.photo.remove} 2` }));
    expect(screen.getAllByRole('button', { name: /^Открыть фото/ })).toHaveLength(1);
  });
});
