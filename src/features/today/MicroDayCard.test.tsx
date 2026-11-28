import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { toLocalDate } from '../../domain/dates';
import { repos } from '../../db/repos';
import { renderApp } from '../../test/renderApp';

const today = () => toLocalDate(new Date());
const pill = { label: 'таблетка', grams: 4 };

async function seed(withSupplement: boolean) {
  await repos.foods.add({
    name: 'Перец тест',
    per100g: { kcal: 27, protein: 1, fat: 0, carbs: 6, vitC: 180 },
    servings: [],
    source: 'base',
    verified: true,
  });
  await repos.entries.add({
    date: today(),
    time: '09:00',
    source: 'catalog',
    items: [
      {
        name: withSupplement ? 'Витамин C' : 'Апельсин',
        grams: 4,
        ...(withSupplement ? { unit: pill } : {}),
        nutrients: { kcal: 10, protein: 0, fat: 0, carbs: 1, vitC: 125 },
      },
    ],
  });
}

describe('vitamins on a day with a supplement', () => {
  it('says the norm is reached and which rich foods to leave out today', async () => {
    await seed(true);
    await renderApp('/');
    expect(await screen.findByText(/Витамин C: \d+\s*% суточной нормы уже есть/)).toBeVisible();
    expect(screen.getByText(/Сегодня лучше не добавлять богатое им: перец тест/)).toBeVisible();
  });

  it('is not shown on a day without a supplement', async () => {
    await seed(false);
    await renderApp('/');
    await screen.findAllByText(/Апельсин/);
    expect(screen.queryByText(/суточной нормы уже есть/)).toBeNull();
  });
});
