import { expect, it, vi } from 'vitest';
import { parseRetailCard, readRetailCard, retailerDomains } from './retailEvidence.js';

const url = 'https://vkusvill.ru/goods/test/';
const now = Date.UTC(2026, 11, 10);
const card = (payload: object) =>
  '<script type="application/ld+json">' +
  JSON.stringify({ '@type': 'Product', name: 'Тестовый продукт', ...payload }) +
  '</script>';

it('extracts complete, unit-qualified values and converts kJ without substituting the macro estimate', () => {
  const nutrition = {
    servingSize: '100 ml',
    calories: '418,4 kJ',
    proteinContent: '5 g',
    fatContent: '2 g',
    carbohydrateContent: '10 g',
  };
  const [evidence] = parseRetailCard(card({ nutrition }), url, now);
  expect(evidence).toMatchObject({
    basis: '100ml',
    nutrients: { protein: 5, fat: 2, carbs: 10 },
    url,
  });
  expect(evidence?.nutrients.kcal).toBeCloseTo(100);
  expect(
    parseRetailCard(card({ nutrition: { ...nutrition, servingSize: '1 package' } }), url, now),
  ).toEqual([]);
  expect(
    parseRetailCard(card({ nutrition: { ...nutrition, proteinContent: undefined } }), url, now),
  ).toEqual([]);
});

it('uses the published per-100g property and declines conflicting supplier values', () => {
  const name = 'Пищевая и&nbsp;энергетическая ценность в&nbsp;100 г.';
  const value = 'белки 2.1 г, жиры 2.1 г, углеводы 6.2 г; 52.1 ккал';
  expect(
    parseRetailCard(card({ additionalProperty: [{ name, value }] }), url, now)[0],
  ).toMatchObject({
    basis: '100g',
    nutrients: { kcal: 52.1, protein: 2.1, fat: 2.1, carbs: 6.2 },
  });
  const variants = parseRetailCard(
    card({
      additionalProperty: [
        {
          name,
          value: 'Производитель 1: ' + value + '\nПроизводитель 2: ' + value.replace('52.1', '76'),
        },
      ],
    }),
    url,
    now,
  );
  expect(variants.map((v) => [v.manufacturer, v.nutrients.kcal])).toEqual([
    ['Производитель 1', 52.1],
    ['Производитель 2', 76],
  ]);
});

it('uses only exact allowed hosts and rejects redirects', async () => {
  const upstream = vi.fn(
    async () => new Response('', { status: 302, headers: { location: 'http://127.0.0.1' } }),
  );
  for (const target of [
    'http://127.0.0.1',
    'https://vkusvill.ru.evil.example/a',
    'https://vkusvill.ru@proxy.example',
    'https://vkusvill.ru:8443/a',
  ]) {
    await expect(readRetailCard(target, upstream as typeof fetch, now)).resolves.toEqual([]);
  }
  expect(upstream).not.toHaveBeenCalled();
  await expect(readRetailCard(url, upstream as typeof fetch, now)).resolves.toEqual([]);
  expect(upstream).toHaveBeenCalledWith(
    new URL(url),
    expect.objectContaining({ redirect: 'error' }),
  );
  expect(retailerDomains('сырники Яндекс Лавки')).toContain('lavka.yandex.ru');
  expect(retailerDomains('Яндекс Еда, раздел Лавка')).toEqual(
    expect.arrayContaining(['eda.yandex.ru', 'lavka.yandex.ru']),
  );
});

it('matches the public Lavka product and preserves both printed bases', () => {
  const source = 'https://lavka.yandex.ru/good/test-chocolate';
  const product = card({ '@id': 'product-1', weight: { value: '960 г' } });
  const state = {
    products: {
      regular: [
        {
          id: 'product-1',
          deepLink: 'test-chocolate',
          descriptionBlocks: [{ value: 'Тестовый производитель', attributes: ['manufacturer'] }],
          options: {
            ingredients: {
              pfcSettings: { per100gTitle: 'На 100 г', perPortionTitle: 'На упаковку' },
              pfcTraits: [
                ['calories', '81', '777,6'],
                ['protein', '2,9', '27,8'],
                ['fat', '2', '19,2'],
                ['carbohydrate', '12,9', '123,8'],
              ].map(([id, per100g, perPortion]) => ({ id, measures: { per100g, perPortion } })),
            },
          },
        },
      ],
    },
  };
  const html =
    product + '<script id="storedehydratedstate-data">' + JSON.stringify(state) + '</script>';
  expect(parseRetailCard(html, source, now)).toMatchObject([
    {
      basis: '100g',
      packageGrams: 960,
      nutrients: { kcal: 81, protein: 2.9, fat: 2, carbs: 12.9 },
      packageNutrients: { kcal: 777.6, protein: 27.8, fat: 19.2, carbs: 123.8 },
      manufacturer: 'Тестовый производитель',
    },
  ]);
  expect(parseRetailCard(html, source.replace('chocolate', 'vanilla'), now)).toEqual([]);
});

it('extracts the official Chudo card only with an explicit 100 g basis', () => {
  const source = 'https://chudo.com/products/molochnye-koktejli/test/';
  const values = [
    ['81', 'ккал'],
    ['2,9', 'белки'],
    ['2', 'жиры'],
    ['12,9', 'углеводы'],
  ]
    .map(
      ([value, label]) =>
        '<div><p class="product-page__cpfc__item__value">' +
        value +
        '</p><p class="product-page__cpfc__item__label">' +
        label +
        '</p></div>',
    )
    .join('');
  const html =
    '<title>Купить коктейль «Чудо»</title><p>В формате упаковки 960 грамм</p>' +
    '<p class="product-page__subtitle">На 100 грамм</p><div class="product-page__cpfc">' +
    values +
    '</div><footer>АО «ВБД»</footer>';
  expect(parseRetailCard(html, source, now)).toMatchObject([
    {
      kind: 'manufacturer',
      manufacturer: 'АО «ВБД»',
      packageGrams: 960,
      nutrients: { kcal: 81, protein: 2.9, fat: 2, carbs: 12.9 },
    },
  ]);
  expect(parseRetailCard(html.replace('На 100 грамм', 'На упаковку'), source, now)).toEqual([]);
});

it('reads official manufacturer data from the exact public extract', async () => {
  const url = 'https://chudo.com/products/molochnye-koktejli/test/';
  const markdown = [
    'Молочный коктейль Чудо со вкусом Шоколад 2% в формате упаковки 960 грамм.',
    'На 100 грамм',
    '81',
    'ккал',
    '2,9',
    'белки',
    '2',
    'жиры',
    '12,9',
    'углеводы',
    'АО «ВБД»',
  ].join('\n\n');
  const upstream = vi.fn(async (input: RequestInfo | URL) =>
    String(input).endsWith('/extract')
      ? Response.json({ results: [{ url: url.slice(0, -1), raw_content: markdown }] })
      : new Response('', { headers: { 'content-type': 'text/html' } }),
  );
  expect(await readRetailCard(url, upstream, now, extractOptions())).toMatchObject([
    {
      kind: 'manufacturer',
      manufacturer: 'АО «ВБД»',
      retrieval: 'tavily',
      packageGrams: 960,
      nutrients: { kcal: 81, protein: 2.9, fat: 2, carbs: 12.9 },
    },
  ]);
});

it('opens the canonical VkusVill product path without following a redirect', async () => {
  const upstream = vi.fn(
    async (_input: RequestInfo | URL) =>
      new Response(card({}), { headers: { 'content-type': 'text/html' } }),
  );
  const canonical = 'https://vkusvill.ru/goods/test-42530/';
  for (const suffix of ['.html', '']) {
    await readRetailCard(canonical.slice(0, -1) + suffix, upstream, now);
  }
  expect(upstream.mock.calls.map(([input]) => String(input))).toEqual([canonical, canonical]);
});

const extractedCardUrl = 'https://vkusvill.ru/goods/test-42530/';
const extractedCard = [
  '# Тестовый борщ',
  '#### Пищевая и энергетическая ценность в 100 г.',
  'Производитель А: белки 2.1 г, жиры 2.1 г, углеводы 6.2 г; 52.1 ккал',
  'Производитель Б: белки 3.9 г, жиры 3.3 г, углеводы 4.7 г; 64.1 ккал',
  '#### Вес/объем',
  '390 г',
  '#### Состав',
  'Значения в составе не входят в пищевую ценность.',
].join('\n\n');
const extractOptions = () => ({ apiKey: 'test-only', deadline: performance.now() + 4000 });

it('uses the exact public extract, keeps the suppliers and caches the verified values', async () => {
  const upstream = vi.fn(async (input: RequestInfo | URL) =>
    String(input) === 'https://api.tavily.com/extract'
      ? Response.json({ results: [{ url: extractedCardUrl, raw_content: extractedCard }] })
      : new Response('', { headers: { 'content-type': 'text/html' } }),
  );
  const first = await readRetailCard(extractedCardUrl, upstream, now, extractOptions());
  expect(first).toMatchObject([
    {
      manufacturer: 'Производитель А',
      packageGrams: 390,
      retrieval: 'tavily',
      nutrients: { kcal: 52.1 },
    },
    {
      manufacturer: 'Производитель Б',
      packageGrams: 390,
      retrieval: 'tavily',
      nutrients: { kcal: 64.1 },
    },
  ]);
  expect(await readRetailCard(extractedCardUrl, upstream, now + 1000, extractOptions())).toEqual(
    first,
  );
  expect(upstream.mock.calls.filter(([input]) => String(input).endsWith('/extract'))).toHaveLength(
    1,
  );
});

it('never retries via an external extractor after the store explicitly denies access', async () => {
  const upstream = vi.fn(async (_input: RequestInfo | URL) => new Response('', { status: 403 }));
  expect(await readRetailCard(extractedCardUrl, upstream, now, extractOptions())).toEqual([]);
  expect(upstream).toHaveBeenCalledTimes(1);
});

it('rejects extracts from another product and labels without an explicit nutrition basis', async () => {
  const upstream = vi.fn(async (input: RequestInfo | URL) =>
    String(input).endsWith('/extract')
      ? Response.json({
          results: [
            { url: extractedCardUrl + 'other', raw_content: extractedCard },
            { url: extractedCardUrl, raw_content: extractedCard.replace('в 100 г.', '') },
          ],
        })
      : new Response('', { headers: { 'content-type': 'text/html' } }),
  );
  expect(await readRetailCard(extractedCardUrl, upstream, now, extractOptions())).toEqual([]);
});
