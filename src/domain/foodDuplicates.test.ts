import { expect, it } from 'vitest';
import { duplicatePairs, findFoodDuplicate, sameCatalogProduct } from './foodDuplicates';
import type { Food } from './types';

const product: Food = {
  id: 'original',
  name: 'Печенье',
  per100g: { kcal: 450, protein: 5, fat: 20, carbs: 62, fiber: undefined },
  servings: [{ label: 'шт.', grams: 15 }],
  source: 'user',
  verified: true,
  createdAt: '2026-12-11T00:00:00Z',
  updatedAt: '2026-12-11T00:00:00Z',
  searchKey: 'печенье',
  useCount: 0,
};

it('suggests a matching catalog card by barcode or normalized name and serving', () => {
  const branded = { ...product, brand: 'Пекарня', barcode: '4600000000001' };
  expect(findFoodDuplicate({ ...branded, name: 'Печенье ванильное' }, [branded])).toBe(branded);
  expect(findFoodDuplicate({ ...branded, barcode: '4600000000002' }, [branded])).toBeUndefined();
  expect(findFoodDuplicate({ ...product, name: '  ПЕЧЕНЬЕ  ' }, [product])).toBe(product);
});

it('requires matching identities, units and known nutritional values to merge', () => {
  const copy = { ...product, id: 'copy' };
  expect(sameCatalogProduct(product, copy)).toBe(true);
  for (const change of [
    { source: 'base' as const },
    { brand: 'Другая марка' },
    { manufacturer: 'Другая фабрика' },
    { unit: 'ml' as const },
    { barcode: '4600000000001' },
    { per100g: { ...product.per100g, kcal: undefined } },
    { per100g: { ...product.per100g, protein: undefined } },
    { per100g: { ...product.per100g, fat: undefined } },
    { per100g: { ...product.per100g, carbs: undefined } },
  ]) {
    expect(sameCatalogProduct(product, { ...copy, ...change } as Food)).toBe(false);
  }
  expect(sameCatalogProduct({ ...copy, source: 'base' }, product)).toBe(false);
});

it('pairs only active products and distinguishes portion nutrients and known ingredients', () => {
  const portion = { kind: 'piece' as const, label: 'шт.', grams: 15, nutrients: product.per100g };
  const original = {
    ...product,
    portion,
    offRaw: { product: { ingredients_text_ru: 'Мука, масло' } },
  };
  const copy = {
    ...original,
    id: 'copy',
    offRaw: { product: { ingredients_text: 'мука, масло' } },
  };
  expect(
    duplicatePairs([
      original,
      copy,
      { ...copy, id: 'archived', mergedIntoId: product.id },
      { ...copy, id: 'reference', source: 'base' },
      { ...copy, id: 'unknown', offRaw: undefined },
      {
        ...copy,
        id: 'changed',
        portion: { ...portion, nutrients: { ...portion.nutrients, fat: 5 } },
      },
    ]),
  ).toEqual([[original, copy]]);
});
