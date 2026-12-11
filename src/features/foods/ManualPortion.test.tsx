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
  await user.click(await screen.findByRole('radio', { name: 'Своя порция' }));
  await user.type(screen.getByLabelText(ru.foods.name), 'Пельмени с курочкой');
  await user.type(screen.getByLabelText('Название одной порции'), 'Тарелка');
  const weight = screen.getByLabelText('Вес порции');
  await user.clear(weight);
  await user.type(weight, '250');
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

it('sets up a gram-based product for pieces and adds two pieces from the catalog', async () => {
  const user = userEvent.setup();
  const name = 'Шоколад для теста';
  const food = await repos.foods.add({
    name,
    per100g: { kcal: 527, protein: 6.1, fat: 28, carbs: 62 },
    servings: [],
    source: 'user',
    verified: true,
  });
  await renderApp('/foods?date=2026-03-01&time=21:00');
  await user.click(await screen.findByRole('button', { name: `Действия: ${name}` }));
  await user.click(await screen.findByRole('link', { name: 'Настроить учёт поштучно' }));
  expect(await screen.findByRole('radio', { name: 'Штуки' })).toBeChecked();
  expect(screen.getByRole('button', { name: ru.foods.save })).toBeDisabled();
  expect(screen.getByLabelText(ru.foods.kcal)).toHaveValue('527');
  await user.type(screen.getByLabelText('Вес одной штуки'), '20');
  await user.click(screen.getByRole('button', { name: ru.foods.save }));
  const plus = await screen.findByRole('button', { name: `Увеличить: ${name}` });
  expect(screen.getByText(/1 шт\. · 20 г · 105 ккал/)).toBeVisible();
  await user.click(plus);
  await user.click(plus);
  expect(screen.getByLabelText(`Количество: ${name}`)).toHaveValue('2');
  expect(screen.getByText(/Выбрано 1 · 211 ккал/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Добавить в дневник' }));
  await waitFor(async () => {
    const [entry] = await repos.entries.byDate('2026-03-01');
    expect(entry?.items[0]).toMatchObject({
      foodId: food.id,
      grams: 40,
      quantity: { count: 2, unit: 'шт.', gramsPerUnit: 20 },
    });
    expect(entry?.items[0]?.nutrients.kcal).toBeCloseTo(210.8, 10);
  });
});

it('uses a previously saved one-piece serving and keeps a gram-only selection explicit', async () => {
  const user = userEvent.setup();
  const food = await repos.foods.add({
    name: 'Конфета из проверки',
    per100g: { kcal: 500, protein: 2, fat: 20, carbs: 60 },
    servings: [{ label: '1 шт', grams: 20 }],
    source: 'user',
    verified: true,
  });
  await renderApp('/foods');
  expect(await screen.findByText(/1 шт\. · 20 г · 100 ккал/)).toBeVisible();
  await user.click(screen.getByRole('link', { name: food.name }));
  await user.click(await screen.findByRole('radio', { name: 'Граммы' }));
  await user.click(screen.getByRole('button', { name: ru.foods.save }));
  expect(await screen.findByText(/100 г · 500 ккал/)).toBeVisible();
  expect(await repos.foods.get(food.id)).toMatchObject({
    preferGrams: true,
    servings: [{ label: '1 шт', grams: 20 }],
  });
});

it('stores a piece without inventing a weight when nutrition is entered per piece', async () => {
  const user = userEvent.setup();
  await renderApp('/foods/new?manual=1&date=2026-03-01&time=13:10');
  await user.type(await screen.findByLabelText(ru.foods.name), 'Конфета без веса');
  await user.click(screen.getByRole('radio', { name: 'Штуки' }));
  await user.click(screen.getByRole('radio', { name: 'На 1 штуку' }));
  for (const [label, value] of [
    [ru.foods.kcal, '75'],
    [ru.foods.protein, '1'],
    [ru.foods.fat, '3'],
    [ru.foods.carbs, '11'],
  ] as const) {
    await user.type(screen.getByLabelText(label), value);
  }
  const quantity = screen.getByLabelText('Сколько штук съели');
  await user.clear(quantity);
  await user.type(quantity, '2');
  await user.click(screen.getByRole('button', { name: ru.foods.saveAndLog }));
  await waitFor(async () => {
    const [entry] = await repos.entries.byDate('2026-03-01');
    expect(entry?.items[0]).toMatchObject({
      grams: 0,
      quantity: { count: 2, unit: 'шт.' },
      nutrients: { kcal: 150, protein: 2, fat: 6, carbs: 22 },
    });
    expect(entry?.items[0]?.quantity).not.toHaveProperty('gramsPerUnit');
    const food = await repos.foods.get(entry!.items[0]!.foodId!);
    expect(food?.portion).toMatchObject({ kind: 'piece', label: 'шт.', nutrients: { kcal: 75 } });
    expect(food?.portion).not.toHaveProperty('grams');
  });
});
