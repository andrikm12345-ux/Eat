import type { NutritionEvidence, Nutrients } from '../src/domain/types.js';
import { readLavkaNutrition } from './lavkaEvidence.js';
import { readChudoExtract, readChudoNutrition } from './chudoEvidence.js';

export const YANDEX_FOOD_DOMAINS = ['eda.yandex.ru', 'eats.yandex.ru', 'lavka.yandex.ru'];
const STORES: Record<string, string[]> = {
  'Яндекс Еда': YANDEX_FOOD_DOMAINS.slice(0, 2),
  'Яндекс Лавка': YANDEX_FOOD_DOMAINS.slice(2),
  Пятёрочка: ['5ka.ru'],
  Магнит: ['magnit.ru'],
  Перекрёсток: ['perekrestok.ru'],
  ВкусВилл: ['vkusvill.ru'],
  Лента: ['lenta.com'],
  Ашан: ['auchan.ru'],
  "О'КЕЙ": ['okeydostavka.ru'],
  Купер: ['kuper.ru'],
};

export function retailerDomains(query: string): string[] {
  const normalize = (s: string) => s.toLowerCase().replaceAll('ё', 'е');
  const text = normalize(query);
  return Object.entries(STORES)
    .filter(([name, hosts]) => {
      const stem = normalize(name).replace(/(ка|ок|а|р)$/, '');
      const lavka = name === 'Яндекс Лавка' && /(?<!\p{L})лавк[аиуеой]*(?!\p{L})/u.test(text);
      return lavka || text.includes(stem) || hosts.some((host) => text.includes(host));
    })
    .flatMap(([, hosts]) => hosts);
}

export function manufacturerDomains(query: string): string[] {
  return /(?<!\p{L})чудо(?!\p{L})/iu.test(query) ? ['chudo.com'] : [];
}

export function safeWebUrl(raw: string): URL | undefined {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port) return url;
  } catch {
    return undefined;
  }
}

export function retailUrl(raw: string) {
  const url = safeWebUrl(raw);
  if (url?.hostname === 'chudo.com') {
    if (!/^\/products\/[a-z0-9-]+\/[a-z0-9-]+\/?$/.test(url.pathname)) return;
    url.pathname = url.pathname.replace(/\/?$/, '/');
    url.search = '';
    url.hash = '';
    return url;
  }
  if (
    !url ||
    !Object.values(STORES)
      .flat()
      .includes(url.hostname.replace(/^www\./, ''))
  )
    return;
  if (url.pathname === '/') return;
  if (url.hostname === 'lavka.yandex.ru' && !/^\/good\/[^/]+\/?$/.test(url.pathname)) return;
  if (
    url.hostname.replace(/^www\./, '') === 'vkusvill.ru' &&
    /^\/goods\/[^/]+-\d+(?:\.html)?\/?$/.test(url.pathname)
  ) {
    url.pathname = url.pathname.replace(/(?:\.html)?\/?$/, '/');
    url.search = '';
  }
  url.hash = '';
  return url;
}

function numeric(value: unknown, unit: RegExp) {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d+(?:[.,]\d+)?)\s*(.+)$/i.exec(value.trim());
  return match?.[1] && match[2] && unit.test(match[2])
    ? Number(match[1].replace(',', '.'))
    : undefined;
}

const plain = (s: string) => s.replace(/&nbsp;|&#160;|\u00a0/g, ' ').trim();

function packageWeight(raw: unknown) {
  const value = typeof raw === 'string' ? plain(raw) : raw;
  const grams = numeric(value, /^(г|g)$/i);
  const milliliters = numeric(value, /^(мл|ml)$/i);
  return {
    ...(grams && Number.isFinite(grams) ? { packageGrams: grams } : {}),
    ...(milliliters && Number.isFinite(milliliters) ? { packageMilliliters: milliliters } : {}),
  };
}

function basisOf(label: string) {
  const unit = /100\s*(г|мл)(?=[.\s]|$)/i.exec(plain(label))?.[1]?.toLowerCase();
  return unit === 'г' ? ('100g' as const) : unit === 'мл' ? ('100ml' as const) : undefined;
}

function documentedFacts(
  properties: unknown,
): Pick<NutritionEvidence, 'basis' | 'nutrients' | 'manufacturer'>[] {
  if (!Array.isArray(properties)) return [];
  const fact = properties.find(
    (i) =>
      typeof i?.name === 'string' &&
      typeof i?.value === 'string' &&
      /пищев.*ценность.*100\s*(г|мл)(?:[.\s]|$)/i.test(plain(i.name)),
  );
  if (!fact) return [];
  const basis = basisOf(fact.name);
  return basis ? nutritionRows(fact.value, basis) : [];
}

function nutritionRows(raw: string, basis: NutritionEvidence['basis']) {
  const lines = [
    ...new Set(
      raw
        .split(/\r?\n|<br\s*\/?\s*>/i)
        .map(plain)
        .filter(Boolean),
    ),
  ];
  const parsed = lines.slice(0, 12).flatMap((line) => {
    const value = plain(line);
    const single = (re: RegExp) => {
      const matches = [...value.matchAll(re)];
      return matches.length === 1 && matches[0]?.[1]
        ? Number(matches[0][1].replace(',', '.'))
        : undefined;
    };
    const kcal = single(/(\d+(?:[.,]\d+)?)\s*ккал/gi);
    const protein = single(/белки\s*[:-]?\s*(\d+(?:[.,]\d+)?)\s*г/gi);
    const fat = single(/жиры\s*[:-]?\s*(\d+(?:[.,]\d+)?)\s*г/gi);
    const carbs = single(/углеводы\s*[:-]?\s*(\d+(?:[.,]\d+)?)\s*г/gi);
    if (
      kcal === undefined ||
      protein === undefined ||
      fat === undefined ||
      carbs === undefined ||
      kcal > 1000 ||
      protein + fat + carbs > 103
    )
      return [];
    const manufacturer = value.match(/^(.{1,120}):\s*белки/iu)?.[1];
    return [
      {
        basis,
        nutrients: { kcal, protein, fat, carbs },
        ...(manufacturer ? { manufacturer } : {}),
      },
    ];
  });
  return parsed.length === lines.length ? parsed : [];
}

export function parseRetailCard(html: string, url: string, now: number): NutritionEvidence[] {
  const cardUrl = safeWebUrl(url);
  if (!cardUrl) return [];
  if (cardUrl.hostname === 'chudo.com') return readChudoNutrition(html, cardUrl, now);
  for (const script of html.matchAll(
    /<script\b[^>]*\btype=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    let data: unknown;
    try {
      data = JSON.parse(script[1] ?? '');
    } catch {
      continue;
    }
    const roots = Array.isArray(data) ? data : [data];
    const items = roots.flatMap((root) =>
      root && typeof root === 'object' && Array.isArray(root['@graph']) ? root['@graph'] : [root],
    );
    const products = items.filter((i) => i?.['@type'] === 'Product' && typeof i.name === 'string');
    if (products.length !== 1) continue;
    const product = products[0];
    const gtin =
      product.gtin ?? product.gtin13 ?? product.gtin12 ?? product.gtin14 ?? product.gtin8;
    const barcode = typeof gtin === 'string' && /^\d{8,14}$/.test(gtin) ? gtin : undefined;
    const named = {
      ...(barcode ? { barcode } : {}),
      name: plain(product.name).slice(0, 180),
      kind: 'retailer' as const,
      url,
      fetchedAt: new Date(now).toISOString(),
      retrieval: 'direct' as const,
    };
    const lavka = readLavkaNutrition(html, cardUrl, product['@id']);
    if (lavka) return [{ ...named, ...lavka, ...packageWeight(product.weight?.value) }];
    const facts = documentedFacts(product.additionalProperty);
    if (facts.length) {
      const weight = product.additionalProperty.find(
        (p: { name?: unknown }) =>
          typeof p?.name === 'string' && /^вес\s*\/\s*об[ъь]ем$/i.test(plain(p.name)),
      );
      return facts.map((fact) => ({ ...named, ...fact, ...packageWeight(weight?.value) }));
    }
    const n = product.nutrition;
    if (!n || typeof n !== 'object' || typeof n.servingSize !== 'string') continue;
    const serving = n.servingSize.trim();
    const basis = /^100\s*(г|g)$/i.test(serving)
      ? '100g'
      : /^100\s*(мл|ml)$/i.test(serving)
        ? '100ml'
        : undefined;
    if (!basis) continue;
    const kcal = numeric(n.calories, /^(ккал|kcal|calories?)$/i);
    const kj = numeric(n.calories, /^(кдж|kj)$/i);
    const protein = numeric(n.proteinContent, /^(г|g)$/i);
    const fat = numeric(n.fatContent, /^(г|g)$/i);
    const carbs = numeric(n.carbohydrateContent, /^(г|g)$/i);
    const energy = kcal ?? (kj === undefined ? undefined : kj / 4.184);
    if (
      energy === undefined ||
      protein === undefined ||
      fat === undefined ||
      carbs === undefined ||
      energy > 1000 ||
      protein + fat + carbs > 103
    )
      continue;
    const nutrients: Nutrients = { kcal: energy, protein, fat, carbs };
    return [{ ...named, basis, nutrients }];
  }
  return [];
}

function extractedVkusVill(markdown: string, url: string, now: number): NutritionEvidence[] {
  const name = markdown.match(/^#\s+([^\r\n]+)$/m)?.[1];
  if (!name) return [];
  const heading = /^#{2,6}[ \t]+([^\r\n]*пищев[^\r\n]*ценность[^\r\n]*)$/im.exec(markdown);
  const basis = heading?.[1] ? basisOf(heading[1]) : undefined;
  if (!heading || !basis) return [];
  const section = markdown.slice(heading.index + heading[0].length).split(/^#{1,6}[ \t]+/m)[0];
  const weight = /^#{2,6}[ \t]+вес\s*\/\s*об[ъь]ем[ \t]*\r?\n\s*([^\r\n]+)/im.exec(markdown)?.[1];
  return nutritionRows(section ?? '', basis).map((fact) => ({
    ...fact,
    ...packageWeight(weight),
    name: plain(name).slice(0, 180),
    kind: 'retailer',
    retrieval: 'tavily',
    url,
    fetchedAt: new Date(now).toISOString(),
  }));
}

type ExtractOptions = { apiKey: string; deadline: number };
type CachedCard = { expires: number; variants: NutritionEvidence[] };
const extractedCards = new WeakMap<typeof fetch, Map<string, CachedCard>>();

export function supportsRetailExtract(raw: string) {
  const url = retailUrl(raw);
  return (
    !!url &&
    (url.hostname === 'chudo.com' ||
      (url.hostname.replace(/^www\./, '') === 'vkusvill.ru' &&
        /^\/goods\/[^/]+-\d+\/$/.test(url.pathname)))
  );
}

async function extractRetail(
  url: URL,
  fetchImpl: typeof fetch,
  now: number,
  options: ExtractOptions,
) {
  let cache = extractedCards.get(fetchImpl);
  if (!cache) extractedCards.set(fetchImpl, (cache = new Map()));
  const cached = cache.get(url.href);
  if (cached && cached.expires > now) return cached.variants;
  const remaining = Math.min(3200, Math.floor(options.deadline - performance.now()));
  if (remaining < 1100) return [];
  try {
    const response = await fetchImpl('https://api.tavily.com/extract', {
      method: 'POST',
      signal: AbortSignal.timeout(remaining),
      headers: {
        authorization: `Bearer ${options.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        urls: [url.href],
        extract_depth: 'basic',
        format: 'markdown',
        timeout: Math.max(1, Math.floor(remaining / 1000)),
      }),
    });
    if (!response.ok) return [];
    const data = (await response.json()) as {
      results?: Array<{ url?: string; raw_content?: string }>;
    };
    const card = data.results?.find(
      (result) => typeof result.url === 'string' && retailUrl(result.url)?.href === url.href,
    );
    if (typeof card?.raw_content !== 'string' || card.raw_content.length > 256_000) return [];
    const variants =
      url.hostname === 'chudo.com'
        ? readChudoExtract(card.raw_content, url, now)
        : extractedVkusVill(card.raw_content, url.href, now);
    if (variants.length) {
      if (cache.size >= 64) cache.delete(cache.keys().next().value ?? '');
      cache.set(url.href, { expires: now + 15 * 60_000, variants });
    }
    return variants;
  } catch {
    return [];
  }
}

export async function readRetailCard(
  raw: string,
  fetchImpl: typeof fetch,
  now: number,
  extract?: ExtractOptions,
  deadline = extract?.deadline,
) {
  const url = retailUrl(raw);
  if (!url) return [];
  const fallback =
    extract && supportsRetailExtract(url.href)
      ? () => extractRetail(url, fetchImpl, now, extract)
      : () => [];
  const remaining =
    deadline === undefined ? 2200 : Math.min(2200, Math.floor(deadline - performance.now()));
  if (remaining < 1) return [];
  try {
    const response = await fetchImpl(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(remaining),
      headers: { accept: 'text/html' },
    });
    if (response.redirected || [401, 403, 404, 410, 429, 451].includes(response.status)) return [];
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html'))
      return fallback();
    const reader = response.body?.getReader();
    if (!reader) return fallback();
    const decoder = new TextDecoder();
    let html = '';
    let bytes = 0;
    try {
      const limit = url.hostname === 'lavka.yandex.ru' ? 640_000 : 384_000;
      while (bytes < limit) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        const remaining = limit - (bytes - chunk.value.byteLength);
        html += decoder.decode(chunk.value.subarray(0, remaining), { stream: true });
      }
    } finally {
      void reader.cancel().catch(() => undefined);
    }
    const direct = parseRetailCard(html, url.href, now);
    return direct.length ? direct : fallback();
  } catch {
    return fallback();
  }
}
