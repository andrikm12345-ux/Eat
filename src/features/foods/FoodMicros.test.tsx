import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { renderApp } from '../../test/renderApp';

describe('vitamins and minerals of a product', () => {
  it('can be typed in and are saved with the product', async () => {
    const user = userEvent.setup();
    await renderApp('/foods/new');
    await user.type(await screen.findByLabelText(ru.foods.name), 'Витамины шипучие');
    await user.type(screen.getByLabelText(ru.foods.kcal), '250');
    // The vitamins block belongs to supplements: it appears once the serving is a tablet.
    expect(screen.queryByText(ru.foods.microTitle)).toBeNull();
    await user.click(screen.getByRole('button', { name: ru.foods.addServing }));
    await user.type(screen.getByLabelText(ru.foods.servingLabel), 'таблетка');
    await user.type(screen.getByLabelText(ru.foods.servingGrams), '4');
    await user.click(screen.getByText(ru.foods.microTitle));
    await user.click(screen.getByText(ru.foods.microMore(18)));
    await user.type(screen.getByLabelText('Железо'), '105');
    await user.type(screen.getByLabelText('Витамин C'), '2000');
    await user.click(screen.getByRole('button', { name: ru.foods.save }));
    await waitFor(async () => {
      const f = (await repos.foods.list()).find((x) => x.name === 'Витамины шипучие');
      expect(f?.per100g).toMatchObject({ kcal: 250, iron: 105, vitC: 2000 });
    });
  });

  it('an existing product with vitamins shows them opened', async () => {
    const f = await repos.foods.add({
      name: 'С железом',
      per100g: { kcal: 100, protein: 0, fat: 0, carbs: 25, iron: 12 },
      servings: [],
      source: 'user',
      verified: true,
    });
    await renderApp(`/foods/${f.id}/edit`);
    const field = await screen.findByLabelText('Железо');
    expect(field).toBeVisible();
    expect(field).toHaveValue('12');
  });

  it('the switch "count in pieces" is saved as the unit of the product', async () => {
    const user = userEvent.setup();
    await renderApp('/foods/new');
    await user.type(await screen.findByLabelText(ru.foods.name), 'Таблетки с железом');
    await user.type(screen.getByLabelText(ru.foods.kcal), '250');
    await user.click(screen.getByRole('button', { name: ru.foods.addServing }));
    await user.type(screen.getByLabelText(ru.foods.servingLabel), 'таблетка');
    await user.type(screen.getByLabelText(ru.foods.servingGrams), '4');
    await user.click(screen.getByRole('switch', { name: ru.foods.countInUnit('таблетка') }));
    await user.click(screen.getByRole('button', { name: ru.foods.save }));
    await waitFor(async () => {
      const f = (await repos.foods.list()).find((x) => x.name === 'Таблетки с железом');
      expect(f?.unit).toBe('таблетка');
      expect(f?.servings).toEqual([{ label: 'таблетка', grams: 4 }]);
    });
  });

  it('the vitamins the label gave are on top, the other fields are folded away', async () => {
    const f = await repos.foods.add({
      name: 'С железом',
      per100g: { kcal: 100, protein: 0, fat: 0, carbs: 25, iron: 12, vitC: 80 },
      servings: [],
      source: 'user',
      verified: true,
    });
    await renderApp(`/foods/${f.id}/edit`);
    expect(await screen.findByLabelText('Железо')).toBeVisible();
    expect(screen.getByLabelText('Витамин C')).toBeVisible();
    expect(screen.getByText(ru.foods.microMore(16))).toBeVisible();
    expect(screen.getByLabelText('Цинк')).not.toBeVisible();
  });

  it('a supplement shows no warning about calories against macros (its few kcal are rounded)', async () => {
    const f = await repos.foods.add({
      name: 'Шипучие таблетки',
      per100g: { kcal: 100, protein: 0, fat: 0, carbs: 10, iron: 42 },
      servings: [{ label: 'таблетка', grams: 10 }],
      unit: 'таблетка',
      source: 'ai_label',
      verified: true,
    });
    await renderApp(`/foods/${f.id}/edit`);
    await screen.findByLabelText('Железо');
    expect(screen.queryByText(/расхождение больше 20/)).toBeNull();
  });
});
