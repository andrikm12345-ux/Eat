import type { NutritionEvidence } from '../src/domain/types.js';
import {
  manufacturerDomains,
  readRetailCard,
  retailerDomains,
  retailUrl,
  safeWebUrl,
  supportsRetailExtract,
} from './retailEvidence.js';
import { json, readJson } from './http.js';
import { session } from './sharedAi.js';
import type { Deps } from './types.js';

const ENDPOINT = 'https://api.tavily.com/search';
const MAX_QUERY = 300;
const MAX_RESULTS = 4;
const MAX_SNIPPET = 600;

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
  const domains = stores.length ? [...new Set([...stores, ...manufacturers])] : [];
  const fetchImpl = d.fetchImpl ?? fetch;
  let upstream: Response;
  try {
    upstream = await fetchImpl(ENDPOINT, {
      method: 'POST',
      signal: AbortSignal.timeout(4500),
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
  const results: SearchHit[] = (Array.isArray(raw.results) ? raw.results : [])
    .map((r) => r as Record<string, unknown>)
    .filter(
      (r) => typeof r.url === 'string' && !!safeWebUrl(r.url) && typeof r.content === 'string',
    )
    .slice(0, domains.length ? 7 : MAX_RESULTS)
    .map((r) => ({
      title: String(r.title ?? '').slice(0, 160),
      url: String(r.url),
      content: String(r.content).slice(0, MAX_SNIPPET),
    }));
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
      const extract = card === extractCard ? { apiKey, deadline } : undefined;
      const variants = await readRetailCard(cardUrl, fetchImpl, d.now(), extract);
      if (variants.length) hit.url = cardUrl;
      if (variants.length === 1 && variants[0]) hit.evidence = variants[0];
      else if (variants.length > 1) hit.variants = variants;
    }),
  );
  return json({ results });
}
