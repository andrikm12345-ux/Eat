import { normalizeSearch } from './text';
import type { Food } from './types';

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

export function duplicatePairs(foods: Food[]): [Food, Food][] {
  const byKey = new Map<string, Food>();
  const byBarcode = new Map<string, Food>();
  return foods.flatMap((food): [Food, Food][] => {
    const key = foodIdentity(food);
    const same = findFoodDuplicate(
      food,
      [byBarcode.get(food.barcode ?? ''), byKey.get(key)].filter((f): f is Food => !!f),
    );
    if (!byKey.has(key)) byKey.set(key, food);
    if (food.barcode && !byBarcode.has(food.barcode)) byBarcode.set(food.barcode, food);
    return same ? [[same, food]] : [];
  });
}
