import { canSaveDefaultPortion, defaultPortion, hasGramNutrition, portionItem } from './portions';
import { candyCount } from '../domain/pieces';
import type { WebSource } from './webSearch';
import { PROMPT_MEAL } from '../ai/prompts';
import { runAi } from '../ai/run';
import { validateMeal } from '../ai/validators';
import type { Repos } from '../db/repos';
import { parseMealText, resolveGrams, type ParsedItem } from '../domain/mealText';
import { buildIndex } from '../domain/search';
import type { Food, LocalDate, LocalTime } from '../domain/types';
import { reviewKey, type ReviewDraft, type ReviewItem } from '../state/review';
import { confirmedCatalogMatch, sameProduct, mealToDraft } from './aiFood';
import {
  itemsFromMemory,
  loadMemory,
  mapItemsToParts,
  partOf,
  recall,
  type MemoryPart,
} from './mealMemory';
import { jobIdFor } from './jobId';
import { searchWeb } from './webSearch';

/** Without a stated quantity a catalog match must be almost exact. */

/** At most this many parts are looked up on the web per description (every lookup is a request). */
export const MAX_WEB_PARTS = 3;

/**
 * Shops, cafes and brands people write in Russian and in lower case ("пятёрочка кафе",
 * "сникерс", "доширак"): a reference knows their real portion and values.
 */
const CHAINS =
  /(?<!\p{L})(?:пят[её]рочк\p{L}*|магнит\p{L}*|вкусвилл\p{L}*|перекр[её]ст\p{L}*|ашан\p{L}*|дикси|самокат\p{L}*|окей|лента|ленту|ленте|азбук\p{L}*\s+вкуса|бургер\s*кинг\p{L}*|макдоналдс\p{L}*|макдональдс\p{L}*|вкусно-и-точка|ростикс\p{L}*|kfc|кфс|додо|subway|сабвей|жар\s*свежар\p{L}*|жар\s*пицц\p{L}*|папа\s*джонс\p{L}*|доминос|пицц[аыу]\s*хат|суши\s*вок|теремк\p{L}*|теремок|шоколадниц\p{L}*|крошк\p{L}*\s+картошк\p{L}*|старбакс\p{L}*|кофе\s*хауз\p{L}*|кафе|столов\p{L}*|из магазина|сникерс\p{L}*|марс|твикс\p{L}*|баунти|киткат|кит\s*кат|доширак\p{L}*|ролтон\p{L}*|роллтон\p{L}*|бигбон|биг\s*бон|лейс\p{L}*|читос\p{L}*|принглс\p{L}*|даниссимо|активиа|простоквашино|растишк\p{L}*|чудо|агуша)(?!\p{L})/iu;

/** A brand, a title, a shop or a cafe in the fragment: what only a reference can tell. */
const looksBranded = (raw: string) =>
  /[A-Za-z«"“]/.test(raw) || /\s[А-ЯЁ][а-яё]{2,}/.test(raw) || CHAINS.test(raw);

/** The part's quantity is stated (grams, volume or a count), so the catalog can answer alone. */
const hasQuantity = (p: ParsedItem) => p.grams !== null || p.count !== null;

export function catalogPortion(p: ParsedItem, foods: readonly Food[]): ReviewItem | undefined {
  const matches = foods.filter((food) =>
    sameProduct(p.query, food.brand ? food.name + ' ' + food.brand : food.name),
  );
  const food = matches.length === 1 ? matches[0] : undefined;
  const portion = food && defaultPortion(food);
  if (!food || !portion) return;
  const count =
    p.milliliters !== undefined
      ? portion.milliliters && p.milliliters / portion.milliliters
      : (p.count ?? (p.grams === null ? 1 : undefined));
  if (!count || !Number.isFinite(count) || count <= 0) return;
  const snapshot = portionItem(food, portion, count);
  return {
    key: reviewKey(),
    name: food.name,
    foodId: food.id,
    source: 'catalog',
    grams: snapshot.grams,
    per100g: food.per100g,
    snapshot,
  };
}

export function markVolumeEstimate(item: ReviewItem, part: ParsedItem): ReviewItem {
  if (part.milliliters === undefined) return item;
  return {
    ...item,
    confidence: 'low',
    assumption: 'Масса оценена по объёму из расчёта 1 мл ≈ 1 г. Уточните вес.',
  };
}

/**
 * Which parts to search the web for: only branded ones (a brand, a title, a shop or a cafe is
 * what a catalog and the AI cannot know), at most MAX_WEB_PARTS. Ordinary food needs no reference, and every
 * lookup makes the answer slower and the AI's message longer.
 */
export function pickWebParts(parts: ParsedItem[]): ParsedItem[] {
  return parts.filter((p) => looksBranded(p.raw)).slice(0, MAX_WEB_PARTS);
}

/** "мёдом", "сахаром", "маслом", "подливкой": one word in the instrumental case, no quantity. */
const ADD_ON = /^[а-яё]+(?:ом|ем|ой|ей|ами|ями)$/iu;
/** "ветчиной пятёрочка кафе": starts with such a word and goes on. */
const ADD_ON_FIRST = /^[а-яё]+(?:ом|ем|ой|ей|ами|ями)\s/iu;
/** The dish before already has "с …": "хачапури с сыром" and then "ветчиной …". */
const WITH_BEFORE = /(?<!\p{L})(?:с|со)\s+\p{L}+$/iu;
/** "салат из огурцов": the next fragment may be one more thing it is made of. */
const MADE_FROM = /(?<!\p{L})из\s+\p{L}+$/iu;
const PLURAL_FIRST = /^[а-яё]+(?:ов|ёв|ев|ей|ых|их)(?:\s|$)/iu;

/** The fragment goes on the dish before it ("кофе с молоком" + "сахаром"). */
export function continuesDish(prev: ParsedItem, p: ParsedItem): boolean {
  if (hasQuantity(p)) return false;
  const q = p.query.trim();
  return (
    ADD_ON.test(q) ||
    (ADD_ON_FIRST.test(q) && WITH_BEFORE.test(prev.query.trim())) ||
    (MADE_FROM.test(prev.query.trim()) && PLURAL_FIRST.test(q))
  );
}

/** A dish with the add-ons glued to it, and the fragments it was made of. */
export type PartGroup = { part: ParsedItem; members: ParsedItem[] };

/**
 * Fragments with add-ons glued to the dish before them: "кофе с молоком" + "сахаром" →
 * "кофе с молоком и сахаром". `include` limits it to some fragments (a fragment is glued only
 * to a neighbour that is included too).
 */
export function groupParts(
  parts: ParsedItem[],
  include: ReadonlySet<ParsedItem> = new Set(parts),
): PartGroup[] {
  const out: PartGroup[] = [];
  parts.forEach((p, i) => {
    if (!include.has(p)) return;
    const prev = parts[i - 1];
    const last = out[out.length - 1];
    if (prev && last && include.has(prev) && continuesDish(prev, p)) {
      last.part = {
        ...last.part,
        raw: `${last.part.raw.trim()} и ${p.raw.trim()}`,
        query: `${last.part.query} ${p.query}`,
      };
      last.members.push(p);
    } else out.push({ part: p, members: [p] });
  });
  return out;
}

/**
 * The parts the catalog could not answer, with add-ons glued to the dish before them, so the AI
 * sees "кофе с молоком и сахаром" and not two unrelated lines "кофе с молоком" and "сахаром".
 * A part is glued only to a neighbour that goes to the AI as well.
 */
export function groupAddOns(parts: ParsedItem[], rest: ReadonlySet<ParsedItem>): ParsedItem[] {
  return groupParts(parts, rest).map((g) => g.part);
}

/** Renumbers "[1] …" reference lines so numbers stay unique across several searches. */
export function renumber(text: string, offset: number): string {
  return text.replace(/^\[(\d+)\]/gm, (_m, n: string) => `[${Number(n) + offset}]`);
}

/**
 * The AI message: the fragments the catalog could not answer, each with its own web reference.
 * With `whole` the AI also gets the full description (so an add-on like sugar or honey is read
 * in its dish) and the list of what the catalog has already counted (so it is not repeated).
 */
export function partsMessage(
  parts: ParsedItem[],
  refs: Map<string, string>,
  whole?: { text: string; done: string[] },
): string {
  const lines = parts.map((p) => `- ${p.raw.trim()}`).join('\n');
  const head = whole
    ? `Приём пищи целиком: «${whole.text.trim()}».\n${
        whole.done.length ? `Уже посчитано по базе, не повторяй: ${whole.done.join('; ')}.\n` : ''
      }Оцени только эти позиции (добавки к блюду — сахар, мёд, масло, соус — относятся к блюду из описания):\n`
    : '';
  const refText = parts
    .filter((p) => refs.has(p.raw))
    .map((p) => `Справка для «${p.query}»:\n${refs.get(p.raw) ?? ''}`)
    .join('\n\n');
  if (!refText) return `${head}${lines}`;
  return `${head}${lines}\n\nСправка из интернета (результаты поиска, могут быть неточными или относиться к другому продукту). Для каждого продукта: если справка относится именно к нему — возьми из неё калорийность и БЖУ на 100 г, поставь "source": "web" и "sourceRef": номер справки [N], из которой взял цифры; если нет — игнорируй её и поставь "source": "estimate".\n${refText}`;
}

/**
 * "Описать" by parts. Each fragment of the description goes the cheapest way that is exact:
 * 1. a fragment with a stated quantity that matches the catalog is taken from the catalog;
 * 2. the others (add-ons glued to their dish) go to the AI together with the whole description
 *    and the list of what the catalog counted; only branded ones are looked up on the web
 *    (a few, in parallel). The AI estimates only them and says per item whether the numbers
 *    came from the web or are its own estimate.
 * With nothing parsed, the whole text goes to the AI as before. Throws when the AI fails
 * (the caller falls back to the local analysis).
 */
export type MealStage = 'catalog' | 'sources' | 'nutrients' | 'result';

export async function analyzeMealByParts(
  r: Repos,
  text: string,
  at: { date: LocalDate; time: LocalTime },
  progress?: (stage: MealStage) => void,
): Promise<ReviewDraft> {
  progress?.('catalog');
  const parts = parseMealText(text);
  const foods = await r.foods.list();
  const personalPortions = foods.filter((food) => food.verified && defaultPortion(food));
  const index = buildIndex(foods.filter(hasGramNutrition));
  const mem = await loadMemory(r);
  const known: ReviewItem[] = [];
  const memory: MemoryPart[] = [];
  const done: string[] = [];
  const rest: ParsedItem[] = [];
  for (const g of groupParts(parts)) {
    const p = g.members.length === 1 ? g.part : null;
    const portion = p && catalogPortion(p, personalPortions);
    if (portion) {
      known.push(portion);
      done.push(g.part.raw.trim());
      continue;
    }
    // A phrase saved before comes back as it was saved, without the AI.
    const needsCandyPieces = p && candyCount(p.query, p.count) !== undefined;
    const hit = recall(mem, g.part);
    if (hit && (!needsCandyPieces || hit.items.some((item) => item.piece))) {
      const items = itemsFromMemory(hit, g.part).map((item) => markVolumeEstimate(item, g.part));
      known.push(...items);
      memory.push(partOf(g.part, items));
      done.push(g.part.raw.trim());
      continue;
    }
    // A dish with add-ons goes to the AI whole; a plain fragment may be in the catalog.
    // A quantity makes the catalog enough; without one only a near-exact name does ("банан"),
    // and the usual portion of that food is taken.
    const food = p ? confirmedCatalogMatch(index, p.query) : undefined;
    if (p && food && (!needsCandyPieces || food.preferGrams)) {
      known.push(
        markVolumeEstimate(
          {
            key: reviewKey(),
            name: food.name,
            grams: resolveGrams(p, food),
            per100g: food.per100g,
            foodId: food.id,
            source: 'catalog',
            ...(canSaveDefaultPortion(food) ? { canSavePortion: true } : {}),
            confidence: hasQuantity(p) ? 'high' : 'medium',
          },
          p,
        ),
      );
      done.push(p.raw.trim());
    } else rest.push(g.part);
  }

  // Everything is remembered or in the catalog: no AI and no web needed.
  if (parts.length > 0 && rest.length === 0) {
    progress?.('result');
    return {
      items: known,
      entrySource: 'text',
      analysis: 'local',
      date: at.date,
      time: at.time,
      ...(memory.length ? { memory } : {}),
    };
  }

  // Nothing could be split: the whole description goes through as one fragment.
  const split = rest.length > 0;
  const todo: ParsedItem[] = split
    ? rest
    : [{ raw: text.trim(), query: text.trim(), grams: null, count: null }];
  const toSearch = pickWebParts(todo);
  if (toSearch.length) progress?.('sources');
  const found = await Promise.all(toSearch.map((p) => searchWeb(r, p.query)));
  const refs = new Map<string, string>();
  const sources: WebSource[] = [];
  toSearch.forEach((p, i) => {
    const web = found[i];
    if (!web) return;
    refs.set(p.raw, renumber(web.text, sources.length));
    sources.push(...web.sources);
  });

  progress?.('nutrients');
  const { value, runId } = await runAi(r, {
    kind: 'text',
    vision: false,
    system: PROMPT_MEAL,
    content: [
      {
        type: 'text',
        text: partsMessage(todo, refs, split ? { text, done } : undefined),
      },
    ],
    validate: validateMeal,
    jobId: jobIdFor(text),
  });
  progress?.('result');
  const aiDraft = await mealToDraft(r, value, at, {
    entrySource: 'ai_text',
    aiRunId: runId,
    refs: sources,
    textParts: todo,
  });
  // Each phrase the AI answered is remembered on save (with the user's corrections).
  const learned = split ? mapItemsToParts(todo, aiDraft.items) : [];
  const allMemory = [...memory, ...learned];
  return {
    ...aiDraft,
    items: [...known, ...aiDraft.items],
    ...(sources.length > 0 ? { sources } : {}),
    ...(allMemory.length ? { memory: allMemory } : {}),
  };
}
