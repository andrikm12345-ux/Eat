import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { toLocalDate } from '../../domain/dates';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { renderApp } from '../../test/renderApp';

describe('what to eat for a vitamin that is short over the week', () => {
  it('names rich everyday foods under a vitamin with enough data and clearly below the norm', async () => {
    const user = userEvent.setup();
    await repos.foods.add({
      name: 'Киви тест',
      per100g: { kcal: 61, protein: 1, fat: 0, carbs: 15, vitC: 93 },
      servings: [],
      source: 'base',
      verified: true,
    });
    // Every kcal of the week comes from foods whose vitamin C is known, and it is low.
    await repos.entries.add({
      date: toLocalDate(new Date()),
      time: '12:00',
      source: 'manual',
      items: [
        {
          name: 'Каша',
          grams: 300,
          nutrients: { kcal: 1000, protein: 30, fat: 20, carbs: 150, vitC: 10 },
        },
      ],
    });
    await renderApp('/reports');
    await user.click(await screen.findByRole('radio', { name: ru.reports.tabs.micro }));
    expect(await screen.findByText(/Чем добрать: киви тест/)).toBeVisible();
  });
});
