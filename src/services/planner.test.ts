import { expect, it } from 'vitest';
import { AppDB } from '../db/db';
import { makeRepos, repos } from '../db/repos';
import { importJson } from './backup';
import { buildSnapshot } from './sync';
import { seedOnboarded } from '../test/seed';
import {
  addFamilyMember,
  changePlan,
  dropMeal,
  eatPlanned,
  planMeal,
  readPlan,
  removeFamilyMember,
  saveSuggestedMeals,
  suggestMeals,
} from './planner';

it('counts eaten food once, separates planned and actual amounts and ignores deleted plans', async () => {
  await seedOnboarded();
  const date = '2026-12-10';
  const food = await repos.foods.add({
    name: 'Домашний суп',
    source: 'user',
    verified: true,
    servings: [],
    per100g: { kcal: 80, protein: 5, fat: 3, carbs: 8.25 },
    price: 100,
    priceGrams: 1000,
  });
  await repos.entries.add({
    date,
    time: '08:00',
    source: 'manual',
    items: [
      {
        name: 'Завтрак',
        grams: 100,
        nutrients: { kcal: 200, protein: 8, fat: 5, carbs: 30 },
      },
    ],
  });
  const lunch = await planMeal(repos, date, '13:00', { food }, 400);
  const dinner = await planMeal(repos, date, '19:00', { food }, 200);
  expect(await readPlan(repos, date)).toMatchObject({
    actual: { kcal: 200 },
    planned: { kcal: 480 },
    shopping: [{ grams: 600, cost: 60 }],
  });
  await Promise.all([eatPlanned(repos, lunch, 300), eatPlanned(repos, lunch, 300)]);
  expect(await repos.entries.byDate(date)).toHaveLength(2);
  await changePlan(repos, dinner, 1.5);
  expect(await readPlan(repos, date)).toMatchObject({
    actual: { kcal: 440 },
    toEat: { kcal: 240 },
    shopping: [{ grams: 300, cost: 30 }],
  });
  await dropMeal(repos, dinner);
  expect(await readPlan(repos, date)).toMatchObject({ pending: [], actual: { kcal: 440 } });
});

it('keeps family members added independently on two devices and respects removal of a legacy member', async () => {
  const other = makeRepos(new AppDB('planner-family-second-device'));
  try {
    await seedOnboarded();
    const date = '2026-12-10';
    await repos.settings.set('plannerFamily', [{ id: 'legacy', name: 'Ира', diaryKcal: 1500 }]);
    await importJson(other, await buildSnapshot(repos), 'merge');
    await addFamilyMember(repos, 'Лев', 1800);
    await addFamilyMember(other, 'Нина', 2000);
    await removeFamilyMember(other, 'legacy');

    await importJson(other, await buildSnapshot(repos), 'merge');
    await importJson(repos, await buildSnapshot(other), 'merge');

    for (const device of [repos, other]) {
      expect(
        (await readPlan(device, date)).familyPortions.map((member) => member.name).sort(),
      ).toEqual(['Лев', 'Нина']);
    }
  } finally {
    await other.db.delete();
  }
});

it('suggests available meals around diary totals and saves a suggestion once', async () => {
  await seedOnboarded();
  const date = '2026-12-12';
  const food = await repos.foods.add({
    name: 'Домашний хачапури',
    source: 'user',
    verified: true,
    servings: [],
    per100g: { kcal: 300, protein: 12, fat: 8, carbs: 45 },
  });
  const plan = await readPlan(repos, date);
  expect(suggestMeals(plan, [food], [], ['хачапури'])).toEqual([]);
  const choices = suggestMeals(plan, [food], [], [], '12:00');
  expect(choices).toHaveLength(1);
  expect(choices[0]?.time).toBe('13:00');
  await Promise.all([
    saveSuggestedMeals(repos, date, choices),
    saveSuggestedMeals(repos, date, choices),
  ]);
  const saved = await readPlan(repos, date);
  expect(saved.meals).toHaveLength(1);
  expect(saved.actual.kcal).toBe(0);
  expect(saved.planned.kcal).toBeCloseTo(1100, 0);
});
