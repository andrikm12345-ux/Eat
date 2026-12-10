import { NUTRIENT_DEFS } from '../src/domain/nutrientDefs.js';
import type { Nutrients } from '../src/domain/types.js';
import type { SharedFood, SharedItem } from '../src/features/friends/sharedItem.js';

const nutrientKeys = new Set([
  'fiber',
  'sugar',
  'satFat',
  'salt',
  'sodium',
  ...NUTRIENT_DEFS.map(({ key }) => key),
]);
const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error('text');
  return value.trim();
}

function amount(value: unknown, max: number, min = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new Error('amount');
  return value;
}

function list<T>(value: unknown, limit: number, parse: (entry: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error('list');
  return value.map(parse);
}

function nutrients(value: unknown): Nutrients {
  const raw = record(value);
  if (!raw) throw new Error('nutrients');
  const result: Nutrients = {
    kcal: amount(raw.kcal, 1e9),
    protein: amount(raw.protein, 1e9),
    fat: amount(raw.fat, 1e9),
    carbs: amount(raw.carbs, 1e9),
  };
  for (const key of nutrientKeys) {
    if (raw[key] !== undefined) result[key] = amount(raw[key], 1e9);
  }
  return result;
}

function food(value: unknown): SharedFood {
  const raw = record(value);
  if (!raw) throw new Error('food');
  const portion = record(raw.portion);
  const kind = portion?.kind;
  if (portion && kind !== 'ml' && kind !== 'piece' && kind !== 'serving')
    throw new Error('portion');
  return {
    ...(portion && (kind === 'ml' || kind === 'piece' || kind === 'serving')
      ? {
          portion: {
            kind,
            label: text(portion.label, 100),
            nutrients: nutrients(portion.nutrients),
            ...(portion.grams !== undefined
              ? { grams: amount(portion.grams, 100000, 0.0001) }
              : {}),
            ...(portion.milliliters !== undefined
              ? { milliliters: amount(portion.milliliters, 100000, 0.0001) }
              : {}),
          },
        }
      : {}),
    name: text(raw.name, 300),
    ...(raw.brand ? { brand: text(raw.brand, 200) } : {}),
    ...(raw.barcode ? { barcode: text(raw.barcode, 32) } : {}),
    ...(raw.unit ? { unit: text(raw.unit, 80) } : {}),
    per100g: nutrients(raw.per100g),
    servings: list(raw.servings, 24, (value) => {
      const row = record(value);
      return { label: text(row?.label, 100), grams: amount(row?.grams, 100000, 0.0001) };
    }),
  };
}

/** Rebuild the snapshot from the fields that can be shared. */
export function parseSharedItem(value: unknown): SharedItem | null {
  const raw = record(value);
  if (!raw) return null;
  try {
    if (raw.kind === 'food') return { kind: 'food', food: food(raw.food) };
    if (raw.kind === 'template') {
      const items = list(raw.items, 100, (value) => {
        const row = record(value);
        const quantity = record(row?.quantity);
        return {
          ...(quantity
            ? {
                quantity: {
                  count: amount(quantity.count, 100000, 0.0001),
                  unit: text(quantity.unit, 100),
                  ...(quantity.gramsPerUnit !== undefined
                    ? { gramsPerUnit: amount(quantity.gramsPerUnit, 100000, 0.0001) }
                    : {}),
                  ...(quantity.millilitersPerUnit !== undefined
                    ? { millilitersPerUnit: amount(quantity.millilitersPerUnit, 100000, 0.0001) }
                    : {}),
                },
              }
            : {}),
          name: text(row?.name, 300),
          grams: amount(row?.grams, 100000),
          snapshot: nutrients(row?.snapshot),
        };
      });
      if (!items.length) return null;
      return { kind: 'template', name: text(raw.name, 8000), items };
    }
    if (raw.kind === 'recipe') {
      const ingredients = list(raw.ingredients, 100, (value) => {
        const row = record(value);
        return { food: food(row?.food), grams: amount(row?.grams, 100000, 0.0001) };
      });
      const servingsCount = amount(raw.servingsCount, 10000, 1);
      if (!ingredients.length) return null;
      return {
        kind: 'recipe',
        name: text(raw.name, 300),
        ingredients,
        steps: list(raw.steps, 100, (step) => text(step, 8000)),
        servingsCount,
        ...(raw.cookedWeightG === undefined
          ? {}
          : { cookedWeightG: amount(raw.cookedWeightG, 1000000, 0.0001) }),
      };
    }
  } catch {
    return null;
  }
  return null;
}
