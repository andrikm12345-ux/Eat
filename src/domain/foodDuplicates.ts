import { normalizeSearch } from './text';
import type { Food, Nutrients } from './types';

type Identity = Pick<Food, 'name' | 'brand' | 'manufacturer' | 'barcode' | 'portion'>;

export function foodIdentity(food: Identity) {
  const portion = food.portion;
  return [
    normalizeSearch(food.name),
    normalizeSearch(food.brand || food.manufacturer || ''),
    portion?.kind,
    normalizeSearch(portion?.label ?? ''),
    portion?.grams,
    portion?.milliliters,
  ].join('|');
}

export function findFoodDuplicate<T extends Identity>(
  food: Identity,
  candidates: T[],
): T | undefined {
  const key = foodIdentity(food);
  return candidates.find((candidate) =>
    food.barcode && candidate.barcode
      ? food.barcode === candidate.barcode
      : key === foodIdentity(candidate),
  );
}

const clean = (value?: string) => normalizeSearch(value ?? '');

function nutritionKey(nutrients?: Nutrients) {
  if (!nutrients) return '';
  return JSON.stringify(
    Object.entries(nutrients)
      .filter(([, value]) => value !== undefined)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

function ingredients(food: Food) {
  const raw = food.offRaw as
    { product?: { ingredients_text_ru?: string; ingredients_text?: string } } | undefined;
  return clean(raw?.product?.ingredients_text_ru || raw?.product?.ingredients_text);
}

export function sameCatalogProduct(a: Food, b: Food): boolean {
  if (a.source === 'base' || b.source === 'base') return false;
  if (
    foodIdentity(a) !== foodIdentity(b) ||
    clean(a.brand) !== clean(b.brand) ||
    clean(a.manufacturer) !== clean(b.manufacturer) ||
    clean(a.unit) !== clean(b.unit) ||
    (a.barcode ?? '') !== (b.barcode ?? '')
  )
    return false;

  const compositionA = ingredients(a);
  const compositionB = ingredients(b);
  if (compositionA !== compositionB) return false;
  const basis = a.portion?.nutrients ?? a.per100g;
  return (
    basis.kcal !== undefined &&
    basis.protein !== undefined &&
    basis.fat !== undefined &&
    basis.carbs !== undefined &&
    nutritionKey(a.per100g) === nutritionKey(b.per100g) &&
    nutritionKey(a.portion?.nutrients) === nutritionKey(b.portion?.nutrients) &&
    JSON.stringify(a.servings.map((s) => `${clean(s.label)}:${s.grams}`).sort()) ===
      JSON.stringify(b.servings.map((s) => `${clean(s.label)}:${s.grams}`).sort())
  );
}

export function duplicatePairs(foods: Food[]): [Food, Food][] {
  const byIdentity = new Map<string, Food[]>();
  return foods.flatMap((food): [Food, Food][] => {
    if (food.mergedIntoId || food.source === 'base') return [];
    const key = [food.barcode, foodIdentity(food)].join('|');
    const group = byIdentity.get(key) ?? [];
    const same = group.find((other) => sameCatalogProduct(food, other));
    if (same) return [[same, food]];
    group.push(food);
    byIdentity.set(key, group);
    return [];
  });
}
