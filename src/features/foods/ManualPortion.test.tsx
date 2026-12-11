import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { renderApp } from '../../test/renderApp';

it('converts the basis and saves the exact calories and macros of the eaten dish', async () => {
  const user = userEvent.setup();
  await renderApp('/foods/new?manual=1&date=2026-03-01&time=13:00');
  await user.click(await screen.findByRole('radio', { name: 'На мою порцию' }));
  await user.type(screen.getByLabelText(ru.foods.name), 'Домашний суп');
  const weight = screen.getByLabelText('Вес порции');
  await user.clear(weight);
  await user.type(weight, '400');
  for (const [label, value] of [
    [ru.foods.kcal, '320'],
    [ru.foods.protein, '20'],
    [ru.foods.fat, '12'],
    [ru.foods.carbs, '33'],
  ] as const) {
    await user.type(screen.getByLabelText(label), value);
  }

  await user.click(screen.getByRole('radio', { name: 'На 100 г' }));
  expect(screen.getByLabelText(ru.foods.kcal)).toHaveValue('80');
  await user.click(screen.getByRole('radio', { name: 'На мою порцию' }));
  expect(screen.getByLabelText(ru.foods.kcal)).toHaveValue('320');
  await user.click(screen.getByRole('button', { name: ru.foods.saveAndLog }));
  await waitFor(async () => {
    const [entry] = await repos.entries.byDate('2026-03-01');
    expect(entry?.items[0]).toMatchObject({
      name: 'Домашний суп',
      grams: 400,
      nutrients: { kcal: 320, protein: 20, fat: 12, carbs: 33 },
    });
  });
});

it('scales the values from the label to a named 250 g serving and keeps the catalog basis', async () => {
  const user = userEvent.setup();
  await renderApp('/foods/new?manual=1&date=2026-03-01&time=13:05');
  await user.click(await screen.findByRole('radio', { name: 'На мою порцию' }));
  await user.click(screen.getByRole('radio', { name: 'Своя порция' }));
  await user.type(screen.getByLabelText(ru.foods.name), 'Пельмени с курочкой');
  await user.type(screen.getByLabelText('Название одной порции'), 'Тарелка');
  const weight = screen.getByLabelText('Вес одной единицы, если известен');
  await user.clear(weight);
  await user.type(weight, '250');
  await user.click(screen.getByRole('switch', { name: 'Цифры с этикетки на 100 г' }));
  for (const [label, value] of [
    [ru.foods.kcal, '218'],
    [ru.foods.protein, '9'],
    [ru.foods.fat, '11'],
    [ru.foods.carbs, '20,7'],
  ] as const) {
    await user.type(screen.getByLabelText(label), value);
  }
  expect(screen.getByText(/250 г · 545 ккал/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: ru.foods.saveAndLog }));
  await waitFor(async () => {
    const [entry] = await repos.entries.byDate('2026-03-01');
    expect(entry?.items[0]).toMatchObject({
      grams: 250,
      quantity: { count: 1, unit: 'Тарелка', gramsPerUnit: 250 },
      nutrients: { kcal: 545, protein: 22.5, fat: 27.5, carbs: 51.75 },
    });
    expect(await repos.foods.get(entry!.items[0]!.foodId!)).toMatchObject({
      per100g: { kcal: 218, protein: 9, fat: 11, carbs: 20.7 },
    });
  });
});
