import { formatGrams } from '../domain/format';
import { scaleNutrients } from '../domain/nutrients';
import type { EntryItem, Food, FoodPortion, Nutrients } from '../domain/types';

export function per100FromPortion(nutrients: Nutrients, size: number): Nutrients | undefined {
  if (!Number.isFinite(size) || size <= 0) return undefined;
  return scaleNutrients(nutrients, 10_000 / size);
}

export function portionItem(
  food: Pick<Food, 'id' | 'name' | 'nutritionEvidence'>,
  portion: FoodPortion,
  count: number,
): EntryItem {
  if (!Number.isFinite(count) || count <= 0) throw new RangeError('Invalid quantity');
  return {
    foodId: food.id,
    name: food.name,
    ...(food.nutritionEvidence ? { nutritionEvidence: food.nutritionEvidence } : {}),
    // Zero is the legacy representation of unknown mass, never shown as a physical weight.
    grams: portion.grams === undefined ? 0 : portion.grams * count,
    quantity: {
      count,
      unit: portion.label,
      ...(portion.grams === undefined ? {} : { gramsPerUnit: portion.grams }),
      ...(portion.milliliters === undefined ? {} : { millilitersPerUnit: portion.milliliters }),
    },
    nutrients:
      count === 1 ? { ...portion.nutrients } : scaleNutrients(portion.nutrients, count * 100),
  };
}

export function rescaleQuantity(item: EntryItem, count: number): EntryItem {
  const q = item.quantity;
  if (!q || !(q.count > 0) || !Number.isFinite(count) || !(count > 0)) return item;
  return {
    ...item,
    grams: q.gramsPerUnit !== undefined ? q.gramsPerUnit * count : 0,
    quantity: { ...q, count },
    nutrients: scaleNutrients(item.nutrients, (count * 100) / q.count),
  };
}

export function amountLabel(item: EntryItem): string {
  if (!item.quantity) {
    if (item.unit && item.unit.grams > 0)
      return `${formatGrams(item.grams / item.unit.grams)} ${item.unit.label}`;
    return item.grams > 0 ? `${formatGrams(item.grams)} г` : '';
  }
  const { count, unit, millilitersPerUnit } = item.quantity;
  const amount = `${formatGrams(count)} ${unit}`;
  if (item.grams > 0 && unit !== 'г') return `${amount}, ${formatGrams(item.grams)} г`;
  if (millilitersPerUnit !== undefined && unit !== 'мл')
    return `${amount}, ${formatGrams(count * millilitersPerUnit)} мл`;
  return amount;
}

export const hasGramNutrition = (food: Pick<Food, 'portion'>) =>
  !food.portion || food.portion.grams !== undefined;
