import type { NutritionEvidence } from '../src/domain/types.js';
import {
  manufacturerDomains,
  readRetailCard,
  retailerDomains,
  retailUrl,
  safeWebUrl,
  supportsRetailExtract,
  YANDEX_FOOD_DOMAINS,
} from './retailEvidence.js';
import { json, readJson } from './http.js';
import { session } from './sharedAi.js';
import type { Deps } from './types.js';

const ENDPOINT = 'https://api.tavily.com/search';
const MAX_QUERY = 300;
const MAX_RESULTS = 4;
const MAX_SNIPPET = 600;
const YANDEX_WORDS =
  /(?<!\p{L})(?:яндекс(?:\s+(?:ед[ауыие]|лавк\p{L}*)|а)?|лавк[аиуеой]*|раздел)(?!\p{L})/giu;

export type SearchHit = {
  title: string;
  url: string;
  content: string;
  evidence?: NutritionEvidence;
  variants?: NutritionEvidence[];
};

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

/** Counts one search for this user today; false when the daily limit is used up. */
async function takeQuota(d: Deps, userId: string, limit: number): Promise<boolean> {
  const path = `search-usage/${userId}/${dayOf(d.now())}.json`;
  for (let i = 0; i < 5; i++) {
    const previous = await d.store.get(path);
    const used = Number((JSON.parse(previous ?? '{}') as { n?: number }).n ?? 0);
    if (used >= limit) return false;
    const next = JSON.stringify({ n: used + 1 });
    if (d.store.compareAndSet) {
      if (await d.store.compareAndSet([{ path, previous, next }])) return true;
    } else {
      await d.store.put(path, next);
      return true;
    }
  }
  return false;
}

/** GET → whether web search is configured (the key itself is never returned). */
export async function searchStatus(d: Deps, req: Request): Promise<Response> {
  if (!(await session(d, req))) return json({ error: 'unauthorized' }, 401);
  return json({ available: !!d.search });
}

/**
 * POST {query} → {results: [{title, url, content}]} from a web search.
 * The key stays on the server; the caller must be signed in and has a daily limit.
 */
export async function webSearch(d: Deps, req: Request): Promise<Response> {
  const deadline = performance.now() + 7300;
  const s = await session(d, req);
  if (!s) return json({ error: 'unauthorized' }, 401);
  const body = await readJson(req);
  const query = typeof body?.query === 'string' ? body.query.trim().slice(0, MAX_QUERY) : '';
  if (query.length < 2) return json({ error: 'bad_request' }, 400);
  const link = safeWebUrl(query);
  if (link && !/\s/.test(query)) {
    const limit = d.search?.dailyLimit ?? 12;
    if (!s.admin && !(await takeQuota(d, s.userId, limit)))
      return json({ error: 'search_daily_limit', limit }, 429);
    const extract = d.search ? { apiKey: d.search.apiKey, deadline } : undefined;
    const variants = await readRetailCard(link.href, d.fetchImpl ?? fetch, d.now(), extract);
    const [first] = variants;
    return json({
      results: first
        ? [
            {
              title: first.name,
              url: first.url,
              content: '',
              variants,
              ...(variants.length === 1 ? { evidence: first } : {}),
            },
          ]
        : [],
    });
  }
  if (!d.search) return json({ error: 'search_unavailable' }, 503);
  const { apiKey, dailyLimit } = d.search;
  if (!s.admin && !(await takeQuota(d, s.userId, dailyLimit)))
    return json({ error: 'search_daily_limit', limit: dailyLimit }, 429);

  const stores = retailerDomains(query);
  const manufacturers = manufacturerDomains(query);
  const otherStores = stores.filter((host) => !YANDEX_FOOD_DOMAINS.includes(host));
  const fetchImpl = d.fetchImpl ?? fetch;
  const byBarcode = /^(?:штрихкод\s+)?\d{8,14}$/iu.test(query);
  let yandex: SearchHit[] = [];
  if (!byBarcode) {
    const priorityDeadline = Math.min(deadline, performance.now() + 2900);
    const first = await searchTavily(query, YANDEX_FOOD_DOMAINS, fetchImpl, apiKey, 1800);
    if (Array.isArray(first)) {
      yandex = first.filter(isYandexCard);
      await verifyCards(yandex, query, fetchImpl, d.now(), priorityDeadline);
      const confirmed = yandex.filter(
        (hit) =>
          (hit.variants ?? (hit.evidence ? [hit.evidence] : [])).every((candidate) =>
            sameRequestedProduct(query, candidate),
          ) && Boolean(hit.evidence || hit.variants?.length),
      );
      if (confirmed.length) return json({ results: confirmed });
    } else {
      const error = (await first.clone().json()) as { status?: number };
      if ([401, 403, 429, 432].includes(error.status ?? 0)) return first;
    }
  }

  const domains = otherStores.length ? [...new Set([...otherStores, ...manufacturers])] : [];
  const stripped = stores.some((host) => YANDEX_FOOD_DOMAINS.includes(host))
    ? query.replace(YANDEX_WORDS, ' ').replace(/\s+/g, ' ').trim()
    : query;
  const fallbackName = stripped || query;
  const fallbackQuery =
    !byBarcode &&
    (fallbackName.length <= 20 || fallbackName !== query) &&
    !/бжу|калорийност|пищев/iu.test(fallbackName)
      ? `${fallbackName} КБЖУ на 100 г`.slice(0, MAX_QUERY)
      : fallbackName;
  const fallback = await searchTavily(
    fallbackQuery,
    domains,
    fetchImpl,
    apiKey,
    Math.max(1, Math.min(4500, Math.floor(deadline - performance.now() - 900))),
  );
  if (!Array.isArray(fallback)) {
    return yandex.length ? json({ results: unconfirmed(yandex) }) : fallback;
  }
  const fallbackCards = byBarcode ? fallback : fallback.filter((hit) => !isYandexCard(hit));
  await verifyCards(fallbackCards, query, fetchImpl, d.now(), deadline, apiKey);
  const combined = new Map<string, SearchHit>();
  for (const hit of [...fallback, ...unconfirmed(yandex)]) {
    if (!combined.has(hit.url)) combined.set(hit.url, hit);
  }
  return json({ results: [...combined.values()].slice(0, 7) });
}

function isYandexCard({ url }: SearchHit) {
  return YANDEX_FOOD_DOMAINS.includes(new URL(url).hostname.replace(/^www\./, ''));
}

function unconfirmed(hits: SearchHit[]) {
  return hits.map(({ title, url, content }) => ({ title, url, content }));
}

function sameRequestedProduct(query: string, candidate: NutritionEvidence) {
  const identity = (value: string) =>
    (
      value
        .toLowerCase()
        .replaceAll('ё', 'е')
        .replace(/калорийность бжу на 100 г вес 1 шт$/u, '')
        .replace(
          /(?<!\p{L})(?:яндекс(?:\s+ед[аыуе])?|лавк[аиуеой]*|раздел|кбжу|бжу|калорийность|найди|со вкусом)(?!\p{L})/gu,
          '',
        )
        .replace(/(\d)(г|кг|мл|л)(?!\p{L})/gu, '$1 $2')
        .match(/[\p{L}\p{N}]+(?:[.,]\d+)?%?/gu) ?? []
    )
      .sort()
      .join(' ');
  const requested = identity(query);
  if (!requested) return false;
  const weight = candidate.packageGrams ? `${candidate.packageGrams} г` : '';
  const volume = candidate.packageMilliliters ? `${candidate.packageMilliliters} мл` : '';
  return [candidate.name, `${candidate.name} ${weight || volume}`].some(
    (name) => identity(name) === requested,
  );
}

async function searchTavily(
  query: string,
  domains: string[],
  fetchImpl: typeof fetch,
  apiKey: string,
  timeout: number,
): Promise<SearchHit[] | Response> {
  let upstream: Response;
  try {
    upstream = await fetchImpl(ENDPOINT, {
      method: 'POST',
      signal: AbortSignal.timeout(timeout),
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        query,
        search_depth: 'basic',
        max_results: domains.length ? 7 : MAX_RESULTS,
        ...(domains.length ? { include_domains: domains } : {}),
        include_answer: false,
      }),
    });
  } catch {
    return json({ error: 'search_upstream_unreachable' }, 502);
  }
  if (!upstream.ok) return json({ error: 'search_upstream_failed', status: upstream.status }, 502);
  let raw: { results?: unknown };
  try {
    raw = (await upstream.json()) as { results?: unknown };
  } catch {
    return json({ error: 'search_upstream_failed' }, 502);
  }
  return (Array.isArray(raw?.results) ? raw.results : [])
    .filter(
      (r) => typeof r?.url === 'string' && !!safeWebUrl(r.url) && typeof r.content === 'string',
    )
    .slice(0, domains.length ? 7 : MAX_RESULTS)
    .map((r) => ({
      title: String(r.title ?? '').slice(0, 160),
      url: String(r.url),
      content: String(r.content).slice(0, MAX_SNIPPET),
    }));
}

async function verifyCards(
  results: SearchHit[],
  query: string,
  fetchImpl: typeof fetch,
  now: number,
  deadline: number,
  apiKey?: string,
) {
  const articles = new Set(query.match(/(?<![\p{L}\p{N}])\d{5,14}(?![\p{L}\p{N}])/gu));
  const seenCards = new Set<string>();
  const cards = results.flatMap((hit) => {
    const url = retailUrl(hit.url);
    if (!url || seenCards.has(url.href)) return [];
    seenCards.add(url.href);
    const exactArticle = url.pathname
      .split(/[^\p{L}\p{N}]+/u)
      .some((segment) => articles.has(segment));
    return [{ hit, cardUrl: url.href, exactArticle }];
  });
  cards.sort((a, b) => Number(b.exactArticle) - Number(a.exactArticle));
  const selected = cards.slice(0, 2);
  const extractCard = selected.find(({ cardUrl }) => supportsRetailExtract(cardUrl));
  await Promise.all(
    selected.map(async (card) => {
      const { hit, cardUrl } = card;
      const extract = apiKey && card === extractCard ? { apiKey, deadline } : undefined;
      const variants = await readRetailCard(cardUrl, fetchImpl, now, extract, deadline);
      if (variants.length) hit.url = cardUrl;
      if (variants.length === 1 && variants[0]) hit.evidence = variants[0];
      else if (variants.length > 1) hit.variants = variants;
    }),
  );
}
