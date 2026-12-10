import { expect, it } from 'vitest';
import { repos } from '../db/repos';
import { amountLabel, per100FromPortion, portionItem, rescaleQuantity } from './portions';
import { copyEntry, logFood, saveAsTemplate } from './entries';
import { templateToDraft } from './recipes';
import { reviewNutrients } from './review';
import { exportJson, importJson, parseBackup } from './backup';

const soup = { kcal: 320, protein: 20, fat: 12, carbs: 33 };
const candy = { kcal: 75, protein: 1, fat: 3.7, carbs: 9.5 };
const at = { date: '2026-12-10', time: '14:30' };

it('uses the exact totals entered for an eaten portion and normalizes only for weight-based reuse', () => {
  expect(per100FromPortion(soup, 0)).toBeUndefined();
  const per100g = per100FromPortion(soup, 400);
  expect(per100g).toEqual({ kcal: 80, protein: 5, fat: 3, carbs: 8.25 });
  const item = portionItem(
    { id: 'x', name: 'Домашний суп' },
    {
      kind: 'serving',
      label: 'порция',
      grams: 400,
      nutrients: soup,
    },
    1,
  );
  expect(item.nutrients).toEqual(soup);
  expect(rescaleQuantity(item, 0.75)).toMatchObject({
    grams: 300,
    nutrients: { kcal: 240, fat: 9 },
  });
});

it('keeps snapshots when a product is edited, repeated, templated, deleted and restored from backup', async () => {
  const food = await repos.foods.add({
    name: 'Тестовая конфета',
    source: 'user',
    verified: true,
    servings: [],
    per100g: per100FromPortion(candy, 15)!,
    portion: { label: 'шт.', kind: 'piece', grams: 15, nutrients: candy },
  });
  const entry = await logFood(repos, food, 45, at, 'manual', 3);
  const snapshot = entry.items[0]!;
  expect(amountLabel(snapshot)).toBe('3 шт., 45 г');
  expect(snapshot.nutrients.kcal).toBe(225);
  await repos.foods.edit(food.id, { per100g: soup });
  await repos.foods.softDelete(food.id);
  const copy = await copyEntry(repos, entry, { ...at, time: '16:00' });
  expect(copy.items[0]).toEqual(snapshot);
  const template = await saveAsTemplate(repos, entry, 'Конфеты');
  const draft = templateToDraft(template, at.date, at.time);
  expect(reviewNutrients(draft.items[0]!)).toEqual(snapshot.nutrients);
  const file = parseBackup(JSON.stringify(await exportJson(repos, { includePhotos: false })));
  await importJson(repos, file, 'replace');
  expect((await repos.entries.get(entry.id))?.items[0]).toEqual(snapshot);
});

it('counts unknown-weight pieces and known volumes without turning either into grams', () => {
  const food = { name: 'Условный продукт', id: 'x' };
  const pieces = portionItem(food, { kind: 'piece', label: 'шт.', nutrients: candy }, 3);
  expect(pieces).toMatchObject({ grams: 0, nutrients: { kcal: 225 } });
  expect(amountLabel(pieces)).toBe('3 шт.');
  const drink = portionItem(
    food,
    { kind: 'serving', label: 'стакан', milliliters: 200, nutrients: candy },
    2,
  );
  expect(drink.grams).toBe(0);
  expect(amountLabel(drink)).toBe('2 стакан, 400 мл');
  expect(rescaleQuantity(drink, 0.5).nutrients.kcal).toBe(37.5);
});
