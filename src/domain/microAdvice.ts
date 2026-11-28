import { NUTRIENT_DEFS, type NutrientDef } from './nutrientDefs';
import type { Food, Nutrients, Sex } from './types';

/** Vitamins and minerals the advice is about (not fibre, sugar, salt, potassium or omega-3). */
const ADVICE_KEYS = new Set([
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
]);
export const ADVICE_DEFS: NutrientDef[] = NUTRIENT_DEFS.filter((d) => ADVICE_KEYS.has(d.key));

export type ClosedMicro = {
  def: NutrientDef;
  total: number;
  /** total / daily norm */
  ratio: number;
  /** Above the tolerable upper level (where one is defined). */
  overUl: boolean;
};

/** Vitamins and minerals whose daily norm is already reached by `total`, the most exceeded first. */
export function closedMicros(total: Nutrients, sex: Sex, age: number): ClosedMicro[] {
  const out: ClosedMicro[] = [];
  for (const def of ADVICE_DEFS) {
    const v = total[def.key];
    if (typeof v !== 'number' || v <= 0) continue;
    const ratio = v / def.rda(sex, age);
    if (ratio < 1) continue;
    out.push({ def, total: v, ratio, overUl: def.ul !== undefined && v > def.ul });
  }
  return out.sort((a, b) => Number(b.overUl) - Number(a.overUl) || b.ratio - a.ratio);
}

/** Herbs, spices, dried and fatty foods: rich per 100 g, but nobody eats 100 g of them. */
const NOT_A_PORTION =
  /петрушк|укроп|чили|чеснок|базилик|специ|порошок|сушен|сушён|масло|печень трески|дрожж|желатин/i;

export type RichFood = { name: string; value: number; unit: string };

/**
 * Everyday foods richest in a vitamin or mineral (per 100 g), from the built-in catalog. One per
 * kind ("Перец …" once), supplements and the person's own products are left out.
 */
export function richFoods(foods: readonly Food[], key: string, limit = 5): RichFood[] {
  const def = NUTRIENT_DEFS.find((d) => d.key === key);
  if (!def) return [];
  const best = new Map<string, RichFood>();
  for (const f of foods) {
    const v = f.per100g[key];
    if (f.source !== 'base' || f.unit || typeof v !== 'number' || v <= 0) continue;
    if (NOT_A_PORTION.test(f.name) || f.per100g.kcal > 450) continue;
    const kind = f.name.trim().split(/\s+/)[0]?.toLowerCase() ?? f.name;
    const cur = best.get(kind);
    if (!cur || v > cur.value) best.set(kind, { name: f.name, value: v, unit: def.unit });
  }
  return [...best.values()].sort((a, b) => b.value - a.value).slice(0, limit);
}
