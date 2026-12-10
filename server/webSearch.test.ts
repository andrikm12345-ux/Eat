import { describe, expect, it } from 'vitest';
import { register } from './handlers.js';
import { searchStatus, webSearch, type SearchHit } from './webSearch.js';
import type { Deps, Store } from './types.js';

const T0 = Date.UTC(2026, 10, 1, 12, 0, 0);
const KEY = 'tvly-SECRET-KEY';

function memoryStore(): Store {
  const data = new Map<string, string>();
  return { get: async (p) => data.get(p) ?? null, put: async (p, b) => void data.set(p, b) };
}

const hits = {
  results: [
    {
      title: 'Треугольник с курицей',
      url: 'https://shop.example/a',
      content: 'Калорийность 230 ккал',
    },
    { title: 'x', url: 'https://shop.example/b', content: 'y'.repeat(2000) },
    { title: 'bad', url: 5, content: 'no url' },
  ],
};

function setup(over: Partial<Deps> = {}, reply: () => Response = () => Response.json(hits)) {
  const calls: { url: string; init: RequestInit }[] = [];
  const d: Deps = {
    secret: 's'.repeat(40),
    store: memoryStore(),
    now: () => T0,
    signupOpen: true,
    adminLogins: ['blackjack'],
    search: { apiKey: KEY, dailyLimit: 2 },
    fetchImpl: (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return reply();
    }) as unknown as typeof fetch,
    ...over,
  };
  return { d, calls };
}

async function signUp(d: Deps, login: string) {
  const res = await register(
    d,
    new Request('http://x', {
      method: 'POST',
      body: JSON.stringify({ login, password: 'password-1' }),
    }),
  );
  return ((await res.json()) as { token: string }).token;
}

const post = (token: string | undefined, body: unknown) =>
  new Request('http://x', {
    method: 'POST',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('web search endpoint', () => {
  it('needs a signed-in user', async () => {
    const { d } = setup();
    expect((await webSearch(d, post(undefined, { query: 'сыр' }))).status).toBe(401);
    expect((await searchStatus(d, new Request('http://x'))).status).toBe(401);
  });

  it('is off without a key and says so in the status', async () => {
    const { d } = setup({ search: undefined });
    const t = await signUp(d, 'anna');
    expect((await webSearch(d, post(t, { query: 'сыр' }))).status).toBe(503);
    const st = await searchStatus(
      d,
      new Request('http://x', { headers: { authorization: `Bearer ${t}` } }),
    );
    expect(await st.json()).toEqual({ available: false });
  });

  it('reads a verified retailer link without calling Tavily when its key is absent', async () => {
    const product = {
      '@type': 'Product',
      name: 'Тестовый сок',
      nutrition: {
        servingSize: '100 ml',
        calories: '50 kcal',
        proteinContent: '0 g',
        fatContent: '0 g',
        carbohydrateContent: '12.5 g',
      },
    };
    const { d, calls } = setup(
      { search: undefined },
      () =>
        new Response(
          '<script type="application/ld+json">' + JSON.stringify(product) + '</script>',
          { headers: { 'content-type': 'text/html' } },
        ),
    );
    const token = await signUp(d, 'anna');
    const url = 'https://vkusvill.ru/goods/test/';
    const response = await webSearch(d, post(token, { query: url }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      results: [{ evidence: { url, basis: '100ml', nutrients: { kcal: 50, carbs: 12.5 } } }],
    });
    expect(calls.map((request) => String(request.url))).toEqual([url]);
  });

  it('returns trimmed results, keeps the key on the server and filters broken hits', async () => {
    const { d, calls } = setup();
    const t = await signUp(d, 'anna');
    const res = await webSearch(d, post(t, { query: 'Жар Свежар треугольник' }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { results: { url: string; content: string }[] };
    expect(body.results).toHaveLength(2);
    expect(body.results[1]?.content.length).toBe(600);
    expect(JSON.stringify(body)).not.toContain(KEY);
    expect(calls[0]?.url).toBe('https://api.tavily.com/search');
    expect((calls[0]?.init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({
      include_domains: ['eda.yandex.ru', 'eats.yandex.ru', 'lavka.yandex.ru'],
    });
    expect(JSON.parse(String(calls[1]?.init.body))).toMatchObject({
      query: 'Жар Свежар треугольник',
      max_results: 4,
    });
  });

  const priorityCard = 'https://lavka.yandex.ru/good/test-chocolate';
  const fallbackCard = 'https://vkusvill.ru/goods/test-12345/';

  function productPage(name: string) {
    return new Response(
      '<script type="application/ld+json">' +
        JSON.stringify({
          '@type': 'Product',
          name,
          nutrition: {
            servingSize: '100 g',
            calories: '81 kcal',
            proteinContent: '2.9 g',
            fatContent: '2 g',
            carbohydrateContent: '12.9 g',
          },
        }) +
        '</script>',
      { headers: { 'content-type': 'text/html' } },
    );
  }

  it('returns an exact verified Yandex product without a second paid search', async () => {
    const name = 'Коктейль Чудо шоколад 2% 960 г';
    const searches: string[][] = [];
    const { d } = setup({
      fetchImpl: async (input, init) => {
        if (String(input) === priorityCard) return productPage(name);
        searches.push(JSON.parse(String(init?.body)).include_domains);
        return Response.json({ results: [{ url: priorityCard, title: name, content: '' }] });
      },
    });
    const token = await signUp(d, 'anna');
    const response = await webSearch(
      d,
      post(token, { query: `Яндекс Еда Лавка ${name} калорийность БЖУ на 100 г вес 1 шт` }),
    );
    expect(await response.json()).toMatchObject({
      results: [{ url: priorityCard, evidence: { nutrients: { kcal: 81 } } }],
    });
    expect(searches).toEqual([['eda.yandex.ru', 'eats.yandex.ru', 'lavka.yandex.ru']]);
  });

  it.each(['Коктейль Чудо ваниль 2% 960 г', 'Коктейль Чудо шоколад 2% 250 г'])(
    'keeps searching when Yandex returns a different variant: %s',
    async (variant) => {
      const name = 'Коктейль Чудо шоколад 2% 960 г';
      let searches = 0;
      const { d } = setup({
        fetchImpl: async (input) => {
          if (String(input) === priorityCard) return productPage(variant);
          if (String(input) === fallbackCard) return productPage(name);
          const url = ++searches === 1 ? priorityCard : fallbackCard;
          return Response.json({ results: [{ url, title: name, content: '' }] });
        },
      });
      const token = await signUp(d, 'anna');
      const response = await webSearch(d, post(token, { query: name }));
      const payload = (await response.json()) as { results: SearchHit[] };
      expect(payload.results[0]).toMatchObject({ url: fallbackCard, evidence: { name } });
      expect(payload.results[1]?.evidence).toBeUndefined();
      expect(searches).toBe(2);
    },
  );

  it.each(['сыр', 'Коктейль молочный Чудо шоколад 2% 960 г '.repeat(12)])(
    'falls back after the Yandex lookup fails and bounds the query length: %s',
    async (query) => {
      const searches: Array<{ query: string; include_domains?: string[] }> = [];
      const { d } = setup({
        fetchImpl: async (_input, init) => {
          searches.push(JSON.parse(String(init?.body)));
          return searches.length === 1 ? new Response('', { status: 504 }) : Response.json(hits);
        },
      });
      const token = await signUp(d, 'anna');
      const response = await webSearch(d, post(token, { query }));
      expect(response.status).toBe(200);
      expect(searches).toHaveLength(2);
      expect(searches[0]?.query).toBe(query.trim().slice(0, 300));
      expect(searches[1]?.query).toBe(query === 'сыр' ? 'сыр КБЖУ на 100 г' : searches[0]?.query);
      expect(searches[1]?.include_domains).toBeUndefined();
    },
  );

  it('drops the Yandex store words only when looking for other sources', async () => {
    const { d, calls } = setup();
    const token = await signUp(d, 'anna');
    const query = 'Яндекс Еда раздел Лавка коктейль Чудо шоколад 2% 960 г';
    await webSearch(d, post(token, { query }));
    expect(JSON.parse(String(calls[0]?.init.body)).query).toBe(query);
    expect(JSON.parse(String(calls[1]?.init.body))).toMatchObject({
      query: 'коктейль Чудо шоколад 2% 960 г КБЖУ на 100 г',
    });
  });

  it('keeps the existing unrestricted barcode search', async () => {
    const { d, calls } = setup();
    const token = await signUp(d, 'anna');
    expect((await webSearch(d, post(token, { query: 'штрихкод 5449000000996' }))).status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0]?.init.body)).include_domains).toBeUndefined();
  });

  it('rejects empty queries and bad bodies', async () => {
    const { d } = setup();
    const t = await signUp(d, 'anna');
    expect((await webSearch(d, post(t, { query: ' ' }))).status).toBe(400);
    expect((await webSearch(d, post(t, 'not json'))).status).toBe(400);
  });

  it('checks the requested retailer article ahead of higher-ranked similar cards', async () => {
    const cardUrl = 'https://vkusvill.ru/goods/test-42530/';
    const requestedCards: string[] = [];
    const { d } = setup({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url === 'https://api.tavily.com/search') {
          return Response.json({
            results: ['425301/', '67837/', '81010/', '42530.html', '42530'].map((path) => ({
              url: `https://vkusvill.ru/goods/test-${path}`,
              title: 'Тестовый борщ',
              content: '',
            })),
          });
        }
        requestedCards.push(url);
        return new Response('', { status: 404 });
      },
    });
    const t = await signUp(d, 'anna');
    expect((await webSearch(d, post(t, { query: 'ВкусВилл борщ 42530' }))).status).toBe(200);
    expect(requestedCards).toEqual([cardUrl, 'https://vkusvill.ru/goods/test-425301/']);
  });

  it('limits searches per user per day; the administrator is not limited', async () => {
    const { d } = setup();
    const t = await signUp(d, 'anna');
    const admin = await signUp(d, 'blackjack');
    expect((await webSearch(d, post(t, { query: 'один' }))).status).toBe(200);
    expect((await webSearch(d, post(t, { query: 'два' }))).status).toBe(200);
    const third = await webSearch(d, post(t, { query: 'три' }));
    expect(third.status).toBe(429);
    for (let i = 0; i < 4; i++)
      expect((await webSearch(d, post(admin, { query: `запрос ${i}` }))).status).toBe(200);
  });

  it('reports upstream problems without leaking details', async () => {
    const down = setup({}, () => new Response('nope', { status: 500 }));
    const t = await signUp(down.d, 'anna');
    expect((await webSearch(down.d, post(t, { query: 'сыр' }))).status).toBe(502);

    const broken = setup({}, () => new Response('<html>', { status: 200 }));
    const t2 = await signUp(broken.d, 'bob');
    expect((await webSearch(broken.d, post(t2, { query: 'сыр' }))).status).toBe(502);

    const unreachable = setup({
      fetchImpl: (async () => {
        throw new Error('network');
      }) as unknown as typeof fetch,
    });
    const t3 = await signUp(unreachable.d, 'carl');
    expect((await webSearch(unreachable.d, post(t3, { query: 'сыр' }))).status).toBe(502);
  });

  it('treats a reply without a results list as empty', async () => {
    const { d } = setup({}, () => Response.json({}));
    const t = await signUp(d, 'anna');
    expect(await (await webSearch(d, post(t, { query: 'сыр' }))).json()).toEqual({ results: [] });
  });
});
