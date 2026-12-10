import { describe, expect, it } from 'vitest';
import { closedMicros, richFoods } from './microAdvice';
import type { Food } from './types';

const food = (name: string, per100g: Record<string, number>, extra: Partial<Food> = {}): Food =>
  ({
    id: name,
    name,
    per100g: { kcal: 30, protein: 1, fat: 0, carbs: 5, ...per100g },
    servings: [],
    source: 'base',
    verified: true,
    useCount: 0,
    searchKey: name,
    createdAt: '',
    updatedAt: '',
    ...extra,
  }) as Food;

const kcal = { kcal: 10, protein: 0, fat: 0, carbs: 1 };

describe('norms already reached', () => {
  it('lists the vitamins at or above the daily norm, the most exceeded first', () => {
    // A man: vitamin C norm 90 mg, iron 8 mg.
    const rows = closedMicros({ ...kcal, vitC: 180, iron: 8, vitB12: 1 }, 'male', 30);
    expect(rows.map((r) => r.def.key)).toEqual(['vitC', 'iron']);
    expect(rows[0]?.ratio).toBeCloseTo(2);
  });
  it('a norm not yet reached, and things that are not vitamins, are not listed', () => {
    expect(closedMicros({ ...kcal, vitC: 60, sugar: 500, fiber: 90 }, 'male', 30)).toEqual([]);
  });
  it('above the tolerable upper level comes first and is marked', () => {
    // Vitamin C upper level 2000 mg.
    const rows = closedMicros({ ...kcal, vitC: 2500, iron: 20 }, 'male', 30);
    expect(rows[0]).toMatchObject({ overUl: true });
    expect(rows[0]?.def.key).toBe('vitC');
  });
});

describe('everyday foods rich in a vitamin', () => {
  const foods = [
    food('Перец болгарский красный', { vitC: 128 }),
    food('Перец болгарский жёлтый', { vitC: 184 }),
    food('Киви', { vitC: 93 }),
    food('Петрушка', { vitC: 133 }),
    food('Шиповник сушёный', { vitC: 400 }),
    food('Витамины шипучие', { vitC: 2000 }, { source: 'user' }),
    food('Таблетки C', { vitC: 2000 }, { unit: 'таблетка' }),
    food('Масло облепиховое', { vitC: 300, kcal: 900 }),
    food('Яблоко', { vitC: 4.6 }),
    food('Хлеб', { calcium: 40 }),
  ];
  it('best first, one per kind, without herbs, dried foods, fats, supplements and own products', () => {
    const r = richFoods(foods, 'vitC', 5);
    expect(r.map((x) => x.name)).toEqual(['Перец болгарский жёлтый', 'Киви', 'Яблоко']);
    expect(r[0]).toMatchObject({ value: 184, unit: 'мг' });
  });
  it('respects the limit and an unknown nutrient gives nothing', () => {
    expect(richFoods(foods, 'vitC', 2)).toHaveLength(2);
    expect(richFoods(foods, 'nothing')).toEqual([]);
  });

  it('keeps the richer entry when a poorer food of the same kind appears later', () => {
    const peppers = [
      food('Перец болгарский жёлтый', { vitC: 184 }),
      food('Перец болгарский красный', { vitC: 128 }),
    ];
    expect(richFoods(peppers, 'vitC')).toEqual([
      { name: 'Перец болгарский жёлтый', value: 184, unit: 'мг' },
    ]);
  });
});
