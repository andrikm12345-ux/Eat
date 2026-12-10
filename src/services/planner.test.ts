import { expect, it } from 'vitest';
import { repos } from '../db/repos';
import { seedOnboarded } from '../test/seed';
import { changePlan, dropMeal, eatPlanned, planMeal, readPlan } from './planner';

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
