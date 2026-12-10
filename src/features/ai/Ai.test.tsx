import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AI_KEYS } from '../../ai/settings';
import { ACCOUNT } from '../../services/account';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { renderApp } from '../../test/renderApp';

// jsdom cannot draw on a canvas: the compressed photo is replaced by a stub.
vi.mock('./images', () => ({
  toImageBlocks: async () => [
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
  ],
}));

afterEach(() => vi.unstubAllGlobals());

const meal = {
  items: [
    {
      name: 'Овсянка на молоке',
      grams: 250,
      per100g: { kcal: 100, protein: 4, fat: 3, carbs: 14 },
      confidence: 'medium',
      assumed: false,
      searchHint: 'овсяная каша на молоке',
    },
  ],
  mealGuess: 'завтрак',
  notes: '',
};

describe('AI without a key', () => {
  it('the photo tile is available; without a key it leads to the manual search', async () => {
    const user = userEvent.setup();
    const { router } = await renderApp('/');
    await user.click(await screen.findByRole('button', { name: ru.add.fab }));
    const sheet = screen.getByRole('dialog');
    const photo = within(sheet).getByRole('button', {
      name: (n) => n.startsWith(ru.add.tiles.photoAi),
    });
    expect(photo).toBeEnabled();
    expect(within(sheet).queryByText(ru.add.unavailable)).not.toBeInTheDocument();
    await user.click(photo);
    await waitFor(() => expect(router.state.location.pathname).toBe('/add/search'));
  });

  it('the barcode "not found" screen offers the label shortcut', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ status: 0 }), { status: 200 })),
    );
    const user = userEvent.setup();
    await renderApp('/add/barcode');
    await user.type(await screen.findByLabelText(ru.barcode.code), '4610282720266');
    await user.click(screen.getByRole('button', { name: ru.barcode.find }));
    expect(await screen.findByText(ru.barcode.notInOpenBase)).toBeVisible();
    expect(screen.getByRole('link', { name: ru.barcode.createLabel })).toBeVisible();
  });

  it('an unknown barcode is looked up on the web and opens the review', async () => {
    await repos.settings.set(AI_KEYS.enabled, true);
    await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.consent, true);
    await repos.settings.set(ACCOUNT.token, 'tok');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url === '/api/search')
          return Response.json({
            results: [
              { title: 'Йогурт', url: 'https://shop.example/p', content: '95 ккал на 100 г' },
            ],
          });
        if (String(url).includes('openfoodfacts'))
          return new Response(JSON.stringify({ status: 0 }), { status: 200 });
        return new Response(
          JSON.stringify({
            content: [{ type: 'text', text: JSON.stringify(meal) }],
            stop_reason: 'end_turn',
          }),
          { status: 200 },
        );
      }),
    );
    const user = userEvent.setup();
    await renderApp('/add/barcode');
    await user.type(await screen.findByLabelText(ru.barcode.code), '7601741054531');
    await user.click(screen.getByRole('button', { name: ru.barcode.find }));
    expect(await screen.findByRole('heading', { name: ru.review.title })).toBeVisible();
    expect(await screen.findByRole('link', { name: 'shop.example' })).toBeVisible();
  });

  it('a barcode photo: the AI reads the digits and the product lookup starts', async () => {
    await repos.settings.set(AI_KEYS.enabled, true);
    await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.consent, true);
    const f = vi.fn(async (url: string) =>
      String(url).includes('openfoodfacts')
        ? new Response(JSON.stringify({ status: 0 }), { status: 200 })
        : new Response(
            JSON.stringify({
              content: [{ type: 'text', text: '{"code":"4810268055577"}' }],
              stop_reason: 'end_turn',
            }),
            { status: 200 },
          ),
    );
    vi.stubGlobal('fetch', f);
    const user = userEvent.setup();
    await renderApp('/add/barcode');
    // Two ways: the camera (opens it directly) and the gallery.
    const group = await screen.findByRole('group', { name: ru.barcode.photoButton });
    expect(within(group).getByText(ru.photoSource.camera)).toBeVisible();
    expect(screen.getByTestId('barcode-photo-camera')).toHaveAttribute('capture', 'environment');
    expect(screen.getByTestId('barcode-photo')).not.toHaveAttribute('capture');
    const file = new File(['x'], 'code.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByTestId('barcode-photo-camera'), file);
    expect(await screen.findByText(ru.barcode.notFound('4810268055577'))).toBeVisible();
    expect(f.mock.calls.some(([u]) => String(u).includes('4810268055577'))).toBe(true);
  });

  it('a barcode photo that cannot be read says so', async () => {
    await repos.settings.set(AI_KEYS.enabled, true);
    await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.consent, true);
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              content: [{ type: 'text', text: '{"code":null}' }],
              stop_reason: 'end_turn',
            }),
            { status: 200 },
          ),
      ),
    );
    const user = userEvent.setup();
    await renderApp('/add/barcode');
    await user.upload(
      await screen.findByTestId('barcode-photo'),
      new File(['x'], 'code.jpg', { type: 'image/jpeg' }),
    );
    expect(await screen.findByText(ru.barcode.photoFailed)).toBeVisible();
  });

  it('the text screen works without a key and shows no AI setup hint', async () => {
    await renderApp('/add/ai-text');
    expect(await screen.findByLabelText(ru.ai.text.label)).toBeVisible();
    expect(screen.queryByText(ru.ai.text.localNote)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: ru.ai.setup })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: ru.ai.text.go })).toBeDisabled();
  });
});

describe('AI text flow', () => {
  it('asks for consent, recognizes text and opens the review (nothing saved before Save)', async () => {
    await repos.settings.set(AI_KEYS.enabled, true);
    await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
    const f = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: JSON.stringify(meal) }],
            stop_reason: 'end_turn',
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', f);
    const user = userEvent.setup();
    const { router } = await renderApp('/add/ai-text?date=2026-03-01&time=08:00');
    await user.click(await screen.findByRole('button', { name: ru.ai.consentAccept }));
    await waitFor(() => expect(screen.queryByText(ru.ai.text.consentNote)).not.toBeInTheDocument());
    // The text screen says AI is on, without naming the model.
    expect(await screen.findByText(ru.ai.enabled)).toBeVisible();
    expect(screen.queryByText(/claude-haiku/)).not.toBeInTheDocument();
    await user.type(await screen.findByLabelText(ru.ai.text.label), 'овсянка 250 г');
    await user.click(screen.getByRole('button', { name: ru.ai.text.go }));
    expect(await screen.findByRole('heading', { name: ru.review.title })).toBeVisible();
    expect(screen.getByText(/уверенность средняя/)).toBeVisible();
    // The review screen says the AI did the recognition (the model is for the administrator).
    expect(await screen.findByText(ru.review.byAiNoModel)).toBeVisible();
    expect(screen.queryByText(/claude-haiku/)).not.toBeInTheDocument();
    expect(screen.queryByText(ru.review.byCatalog)).not.toBeInTheDocument();
    expect(await repos.entries.byDate('2026-03-01')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: ru.review.save }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    const [e] = await repos.entries.byDate('2026-03-01');
    expect(e).toMatchObject({ source: 'ai_text' });
    // The AI's guess of the meal is not saved: the meal follows the time of the entry.
    expect(e!.mealLabel).toBeUndefined();
    expect(e!.aiRunId).toBeTruthy();
    expect(e!.items[0]).toMatchObject({ confidence: 'medium', grams: 250 });
  });

  it('looks the product up on the web first and hands the findings to the AI', async () => {
    await repos.settings.set(AI_KEYS.enabled, true);
    await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.consent, true);
    await repos.settings.set(ACCOUNT.token, 'tok');
    const f = vi.fn(async (url: string) =>
      url === '/api/search'
        ? Response.json({
            results: [
              {
                title: 'Треугольник',
                url: 'https://www.zhar.example/tri',
                content: 'Калорийность 231 ккал на 100 г',
              },
              {
                title: 'Треугольник 2',
                url: 'https://zhar.example/tri2',
                content: 'Ещё страница того же сайта',
              },
            ],
          })
        : new Response(
            JSON.stringify({
              content: [{ type: 'text', text: JSON.stringify(meal) }],
              stop_reason: 'end_turn',
            }),
            { status: 200 },
          ),
    );
    vi.stubGlobal('fetch', f);
    const user = userEvent.setup();
    await renderApp('/add/ai-text?date=2026-03-01&time=08:00');
    await user.type(await screen.findByLabelText(ru.ai.text.label), 'Жар Свежар треугольник 2 шт');
    await user.click(screen.getByRole('button', { name: ru.ai.text.go }));
    expect(await screen.findByRole('heading', { name: ru.review.title })).toBeVisible();
    const aiCall = f.mock.calls.find(([u]) => u !== '/api/search');
    expect(JSON.stringify(aiCall)).toContain('231 ккал на 100 г');
    const link = await screen.findByRole('link', { name: 'zhar.example' });
    expect(link).toHaveAttribute('href', 'https://www.zhar.example/tri');
    expect(screen.getByText(new RegExp(ru.review.webChecked))).toBeVisible();
    // Two pages of one site give one link.
    expect(screen.getAllByRole('link', { name: 'zhar.example' })).toHaveLength(1);
  });

  it('by parts: everything in the catalog needs neither the web nor the AI', async () => {
    await repos.settings.set(AI_KEYS.enabled, true);
    await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.consent, true);
    await repos.settings.set(ACCOUNT.token, 'tok');
    await repos.foods.add({
      name: 'Гречка',
      per100g: { kcal: 110, protein: 4, fat: 1, carbs: 21 },
      servings: [],
      source: 'base',
      verified: true,
    });
    const f = vi.fn(async () => new Response('no', { status: 500 }));
    vi.stubGlobal('fetch', f);
    const user = userEvent.setup();
    await renderApp('/add/ai-text?date=2026-03-01&time=08:00');
    await user.type(await screen.findByLabelText(ru.ai.text.label), 'гречка 200 г');
    await user.click(screen.getByRole('button', { name: ru.ai.text.go }));
    expect(await screen.findByRole('heading', { name: ru.review.title })).toBeVisible();
    expect(f).not.toHaveBeenCalled();
    expect(screen.getByText(ru.review.source.catalog)).toBeVisible();
    expect(screen.getByLabelText(/^Количество: Гречка/)).toHaveValue('200');
  });

  it('by parts: the catalog part is kept, only the rest is searched and sent to the AI, each item is marked', async () => {
    await repos.settings.set(AI_KEYS.enabled, true);
    await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.consent, true);
    await repos.settings.set(ACCOUNT.token, 'tok');
    await repos.foods.add({
      name: 'Гречка',
      per100g: { kcal: 110, protein: 4, fat: 1, carbs: 21 },
      servings: [],
      source: 'base',
      verified: true,
    });
    const aiAnswer = {
      items: [
        {
          name: 'Сырник Домик',
          grams: 80,
          per100g: { kcal: 200, protein: 10, fat: 8, carbs: 22 },
          confidence: 'high',
          assumed: false,
          source: 'web',
          sourceRef: 1,
          searchHint: 'сырник',
        },
        {
          name: 'Компот',
          grams: 200,
          per100g: { kcal: 40, protein: 0, fat: 0, carbs: 10 },
          confidence: 'medium',
          assumed: false,
          source: 'estimate',
          searchHint: 'компот из сухофруктов',
        },
      ],
      mealGuess: null,
      notes: '',
    };
    const f = vi.fn(async (url: string) =>
      url === '/api/search'
        ? Response.json({
            results: [
              { title: 'Сырники', url: 'https://shop.example/s', content: '200 ккал на 100 г' },
            ],
          })
        : new Response(
            JSON.stringify({
              content: [{ type: 'text', text: JSON.stringify(aiAnswer) }],
              stop_reason: 'end_turn',
            }),
            { status: 200 },
          ),
    );
    vi.stubGlobal('fetch', f);
    const user = userEvent.setup();
    await renderApp('/add/ai-text?date=2026-03-01&time=08:00');
    await user.type(
      await screen.findByLabelText(ru.ai.text.label),
      'гречка 200 г, сырники Домик в деревне 2 шт, компот',
    );
    await user.click(screen.getByRole('button', { name: ru.ai.text.go }));
    expect(await screen.findByRole('heading', { name: ru.review.title })).toBeVisible();
    const aiCall = f.mock.calls.find(([u]) => u !== '/api/search');
    const sent = JSON.stringify(aiCall);
    // The catalog part is not estimated by the AI (it is named only as already counted); the
    // others are.
    expect(sent).toContain('не повторяй: гречка 200 г');
    expect(sent).not.toContain('- гречка');
    expect(sent).toContain('сырники');
    expect(sent).toContain('компот');
    // The web is searched only for the branded part ("сырники Домик"): not for the catalog part,
    // not for the plain "компот".
    expect(f.mock.calls.filter(([u]) => u === '/api/search')).toHaveLength(1);
    // Every item carries its own mark.
    expect(screen.getByText(ru.review.source.catalog)).toBeVisible();
    expect(screen.queryByText(ru.review.source.web)).not.toBeInTheDocument();
    expect(screen.getAllByText(ru.review.source.ai)).toHaveLength(2);
    // The web item says which site its numbers came from.
    const site = await screen.findAllByRole('link', { name: 'shop.example' });
    expect(site.length).toBeGreaterThan(0);
  });

  it('falls back to the local analysis when the AI call fails', async () => {
    await repos.settings.set(AI_KEYS.enabled, true);
    await repos.settings.set(AI_KEYS.apiKey, 'sk-ant-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.consent, true);
    await repos.foods.add({
      name: 'Суп',
      per100g: { kcal: 50, protein: 2, fat: 2, carbs: 5 },
      servings: [],
      source: 'base',
      verified: true,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 401 })),
    );
    const user = userEvent.setup();
    await renderApp('/add/ai-text?date=2026-03-01&time=08:00');
    await user.type(await screen.findByLabelText(ru.ai.text.label), 'суп 300 г и штрудель');
    await user.click(screen.getByRole('button', { name: ru.ai.text.go }));
    expect(await screen.findByRole('heading', { name: ru.review.title })).toBeVisible();
    expect(screen.getByText(/ИИ недоступен/)).toBeVisible();
    expect(screen.getByText(ru.review.byCatalog)).toBeVisible();
    expect(screen.queryByText(/Распознано ИИ/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Количество: Суп/)).toHaveValue('300');
  });
});

describe('AI settings', () => {
  it('stores the key masked and toggles AI', async () => {
    const user = userEvent.setup();
    await renderApp('/more/ai');
    await user.click(await screen.findByRole('switch', { name: ru.ai.enabled }));
    await user.type(screen.getByLabelText(ru.ai.key), 'sk-ant-api03-abcdefghijkl');
    await user.click(screen.getByRole('button', { name: ru.ai.saveKey }));
    expect(await screen.findByText(ru.ai.keySaved('sk-ant-…ijkl'))).toBeVisible();
    expect(await repos.settings.get(AI_KEYS.enabled, false)).toBe(true);
  });

  it('shows the service models and picks them for text and photo', async () => {
    await repos.settings.set(AI_KEYS.apiKey, 'sk-teamo-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.baseUrl, 'https://r.example.com');
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        return new Response(
          JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'vision-x' }] }),
        );
      }),
    );
    const user = userEvent.setup();
    await renderApp('/more/ai');
    await user.click(await screen.findByRole('button', { name: ru.ai.modelsShow }));
    expect(await screen.findByText('vision-x')).toBeVisible();
    // (A signed-in user also asks the server whether a shared AI exists: not part of this check.)
    expect(calls).toContain('https://r.example.com/v1/models?limit=200');
    await user.click(screen.getByRole('button', { name: `${ru.ai.forText}: deepseek-chat` }));
    await user.click(screen.getByRole('button', { name: `${ru.ai.forPhoto}: vision-x` }));
    await waitFor(async () => {
      expect(await repos.settings.get(AI_KEYS.modelText, '')).toBe('deepseek-chat');
      expect(await repos.settings.get(AI_KEYS.modelVision, '')).toBe('vision-x');
    });
  });

  it('reports a failed model list', async () => {
    await repos.settings.set(AI_KEYS.apiKey, 'sk-teamo-xxxxxxxxxxxx');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 401 })),
    );
    const user = userEvent.setup();
    await renderApp('/more/ai');
    await user.click(await screen.findByRole('button', { name: ru.ai.modelsShow }));
    expect(await screen.findByText(ru.ai.modelsFail)).toBeVisible();
  });

  it('OpenAI format: presets fill the address and AI needs it to be ready', async () => {
    await repos.settings.set(AI_KEYS.apiKey, 'sk-or-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.enabled, true);
    const user = userEvent.setup();
    await renderApp('/more/ai');
    await user.click(await screen.findByRole('radio', { name: ru.ai.formatOpenai }));
    expect(await screen.findByText(ru.ai.needAddress)).toBeVisible();
    for (const gone of ['OpenRouter', 'TeamoRouter', 'Google Gemini']) {
      expect(screen.queryByRole('button', { name: gone })).not.toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: 'TokenHarbor' }));
    await waitFor(async () =>
      expect(await repos.settings.get(AI_KEYS.baseUrl, '')).toBe('https://tokenharbor.ai/v1'),
    );
    expect(await repos.settings.get(AI_KEYS.format, '')).toBe('openai');
    await waitFor(() => expect(screen.queryByText(ru.ai.needAddress)).not.toBeInTheDocument());
  });

  it('model list: badges and the free / photo filters', async () => {
    await repos.settings.set(AI_KEYS.apiKey, 'sk-or-xxxxxxxxxxxx');
    await repos.settings.set(AI_KEYS.format, 'openai');
    await repos.settings.set(AI_KEYS.baseUrl, 'https://openrouter.ai/api/v1');
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: [
                { id: 'paid/model', pricing: { prompt: '1', completion: '1' } },
                { id: 'free/vision:free', architecture: { input_modalities: ['text', 'image'] } },
                { id: 'free/text:free', architecture: { input_modalities: ['text'] } },
              ],
            }),
          ),
      ),
    );
    const user = userEvent.setup();
    await renderApp('/more/ai');
    await user.click(await screen.findByRole('button', { name: ru.ai.modelsShow }));
    expect(await screen.findByText('paid/model')).toBeVisible();
    expect(screen.getAllByText(new RegExp(ru.ai.freeBadge))).toHaveLength(2);
    expect(screen.getAllByText(new RegExp(ru.ai.visionBadge))).toHaveLength(1);
    await user.click(screen.getByRole('switch', { name: ru.ai.onlyFree }));
    expect(screen.queryByText('paid/model')).not.toBeInTheDocument();
    await user.click(screen.getByRole('switch', { name: ru.ai.onlyVision }));
    expect(screen.queryByText(/free\/text/)).not.toBeInTheDocument();
    expect(screen.getByText(/free\/vision/)).toBeVisible();
  });
});
