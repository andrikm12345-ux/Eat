import type { NutritionEvidence, Nutrients } from '../src/domain/types.js';

const STORES: Record<string, string[]> = {
  'Яндекс Еда': ['eda.yandex.ru', 'eats.yandex.ru'],
  'Яндекс Лавка': ['lavka.yandex.ru'],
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
      return text.includes(stem) || hosts.some((host) => text.includes(host));
    })
    .flatMap(([, hosts]) => hosts);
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
  if (
    !url ||
    !Object.values(STORES)
      .flat()
      .includes(url.hostname.replace(/^www\./, ''))
  )
    return;
  if (url.pathname === '/') return;
  if (
    url.hostname.replace(/^www\./, '') === 'vkusvill.ru' &&
    /^\/goods\/[^/]+-\d+(?:\.html)?\/?$/.test(url.pathname)
  ) {
    url.pathname = url.pathname.replace(/(?:\.html)?\/?$/, '/');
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
  const basis = /100\s*мл/i.test(plain(fact.name)) ? ('100ml' as const) : ('100g' as const);
  return (fact.value as string)
    .split(/\r?\n|<br\s*\/?\s*>/i)
    .slice(0, 12)
    .flatMap((line) => {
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
}

export function parseRetailCard(html: string, url: string, now: number): NutritionEvidence[] {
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
    };
    const facts = documentedFacts(product.additionalProperty);
    if (facts.length) return facts.map((fact) => ({ ...named, ...fact }));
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

export async function readRetailCard(raw: string, fetchImpl: typeof fetch, now: number) {
  const url = retailUrl(raw);
  if (!url) return [];
  try {
    const response = await fetchImpl(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(2200),
      headers: { accept: 'text/html' },
    });
    if (
      response.redirected ||
      !response.ok ||
      !response.headers.get('content-type')?.includes('text/html')
    )
      return [];
    const reader = response.body?.getReader();
    if (!reader) return [];
    const decoder = new TextDecoder();
    let html = '';
    let bytes = 0;
    try {
      while (bytes < 384_000) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        html += decoder.decode(chunk.value, { stream: true });
      }
    } finally {
      void reader.cancel().catch(() => undefined);
    }
    return parseRetailCard(html, url.href, now);
  } catch {
    return [];
  }
}
