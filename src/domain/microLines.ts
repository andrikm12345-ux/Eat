import { formatGrams } from './format';
import { NUTRIENT_DEFS } from './nutrientDefs';
import type { Nutrients } from './types';

/** Already shown with the main numbers of a food. */
const BASIC = new Set(['fiber', 'sugar', 'satFat', 'salt']);

/** "Железо 4,2 мг", "Витамин C 80 мг": the vitamins and minerals present in `n`, for a portion. */
export function microLines(n: Nutrients): string[] {
  return NUTRIENT_DEFS.filter((d) => !BASIC.has(d.key))
    .map((d) => ({ d, v: n[d.key] }))
    .filter(
      (x): x is { d: (typeof NUTRIENT_DEFS)[number]; v: number } =>
        typeof x.v === 'number' && x.v > 0,
    )
    .map(({ d, v }) => `${d.name} ${formatGrams(Math.round(v * 100) / 100)}\u00A0${d.unit}`);
}
