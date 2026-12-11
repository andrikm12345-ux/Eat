import { canSaveDefaultPortion, hasGramNutrition, savedPiece } from './portions';
import { bestMatch, buildIndex, tokenize, stemOf, type IndexedItem } from '../domain/search';
import { atwaterKcal, emptyNutrients, isKcalInconsistent, withKcal } from '../domain/nutrients';
import type { Food, LocalDate, LocalTime } from '../domain/types';
import type { Repos } from '../db/repos';
import { reviewKey, type ReviewDraft, type ReviewItem } from '../state/review';
import type { LabelResult, MealResult } from '../ai/validators';
import {
  candyCount,
  COUNTED_IN_PIECES,
  NOMINAL_PIECE_GRAMS,
  packageAmount,
} from '../domain/pieces';
import type { ParsedItem } from '../domain/mealText';
import type { FoodDraft } from '../domain/off';

import type { WebSource } from './webSearch';

const identity = (name: string) => tokenize(name).map(stemOf).sort().join(' ');
export const sameProduct = (name: string, candidate: string) =>
  identity(name) === identity(candidate);

// These aliases apply only to a specific bundled item, never to web cards or similar brands.
const baseFoodAliases = new Map([
  [identity('Яйцо куриное варёное'), 'base-173424'],
  [identity('Яйцо куриное вкрутую'), 'base-173424'],
  [identity('Яйцо вкрутую'), 'base-173424'],
]);

export function confirmedCatalogMatch(
  index: readonly IndexedItem<Food>[],
  name: string,
): Food | undefined {
  const match = bestMatch(index, name)?.item;
  if (match && sameProduct(name, match.brand ? match.name + ' ' + match.brand : match.name)) {
    return match;
  }
  const id = baseFoodAliases.get(identity(name));
  if (!id) return;
  return index.find(({ item }) => item.id === id && item.source === 'base' && item.verified)?.item;
}
const discrepancy = (left: number, right: number) =>
  Math.abs(left - right) > Math.max(3, Math.max(left, right) * 0.15);

/** Label of the one-piece serving a food keeps (saved from the review screen). */
export const PIECE_LABEL = '1 шт';
const pieceServing = (f: Food): number | undefined =>
  f.preferGrams ? undefined : f.portion?.kind === 'piece' ? f.portion.grams : savedPiece(f)?.grams;

/**
 * Exact product identities can use confirmed catalog or card data. Similar catalog products are alternatives.
 */
export async function mealToDraft(
  r: Repos,
  res: MealResult,
  at: { date: LocalDate; time: LocalTime },
  meta: {
    entrySource: 'ai_photo' | 'ai_text';
    aiRunId: string;
    /** The web references the AI was given, in the order of their numbers; none means no web. */
    refs?: WebSource[];
    textParts?: readonly ParsedItem[];
  },
): Promise<ReviewDraft> {
  const index = buildIndex((await r.foods.list()).filter(hasGramNutrition));
  const items: ReviewItem[] = res.items.map((it) => {
    const ai = {
      name: it.name,
      per100g: withKcal(it.per100g),
      // "web" counts only when a web reference was actually given.
      source: 'ai' as const,
      confidence: it.confidence === 'low' ? ('low' as const) : ('medium' as const),
      assumed: it.assumed,
    };
    const exact = confirmedCatalogMatch(index, it.name);
    const evidence = (meta.refs ?? []).filter(
      ({ evidence }) =>
        evidence?.basis === '100g' &&
        sameProduct(it.name, evidence.name) &&
        sameProduct(it.searchHint, evidence.name),
    );
    const [candidate] = evidence;
    const facts = candidate?.evidence;
    const conflict =
      facts &&
      evidence.some(
        ({ evidence: other }) =>
          other &&
          (['kcal', 'protein', 'fat', 'carbs'] as const).some((k) =>
            discrepancy(facts.nutrients[k], other.nutrients[k]),
          ),
      );
    const own = exact ? pieceServing(exact) : undefined;
    const parts = meta.textParts ?? [];
    const part =
      parts.length === 1 && res.items.length === 1
        ? parts[0]
        : parts.find((p) => sameProduct(p.query, it.name) || sameProduct(p.query, it.searchHint));
    const count = packageAmount(part?.raw ?? it.name)
      ? undefined
      : ((part && candyCount(part.query, part.count)) ?? it.pieces);
    const total = part?.grams ?? it.grams;
    const estimated = own ? exact?.portion?.estimatedGrams : part?.grams == null;
    const pieceGrams = count ? (own ?? total / count) : undefined;
    const piece =
      pieceGrams && pieceGrams > 0 && pieceGrams <= 2000 && !exact?.preferGrams
        ? { grams: pieceGrams, ...(estimated ? { estimated: true as const } : {}) }
        : undefined;
    const grams =
      piece && count && own && part?.grams == null
        ? Math.round(count * piece.grams * 10) / 10
        : total;
    if (exact && (exact.source === 'user' || !facts)) {
      const f = exact;
      return {
        key: reviewKey(),
        grams,
        ...(piece ? { piece } : {}),
        ...(canSaveDefaultPortion(f) ? { canSavePortion: true as const } : {}),
        name: f.name,
        per100g: f.per100g,
        foodId: f.id,
        source: 'catalog',
        confidence: it.confidence,
        assumed: it.assumed,
        ...(it.assumption ? { assumption: it.assumption } : {}),
        alt: ai,
      };
    }
    const candidateFood =
      exact ?? bestMatch(index, it.searchHint)?.item ?? bestMatch(index, it.name)?.item;
    const alt = candidateFood
      ? {
          name: candidateFood.name,
          per100g: candidateFood.per100g,
          source: 'catalog' as const,
          foodId: candidateFood.id,
        }
      : undefined;
    const site = facts && !conflict ? candidate : undefined;
    return {
      key: reviewKey(),
      grams,
      ...(piece ? { piece } : {}),
      ...ai,
      ...(site && facts ? { site, per100g: facts.nutrients, source: 'web' as const } : {}),
      ...(piece?.estimated ? { assumed: true } : {}),
      ...(conflict
        ? { evidenceWarning: 'Карточки товара расходятся. Сверьте КБЖУ с упаковкой.' }
        : {}),
      ...(it.assumption ? { assumption: it.assumption } : {}),
      ...(alt ? { alt } : {}),
    };
  });
  return {
    items,
    entrySource: meta.entrySource,
    aiRunId: meta.aiRunId,
    analysis: 'ai',
    date: at.date,
    time: at.time,
    ...(res.notes ? { notes: res.notes } : {}),
    // The AI's guess of the meal (from the food alone, without the time of day) is not used: it
    // once called a 21:15 khachapuri "Завтрак". The meal follows the entry's time instead.
  };
}

/** The AI fills "100 г = 100" when a label only gives values per 100 g: that is no serving. */
const isHundredGrams = (s: { label: string; grams: number }) =>
  s.grams === 100 && /^\s*100\s*г/i.test(s.label);

/** "Сделано в Венгрии", "Произведено в…": a country of origin, not a manufacturer (often misread as the brand). */
export const NOT_A_BRAND = /(^|\s)(сделан\S*|произведен\S*|изготовлен\S*|страна|made\s+in)(\s|$)/i;

export { COUNTED_IN_PIECES };

/** "Пицца No2" → "Пицца №2": a Latin "No" before a number is the numero sign. */
export const tidyName = (s: string): string => s.replace(/\bNo\.?\s?(?=\d)/g, '№').trim();

/** A printed label's calories follow protein/fat/carbs closely: more than 10 % apart is a misread. */
const LABEL_KCAL_TOLERANCE = 0.1;

const medianOf = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
};

/**
 * Several reads of the same label: every number is the median of the reads that have it (an
 * optional number needs at least half of the reads), so one misread digit is outvoted.
 * Name, brand, barcode and serving come from the first read that has them.
 */
export function mergeLabelReads(reads: readonly LabelResult[]): LabelResult {
  const first = reads[0] as LabelResult;
  if (reads.length < 2) return first;
  // Every read is first brought to per 100 g (a per-serving read by the exact rule), then they vote.
  const isPhysicalBasis = (r: LabelResult) =>
    r.per !== '100ml' && (r.per !== 'serving' || isCountedPiece(r) || !!r.serving?.grams);
  const normalized = isPhysicalBasis(first);
  const compatible = reads.filter((r) =>
    normalized ? isPhysicalBasis(r) : first.per === r.per && !isPhysicalBasis(r),
  );
  const per100s = compatible.map(per100gOf);
  const per100g: Record<string, number> = {};
  const keys = new Set(per100s.flatMap((p) => Object.keys(p)));
  for (const k of keys) {
    const xs = per100s
      .map((p) => (p as Record<string, number | undefined>)[k])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (xs.length >= Math.ceil(compatible.length / 2)) per100g[k] = medianOf(xs);
  }
  return {
    ...first,
    name: reads.find((r) => r.name)?.name ?? null,
    brand: reads.find((r) => r.brand)?.brand ?? null,
    barcode: reads.find((r) => r.barcode)?.barcode ?? null,
    serving: servingOf(reads.find((r) => r.serving) ?? first) ?? null,
    per100g: per100g as LabelResult['per100g'],
    // already converted: the merged read is per 100 g
    per: normalized ? undefined : first.per,
  };
}

/** Vitamins counted in micrograms. */
const MICROGRAM_KEYS = new Set(['vitA', 'vitD', 'vitK', 'vitB9', 'vitB12']);

/** A tablet, capsule and the like whose numbers are given per piece. */
const isCountedPiece = (res: LabelResult): boolean =>
  res.per === 'serving' && !!res.serving && COUNTED_IN_PIECES.test(res.serving.label);

/**
 * Values per 100 g of a label read. Numbers printed per serving are converted here by the exact rule
 * (value × 100 ÷ mass of the serving); the model only reads them, it is not trusted with the
 * arithmetic. A counted piece (tablet, capsule) uses a fixed internal mass.
 */
export function per100gOf(res: LabelResult): LabelResult['per100g'] {
  if (res.per !== 'serving') return res.per100g;
  const g = isCountedPiece(res) ? NOMINAL_PIECE_GRAMS : (res.serving?.grams ?? 0);
  if (!(g > 0)) return res.per100g;
  const out: Record<string, number> = {};
  for (const [k, raw] of Object.entries(res.per100g)) {
    // A supplement's microgram vitamins left in milligrams (B12 «0,0025 мг» read as 0.0025 µg):
    // no dose is below 0.1 µg, so such a number is in mg.
    const v =
      typeof raw === 'number' && MICROGRAM_KEYS.has(k) && raw > 0 && raw < 0.1 ? raw * 1000 : raw;
    if (typeof v === 'number' && Number.isFinite(v))
      out[k] = Math.round(((v * 100) / g) * 1000) / 1000;
  }
  return out as LabelResult['per100g'];
}

/** The serving to keep: a counted piece gets its fixed internal mass. */
export function servingOf(res: LabelResult): LabelResult['serving'] {
  if (res.serving && isCountedPiece(res))
    return { label: res.serving.label, grams: NOMINAL_PIECE_GRAMS };
  return res.serving;
}

/** Product draft from a label read (per 100 g), with warnings incl. Atwater check. */
export function labelToDraft(
  res: LabelResult,
  barcode?: string,
): { draft: FoodDraft; warnings: string[] } {
  const per100g = withKcal(per100gOf(res));
  const warnings = [...res.warnings];
  const serving = servingOf(res);
  const counted = !!serving && COUNTED_IN_PIECES.test(serving.label) && !isHundredGrams(serving);
  const withoutMass =
    res.per === 'serving' && !counted && !(res.serving?.grams && res.serving.grams > 0);
  const volumeBased = res.per === '100ml';
  if (!counted && isKcalInconsistent(per100g, LABEL_KCAL_TOLERANCE)) {
    warnings.push(
      `На фото прочитано ${Math.round(per100g.kcal)} ккал. Оценка по БЖУ ≈ ${Math.round(atwaterKcal(per100g))} ккал. Сверьте цифры и единицы с упаковкой.`,
    );
  }
  if (withoutMass) warnings.push('Данные указаны на порцию. Её можно сохранить без веса.');
  if (res.confidence === 'low')
    warnings.push('Низкая уверенность распознавания — сверьте с упаковкой.');
  return {
    draft: {
      name: tidyName(res.name ?? ''),
      ...(res.brand && !NOT_A_BRAND.test(res.brand) ? { brand: res.brand } : {}),
      ...((barcode ?? res.barcode) ? { barcode: (barcode ?? res.barcode) as string } : {}),
      per100g: withoutMass || volumeBased ? emptyNutrients() : per100g,
      ...(withoutMass || volumeBased
        ? {
            portion: {
              label: volumeBased ? '100 мл' : (serving?.label ?? 'порция'),
              kind: volumeBased ? ('ml' as const) : ('serving' as const),
              nutrients: per100g,
              ...(volumeBased ? { milliliters: 100 } : {}),
            },
          }
        : {}),
      servings:
        !volumeBased && serving && serving.grams > 0 && !isHundredGrams(serving) ? [serving] : [],
      // Tablets, capsules and the like are counted in pieces, not weighed.
      ...(counted && serving ? { unit: serving.label } : {}),
    },
    warnings,
  };
}

/**
 * Recipe ingredients from an AI meal parse: exact verified catalog matches are used
 * directly; other items become unverified user foods with the AI per-100 g values.
 * The recipe editor itself is the review step (nothing is saved to the diary).
 */
export async function mealToIngredients(
  r: Repos,
  res: MealResult,
): Promise<{ foodId: string; grams: number }[]> {
  const index = buildIndex((await r.foods.list()).filter(hasGramNutrition));
  const out: { foodId: string; grams: number }[] = [];
  for (const it of res.items) {
    const m = bestMatch(index, it.searchHint) ?? bestMatch(index, it.name);
    if (m && sameProduct(it.name, m.item.brand ? m.item.name + ' ' + m.item.brand : m.item.name)) {
      out.push({ foodId: m.item.id, grams: it.grams });
    } else {
      const f = await r.foods.add({
        name: it.name,
        per100g: withKcal(it.per100g),
        servings: [],
        source: 'user',
        verified: false,
      });
      out.push({ foodId: f.id, grams: it.grams });
    }
  }
  return out;
}
