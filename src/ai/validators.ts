// Hand-written validators for the strict JSON schemas of prompts A, B and C.

import { isKcalInconsistent } from '../domain/nutrients';
import { COUNTED_IN_PIECES } from '../domain/pieces';
import type { Confidence } from '../domain/types';

export type Valid<T> = { ok: true; value: T } | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
export const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const CONF: Confidence[] = ['high', 'medium', 'low'];

export type MealItem = {
  name: string;
  grams: number;
  per100g: { kcal: number; protein: number; fat: number; carbs: number; fiber?: number };
  confidence: Confidence;
  assumed: boolean;
  /** Where the per-100 g numbers came from: a web reference or the model's own estimate. */
  source?: 'web' | 'estimate';
  /** Number of the web reference [N] the numbers were taken from (only with source web). */
  sourceRef?: number;
  /** What the model took for granted without being told ("без сахара"): shown for checking. */
  assumption?: string;
  searchHint: string;
  /** A count can be known before the weight of one piece is known. */
  pieces?: number;
  pieceGrams?: number;
};
export type MealResult = { items: MealItem[]; mealGuess: string | null; notes: string };

export function per100(
  v: unknown,
  path: string,
  errors: string[],
  required: string[],
  optional: string[],
) {
  if (!isObj(v)) {
    errors.push(`${path}: нужен объект`);
    return null;
  }
  const out: Record<string, number> = {};
  for (const k of required) {
    if (!num(v[k])) errors.push(`${path}.${k}: нужно число ≥ 0`);
    else out[k] = v[k] as number;
  }
  for (const k of optional) {
    if (v[k] === undefined || v[k] === null) continue;
    if (!num(v[k])) errors.push(`${path}.${k}: нужно число ≥ 0 или null`);
    else out[k] = v[k] as number;
  }
  return out;
}

/** Pieces are a convenience: broken values are dropped instead of failing the whole answer. */
export function pieceInfo(
  it: Record<string, unknown>,
  allowCountOnly = false,
): { pieces?: number; pieceGrams?: number } {
  const n = it.pieces;
  const g = it.pieceGrams;
  if (typeof n !== 'number' || !(n > 0 && n <= 100)) return {};
  if (allowCountOnly && g == null) return { pieces: n };
  if (typeof g !== 'number' || !(g > 0 && g <= 2000)) return {};
  return { pieces: n, pieceGrams: g };
}

/** Latin letters that look like Cyrillic ones, slipped into a Russian word ("ХачапуRи"). */
const LOOKALIKE: Record<string, string> = {
  a: 'а',
  e: 'е',
  o: 'о',
  p: 'р',
  c: 'с',
  x: 'х',
  y: 'у',
  k: 'к',
  m: 'м',
  t: 'т',
  b: 'в',
  h: 'н',
  r: 'р',
  A: 'А',
  E: 'Е',
  O: 'О',
  P: 'Р',
  C: 'С',
  X: 'Х',
  Y: 'У',
  K: 'К',
  M: 'М',
  T: 'Т',
  B: 'В',
  H: 'Н',
  R: 'Р',
};
const QUANTITY =
  /\s*,?\s*\d+(?:[.,]\d+)?\s*(?:кг|г|гр|грамм\p{L}*|мл|л|шт|ч\.?\s*л\.?|ст\.?\s*л\.?)(?!\p{L})\.?/giu;

/**
 * The AI's name of a food, tidied: a Latin letter inside a Russian word becomes Cyrillic, and the
 * quantity it sometimes writes into the name ("Гречка варёная 200 г", "Сахар 2 ч.л.") goes.
 */
export function cleanName(name: string): string {
  const fixed = name.replace(/\p{L}+/gu, (w) =>
    /[а-яё]/iu.test(w) && /[a-z]/i.test(w)
      ? // Inside a word the letter is small ("ХачапуRи" → "Хачапури"), at its start it stays.
        w.replace(/[a-z]/gi, (c, i: number) => {
          const ru = LOOKALIKE[c] ?? c;
          return i > 0 ? ru.toLowerCase() : ru;
        })
      : w,
  );
  const short = fixed.replace(QUANTITY, '').replace(/\s+/g, ' ').trim();
  return short || fixed.trim();
}

/** What to look the food up by: the name without "готовая" and a remark in brackets. */
function hintOf(name: string): string {
  const hint = cleanName(name)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/(?<!\p{L})готов\p{L}*/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return hint || cleanName(name);
}

export function validateMeal(data: unknown): Valid<MealResult> {
  const errors: string[] = [];
  if (!isObj(data)) return { ok: false, errors: ['корень: нужен объект'] };
  if (!Array.isArray(data.items) || data.items.length === 0)
    errors.push('items: нужен непустой массив');
  const items: MealItem[] = [];
  (Array.isArray(data.items) ? data.items : []).forEach((it: unknown, i: number) => {
    const p = `items[${i}]`;
    if (!isObj(it)) {
      errors.push(`${p}: нужен объект`);
      return;
    }
    if (typeof it.name !== 'string' || !it.name.trim()) errors.push(`${p}.name: нужна строка`);
    if (!num(it.grams) || (it.grams as number) > 5000) errors.push(`${p}.grams: число 0–5000`);
    const n = per100(
      it.per100g,
      `${p}.per100g`,
      errors,
      ['kcal', 'protein', 'fat', 'carbs'],
      ['fiber'],
    );
    if (!CONF.includes(it.confidence as Confidence))
      errors.push(`${p}.confidence: high|medium|low`);
    if (it.assumed !== undefined && typeof it.assumed !== 'boolean')
      errors.push(`${p}.assumed: boolean`);
    if (n && typeof it.name === 'string' && num(it.grams)) {
      items.push({
        name: cleanName(it.name),
        grams: it.grams as number,
        per100g: n as MealItem['per100g'],
        confidence: (CONF.includes(it.confidence as Confidence)
          ? it.confidence
          : 'low') as Confidence,
        assumed: it.assumed === true,
        source: it.source === 'web' ? 'web' : 'estimate',
        ...(typeof it.assumption === 'string' && it.assumption.trim()
          ? { assumption: it.assumption.trim().slice(0, 60) }
          : {}),
        ...(it.source === 'web' &&
        typeof it.sourceRef === 'number' &&
        Number.isInteger(it.sourceRef) &&
        it.sourceRef > 0
          ? { sourceRef: it.sourceRef }
          : {}),
        ...pieceInfo(it, true),
        searchHint: hintOf(
          typeof it.searchHint === 'string' && it.searchHint.trim() ? it.searchHint : it.name,
        ),
      });
    }
  });
  if (data.notes !== undefined && data.notes !== null && typeof data.notes !== 'string')
    errors.push('notes: строка');
  if (errors.length) return { ok: false, errors };
  // Second line of defence after the prompt's own self-check: numbers that cannot be right are
  // not hidden, the item is marked "low" so the review screen asks the person to check it.
  const doubtful: string[] = [];
  for (const it of items) {
    const n = it.per100g;
    if (isKcalInconsistent(n) || n.protein + n.fat + n.carbs > 100.5) {
      it.confidence = 'low';
      doubtful.push(it.name);
    }
  }
  const baseNotes = typeof data.notes === 'string' ? data.notes : '';
  const warn = doubtful.length ? `Калории не сходятся с БЖУ: ${doubtful.join(', ')}.` : '';
  return {
    ok: true,
    value: {
      items,
      mealGuess:
        typeof data.mealGuess === 'string' && data.mealGuess !== 'null' ? data.mealGuess : null,
      notes: [baseNotes, warn].filter(Boolean).join(' ').slice(0, 300),
    },
  };
}

/**
 * Vitamins and minerals a label may carry (per 100 g, in the units of NUTRIENT_DEFS: mg, µg, and
 * omega-3 in g). Read from the "Состав" table of supplements and fortified products.
 */
export const LABEL_MICRO_KEYS = [
  'sodium',
  'potassium',
  'calcium',
  'iron',
  'magnesium',
  'zinc',
  'vitA',
  'vitC',
  'vitD',
  'vitE',
  'vitK',
  'vitB1',
  'vitB2',
  'vitB3',
  'vitB6',
  'vitB9',
  'vitB12',
  'omega3',
] as const;

export type LabelResult = {
  name: string | null;
  brand: string | null;
  barcode: string | null;
  per100g: {
    kcal: number;
    protein: number;
    fat: number;
    carbs: number;
    fiber?: number;
    sugar?: number;
    satFat?: number;
    salt?: number;
  } & Partial<Record<(typeof LABEL_MICRO_KEYS)[number], number>>;
  /** What the numbers are given for: 100 g, or one serving / tablet (then the app converts them). */
  per?: 'serving' | '100ml';
  serving: { label: string; grams: number } | null;
  confidence: Confidence;
  warnings: string[];
};

const strOrNull = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function validateLabel(data: unknown): Valid<LabelResult> {
  const errors: string[] = [];
  if (!isObj(data)) return { ok: false, errors: ['корень: нужен объект'] };
  const printed = isObj(data.per100g) ? data.per100g : null;
  const energyKj = data.energyKj;
  const n = per100(
    printed &&
      printed.kcal == null &&
      typeof energyKj === 'number' &&
      Number.isFinite(energyKj) &&
      energyKj >= 0
      ? { ...printed, kcal: energyKj / 4.184 }
      : data.per100g,
    'per100g',
    errors,
    ['kcal', 'protein', 'fat', 'carbs'],
    ['fiber', 'sugar', 'satFat', 'salt', ...LABEL_MICRO_KEYS],
  );
  if (!CONF.includes(data.confidence as Confidence)) errors.push('confidence: high|medium|low');
  let serving: LabelResult['serving'] = null;
  if (isObj(data.serving) && num(data.serving.grams) && (data.serving.grams as number) > 0) {
    serving = {
      label: strOrNull(data.serving.label) ?? 'порция',
      grams: data.serving.grams as number,
    };
  } else if (data.per === 'serving' && isObj(data.serving) && strOrNull(data.serving.label)) {
    // Numbers per tablet without a printed mass: the piece is kept (a tablet needs no mass).
    serving = { label: strOrNull(data.serving.label) as string, grams: 0 };
  }
  const servingWeight =
    data.per === 'serving' && serving && serving.grams > 0 && !COUNTED_IN_PIECES.test(serving.label)
      ? serving.grams
      : 100;
  if (n && (n.protein as number) + (n.fat as number) + (n.carbs as number) > servingWeight * 1.01)
    errors.push(`per100g: сумма БЖУ больше ${servingWeight} г`);
  if (data.warnings !== undefined && !Array.isArray(data.warnings))
    errors.push('warnings: массив строк');
  if (errors.length || !n) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: strOrNull(data.name),
      brand: strOrNull(data.brand),
      barcode: strOrNull(data.barcode),
      per100g: n as LabelResult['per100g'],
      ...(data.per === 'serving' || data.per === '100ml' ? { per: data.per } : {}),
      serving,
      confidence: data.confidence as Confidence,
      warnings: Array.isArray(data.warnings)
        ? data.warnings.filter((w): w is string => typeof w === 'string')
        : [],
    },
  };
}

export type PhotoResult =
  { kind: 'meal'; meal: MealResult } | { kind: 'label'; label: LabelResult };

/** Answer to the combined photo prompt: {kind:"meal",meal} or {kind:"label",label}. */
export function validatePhoto(data: unknown): Valid<PhotoResult> {
  if (!isObj(data)) return { ok: false, errors: ['корень: нужен объект'] };
  if (data.kind === 'label') {
    const v = validateLabel(data.label);
    return v.ok
      ? { ok: true, value: { kind: 'label', label: v.value } }
      : { ok: false, errors: v.errors.map((e) => `label.${e}`) };
  }
  if (data.kind === 'meal') {
    const v = validateMeal(data.meal);
    return v.ok
      ? { ok: true, value: { kind: 'meal', meal: v.value } }
      : { ok: false, errors: v.errors.map((e) => `meal.${e}`) };
  }
  return { ok: false, errors: ['kind: нужно "meal" или "label"'] };
}

export type WeeklyResult = {
  observations: { title: string; text: string; evidence: string }[];
  suggestions: { text: string; type: string }[];
  dataQuality: 'good' | 'limited' | 'poor';
};

export function validateWeekly(data: unknown): Valid<WeeklyResult> {
  const errors: string[] = [];
  if (!isObj(data)) return { ok: false, errors: ['корень: нужен объект'] };
  const obs = Array.isArray(data.observations) ? data.observations : null;
  if (!obs || obs.length === 0) errors.push('observations: нужен непустой массив');
  const sug = Array.isArray(data.suggestions) ? data.suggestions : null;
  if (!sug) errors.push('suggestions: нужен массив');
  if (!['good', 'limited', 'poor'].includes(data.dataQuality as string))
    errors.push('dataQuality: good|limited|poor');
  const observations = (obs ?? []).filter(isObj).map((o) => ({
    title: String(o.title ?? ''),
    text: String(o.text ?? '').slice(0, 300),
    evidence: String(o.evidence ?? ''),
  }));
  if (observations.some((o) => !o.title || !o.text))
    errors.push('observations[]: нужны title и text');
  const suggestions = (sug ?? [])
    .filter(isObj)
    .map((s) => ({ text: String(s.text ?? '').slice(0, 240), type: String(s.type ?? 'other') }));
  if (suggestions.some((s) => !s.text)) errors.push('suggestions[]: нужен text');
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      observations,
      suggestions,
      dataQuality: data.dataQuality as WeeklyResult['dataQuality'],
    },
  };
}
