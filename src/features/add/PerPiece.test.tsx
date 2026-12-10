import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { renderApp } from '../../test/renderApp';
import { labelToDraft } from '../../services/aiFood';
import { validateLabel } from '../../ai/validators';

const iron = {
  name: 'Железо+',
  per100g: { kcal: 250, protein: 0, fat: 0, carbs: 27.5, iron: 105, vitC: 2000, vitB12: 62.5 },
  servings: [{ label: 'таблетка', grams: 4 }],
  unit: 'таблетка',
  source: 'user' as const,
  verified: true,
};

describe('a product counted in pieces (tablets)', () => {
  it('the label reader marks tablets and capsules, but not ordinary foods', () => {
    const read = (label: string) => {
      const r = validateLabel({
        name: 'x',
        per100g: { kcal: 100, protein: 1, fat: 1, carbs: 1 },
        serving: { label, grams: 4 },
        confidence: 'high',
      });
      if (!r.ok) throw new Error('invalid');
      return labelToDraft(r.value).draft;
    };
    expect(read('таблетка').unit).toBe('таблетка');
    expect(read('капсула').unit).toBe('капсула');
    expect(read('порция').unit).toBeUndefined();
    expect(read('батончик 1 шт').unit).toBeUndefined();
  });

  it('is logged by the number of pieces, with the vitamins shown for that amount', async () => {
    const user = userEvent.setup();
    const f = await repos.foods.add(iron);
    await renderApp(`/add/food/${f.id}`);
    // Only pieces: no grams to choose
    expect(await screen.findByLabelText(ru.portion.pieces)).toBeVisible();
    expect(screen.queryByText(ru.portion.gramsUnit)).toBeNull();
    const field = screen.getByLabelText(ru.portion.pieces);
    await user.clear(field);
    await user.type(field, '2');
    // 2 tablets = 8 g inside: iron 105 × 0.08 = 8,4 mg, vitamin C 160 mg
    expect(screen.getByText(/Железо 8,4\s*мг/)).toBeVisible();
    expect(screen.getByText(/Витамин C 160\s*мг/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: ru.portion.add }));
    await waitFor(async () => {
      const [e] = await repos.entries.inRange('2000-01-01', '2100-01-01');
      expect(e?.items[0]).toMatchObject({
        name: 'Железо+',
        grams: 8,
        unit: { label: 'таблетка', grams: 4 },
      });
      expect(e?.items[0]?.nutrients.iron).toBeCloseTo(8.4);
    });
  });

  it('the stepper adds and removes one piece', async () => {
    const user = userEvent.setup();
    const f = await repos.foods.add(iron);
    await renderApp(`/add/food/${f.id}`);
    const field = await screen.findByLabelText(ru.portion.pieces);
    expect(field).toHaveValue('1');
    await user.click(screen.getByRole('button', { name: ru.portion.piecesPlus }));
    expect(field).toHaveValue('2');
    await user.click(screen.getByRole('button', { name: ru.portion.piecesMinus }));
    expect(field).toHaveValue('1');
  });

  it('an entry of it is edited in pieces too', async () => {
    const user = userEvent.setup();
    const f = await repos.foods.add(iron);
    await renderApp(`/add/food/${f.id}`);
    await user.click(await screen.findByRole('button', { name: ru.portion.add }));
    const [e] = await waitFor(async () => {
      const list = await repos.entries.inRange('2000-01-01', '2100-01-01');
      expect(list).toHaveLength(1);
      return list;
    });
    await renderApp(`/entry/${e?.id}`);
    const field = await screen.findByLabelText(ru.portion.pieces);
    expect(field).toHaveValue('1');
  });

  it('an ordinary product still has grams', async () => {
    const f = await repos.foods.add({
      name: 'Творог',
      per100g: { kcal: 100, protein: 10, fat: 5, carbs: 3 },
      servings: [],
      source: 'user',
      verified: true,
    });
    await renderApp(`/add/food/${f.id}`);
    expect(await screen.findByLabelText(ru.portion.grams)).toBeVisible();
    expect(screen.queryByLabelText(ru.portion.pieces)).toBeNull();
  });

  it('a country of origin read as the brand is dropped, a real brand stays', () => {
    const read = (brand: string) => {
      const r = validateLabel({
        name: 'Железо+',
        brand,
        per100g: { kcal: 250, protein: 0, fat: 0, carbs: 27.5 },
        serving: { label: 'таблетка', grams: 4 },
        confidence: 'high',
      });
      if (!r.ok) throw new Error('invalid');
      return labelToDraft(r.value).draft.brand;
    };
    expect(read('Сделано в Венгрии')).toBeUndefined();
    expect(read('Произведено в Германии')).toBeUndefined();
    expect(read('Made in Hungary')).toBeUndefined();
    expect(read('Solgar')).toBe('Solgar');
    expect(read('Валлетта')).toBe('Валлетта');
  });

  it('the calories of a tablet are not "corrected" or warned about, food retains its printed calories and displays a warning', () => {
    const mk = (label: string) => {
      const r = validateLabel({
        name: 'x',
        per100g: { kcal: 250, protein: 0, fat: 0, carbs: 32.5 },
        serving: { label, grams: 4 },
        confidence: 'high',
      });
      if (!r.ok) throw new Error('invalid');
      return labelToDraft(r.value);
    };
    const pill = mk('таблетка');
    expect(pill.draft.per100g.kcal).toBe(250);
    expect(pill.warnings.some((w) => w.includes('Оценка по БЖУ'))).toBe(false);
    const food = mk('порция');
    expect(food.draft.per100g.kcal).toBe(250);
    expect(food.warnings.some((w) => w.includes('Оценка по БЖУ'))).toBe(true);
  });

  it('the vitamins of an ordinary food are folded away until asked for', async () => {
    const user = userEvent.setup();
    const f = await repos.foods.add({
      name: 'Картофель тест',
      per100g: { kcal: 77, protein: 2, fat: 0.1, carbs: 17, iron: 0.8, vitC: 20, calcium: 12 },
      servings: [],
      source: 'user',
      verified: true,
    });
    await renderApp(`/add/food/${f.id}`);
    const toggle = await screen.findByText(ru.portion.microToggle(3));
    expect(screen.getByText(/Железо/)).not.toBeVisible();
    await user.click(toggle);
    expect(screen.getByText(/Железо/)).toBeVisible();
    expect(screen.getByText(/Витамин C/)).toBeVisible();
  });
});
