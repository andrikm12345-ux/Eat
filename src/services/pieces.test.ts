import { beforeEach, describe, expect, it } from 'vitest';
import { validateMeal } from '../ai/validators';
import { ensureBaseFoods } from '../db/baseFoods';
import { parseMealText } from '../domain/mealText';
import { repos } from '../db/repos';
import type { ReviewDraft } from '../state/review';
import { clarifyMessage } from './aiClarify';
import { mealToDraft, PIECE_LABEL } from './aiFood';
import { saveReview } from './review';

const item = (over: Record<string, unknown> = {}) => ({
  name: 'Сметанник мини',
  grams: 120,
  per100g: { kcal: 267, protein: 2, fat: 15, carbs: 31 },
  confidence: 'medium',
  assumed: false,
  searchHint: 'сметанник мини',
  ...over,
});
const at = { date: '2026-03-01', time: '12:00' };
const meta = { entrySource: 'ai_text' as const, aiRunId: 'r1' };

beforeEach(async () => {
  await repos.db.delete();
  await repos.db.open();
});

describe('pieces in the AI answer', () => {
  it('keeps a valid count without requiring piece weight and drops broken values', () => {
    const ok = validateMeal({ items: [item({ pieces: 2, pieceGrams: 60 })] });
    expect(ok.ok && ok.value.items[0]).toMatchObject({ pieces: 2, pieceGrams: 60 });
    expect(validateMeal({ items: [item({ pieces: 2 })] })).toMatchObject({
      ok: true,
      value: { items: [{ pieces: 2 }] },
    });
    for (const bad of [
      { pieceGrams: 60 },
      { pieces: 0, pieceGrams: 60 },
      { pieces: 2, pieceGrams: 5000 },
      { pieces: '2', pieceGrams: 60 },
      { pieces: null, pieceGrams: null },
    ]) {
      const v = validateMeal({ items: [item(bad)] });
      expect(v.ok).toBe(true);
      expect(v.ok && v.value.items[0]).not.toHaveProperty('pieces');
    }
  });
});

describe('mealToDraft with pieces', () => {
  const draftOf = async (over: Record<string, unknown>) => {
    const v = validateMeal({ items: [item(over)] });
    if (!v.ok) throw new Error('invalid');
    return mealToDraft(repos, v.value, at, meta);
  };

  it('does not treat an estimated weight per piece as measured', async () => {
    const d = await draftOf({ grams: 100, pieces: 2, pieceGrams: 60 });
    expect(d.items[0]).toMatchObject({
      grams: 100,
      assumed: true,
      piece: { grams: 50, estimated: true },
    });
  });

  it('divides an explicit candy count and keeps a package in grams', async () => {
    const v = validateMeal({ items: [item({ name: 'Good Mix конфеты', grams: 60 })] });
    if (!v.ok) throw new Error('invalid');
    const counted = await mealToDraft(repos, v.value, at, {
      ...meta,
      textParts: parseMealText('2 конфеты Good Mix'),
    });
    expect(counted.items[0]).toMatchObject({ grams: 60, piece: { grams: 30, estimated: true } });
    const pack = await mealToDraft(repos, v.value, at, {
      ...meta,
      textParts: parseMealText('упаковка конфет Good Mix'),
    });
    expect(pack.items[0]).not.toHaveProperty('piece');
  });

  it('without pieces nothing changes', async () => {
    const d = await draftOf({});
    expect(d.items[0]?.grams).toBe(120);
    expect(d.items[0]).not.toHaveProperty('piece');
  });

  it('uses the USDA egg entry when AI adds the word куриное to a boiled egg', async () => {
    await ensureBaseFoods(repos);
    const d = await draftOf({
      name: 'Яйцо куриное варёное',
      searchHint: 'яйцо',
      grams: 55,
      per100g: { kcal: 156, protein: 12, fat: 11, carbs: 0.8 },
    });
    expect(d.items[0]).toMatchObject({
      grams: 55,
      foodId: 'base-173424',
      source: 'catalog',
      per100g: { kcal: 155, protein: 12.6, fat: 10.6, carbs: 1.12 },
      alt: { source: 'ai' },
    });
  });

  it.each(['Яйцо куриное сырое', 'Яйцо куриное жареное', 'Яйцо перепелиное варёное'])(
    'does not use the boiled chicken egg entry for %s',
    async (name) => {
      await ensureBaseFoods(repos);
      const d = await draftOf({ name, searchHint: 'яйцо варёное' });
      expect(d.items[0]).not.toMatchObject({ foodId: 'base-173424', source: 'catalog' });
    },
  );

  it('prefers the weight of "1 шт" the user saved with the product', async () => {
    await repos.foods.add({
      name: 'Сметанник мини',
      per100g: { kcal: 250, protein: 3, fat: 14, carbs: 30 },
      servings: [{ label: PIECE_LABEL, grams: 45 }],
      source: 'user',
      verified: true,
    });
    const d = await draftOf({ pieces: 2, pieceGrams: 60 });
    expect(d.items[0]).toMatchObject({ source: 'catalog', grams: 90, piece: { grams: 45 } });
  });
});

describe('remembering a corrected piece weight', () => {
  const draft = (grams: number, pieceGrams: number): ReviewDraft => ({
    items: [
      {
        key: 'k1',
        name: 'Сметанник мини',
        grams,
        per100g: { kcal: 267, protein: 2, fat: 15, carbs: 31 },
        source: 'manual',
        piece: { grams: pieceGrams },
      },
    ],
    entrySource: 'ai_text',
    ...at,
  });

  it('a new food gets a one-piece serving and a repeat preserves the confirmed weight', async () => {
    await saveReview(draft(100, 50), { remember: new Set(['k1']) });
    let f = (await repos.foods.list()).find((x) => x.name === 'Сметанник мини');
    expect(f?.servings).toEqual([{ label: PIECE_LABEL, grams: 50 }]);
    await saveReview(draft(110, 55), { remember: new Set(['k1']) });
    f = (await repos.foods.list()).find((x) => x.name === 'Сметанник мини');
    expect(f?.servings).toEqual([{ label: PIECE_LABEL, grams: 50 }]);
  });

  it('keeps servings and nutrients of a confirmed food when a review is saved', async () => {
    const food = await repos.foods.add({
      name: 'Сметанник мини',
      per100g: { kcal: 1, protein: 0, fat: 0, carbs: 0 },
      servings: [{ label: 'порция', grams: 200 }],
      source: 'user',
      verified: true,
    });
    await saveReview(draft(100, 50), { remember: new Set(['k1']) });
    let f = await repos.foods.get(food.id);
    expect(f?.servings).toEqual([{ label: 'порция', grams: 200 }]);
    expect(f?.per100g.kcal).toBe(1);
    const noPiece = draft(100, 50);
    delete noPiece.items[0]!.piece;
    await saveReview(noPiece, { remember: new Set(['k1']) });
    f = await repos.foods.get(food.id);
    expect(f?.servings).toHaveLength(1);
  });
});

describe('clarify message with pieces', () => {
  it('tells the AI how many pieces and what one weighs', () => {
    const m = clarifyMessage(
      [
        {
          key: 'k',
          name: 'Сметанник',
          grams: 120,
          per100g: { kcal: 267, protein: 2, fat: 15, carbs: 31 },
          source: 'ai',
          piece: { grams: 60 },
        },
      ],
      'вес штуки 50 г',
    );
    expect(m).toContain('"pieces":2');
    expect(m).toContain('"pieceGrams":60');
  });
});

describe('tidyName', () => {
  it('turns a Latin "No" before a number into the numero sign', async () => {
    const { tidyName } = await import('./aiFood');
    expect(tidyName('Пицца куриная No2')).toBe('Пицца куриная №2');
    expect(tidyName('Пицца No. 3')).toBe('Пицца №3');
    expect(tidyName('Nora')).toBe('Nora');
    expect(tidyName('  Хлеб  ')).toBe('Хлеб');
  });
});

describe('label serving "100 г"', () => {
  it('is dropped, a real serving stays', async () => {
    const { labelToDraft } = await import('./aiFood');
    const base = {
      name: 'Пицца',
      brand: null,
      barcode: null,
      per100g: { kcal: 297, protein: 10, fat: 12, carbs: 37 },
      confidence: 'high' as const,
      warnings: [],
    };
    expect(
      labelToDraft({ ...base, serving: { label: '100 г', grams: 100 } }).draft.servings,
    ).toEqual([]);
    expect(
      labelToDraft({ ...base, serving: { label: '100г', grams: 100 } }).draft.servings,
    ).toEqual([]);
    expect(
      labelToDraft({ ...base, serving: { label: '1 кусок', grams: 125 } }).draft.servings,
    ).toEqual([{ label: '1 кусок', grams: 125 }]);
    expect(
      labelToDraft({ ...base, serving: { label: '100 г печенья', grams: 40 } }).draft.servings,
    ).toHaveLength(1);
    expect(labelToDraft({ ...base, serving: null }).draft.servings).toEqual([]);
  });
});
