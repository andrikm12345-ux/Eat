import { expect, it } from 'vitest';
import { exportJson } from '../services/backup';
import { buildSnapshot } from '../services/sync';
import { repos } from './repos';

const entry = {
  name: 'Печенье с ванилью',
  brand: 'Пекарня',
  manufacturer: 'Пекарня',
  barcode: '4600000000001',
  per100g: { kcal: 450, protein: 5, fat: 20, carbs: 62 },
  servings: [{ label: 'шт.', grams: 15 }],
  source: 'user',
  verified: true,
} as const;

async function makeFood(overrides = {}) {
  return repos.foods.add({ ...entry, servings: [...entry.servings], ...overrides });
}

it('archives the duplicate, leaves linked recipes and diary snapshots intact, and restores it', async () => {
  const original = await makeFood();
  const duplicate = await makeFood({ favorite: true });
  const recipe = await repos.recipes.create({
    name: 'Десерт',
    steps: [],
    ingredients: [{ foodId: duplicate.id, grams: 30 }],
    servingsCount: 1,
    per100g: entry.per100g,
  });
  const record = await repos.entries.add({
    date: '2026-12-11',
    time: '12:00',
    source: 'catalog',
    items: [{ name: entry.name, foodId: duplicate.id, grams: 100, nutrients: entry.per100g }],
  });
  expect(await repos.foods.mergeDuplicate(original.id, duplicate.id)).toBe(true);
  expect(await repos.foods.list()).toMatchObject([{ id: original.id, favorite: true }]);
  expect(await repos.foods.byBarcode(entry.barcode)).toMatchObject({ id: original.id });
  expect(await repos.foods.get(duplicate.id)).toMatchObject({ mergedIntoId: original.id });
  expect(await repos.recipes.get(recipe.id)).toEqual(recipe);
  expect(await repos.entries.get(record.id)).toEqual(record);
  const snapshot = await buildSnapshot(repos);
  expect(snapshot.tables.foods).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: duplicate.id, mergedIntoId: original.id }),
    ]),
  );
  await repos.foods.restoreDuplicate(duplicate.id);
  expect(await repos.foods.list()).toHaveLength(2);
});

it('rejects different flavor, nutrition, composition and serving for duplicate merging', async () => {
  const original = await makeFood({ offRaw: { product: { ingredients_text: 'мука, ваниль' } } });
  for (const changes of [
    { name: 'Печенье с корицей' },
    { per100g: { ...entry.per100g, kcal: 430 } },
    { offRaw: { product: { ingredients_text: 'мука, корица' } } },
    { servings: [{ label: 'шт.', grams: 30 }] },
  ]) {
    const different = await makeFood({ offRaw: original.offRaw, ...changes });
    expect(await repos.foods.mergeDuplicate(original.id, different.id)).toBe(false);
    expect((await repos.foods.get(different.id))?.mergedIntoId).toBeUndefined();
  }
});

it('keeps historical planner settings in backup and sync after retiring the planner screen', async () => {
  const stored = { id: 'plan-a', date: '2026-12-04', time: '13:00' };
  await repos.settings.set('foodPlan:plan-a', stored);
  const [backup, snapshot] = await Promise.all([
    exportJson(repos, { includePhotos: false }),
    buildSnapshot(repos),
  ]);
  for (const result of [backup, snapshot]) {
    expect(result.tables.settings).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: 'foodPlan:plan-a', value: stored })]),
    );
  }
});
