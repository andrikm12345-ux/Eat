import { describe, expect, it } from 'vitest';
import { PROMPT_LABEL, PROMPT_PHOTO } from './prompts';
import { LABEL_MICRO_KEYS, validateLabel } from './validators';
import { labelToDraft, mergeLabelReads } from '../services/aiFood';

// The effervescent iron tablets from the photo, per 100 g with an estimated 4 g tablet.
const tablet = {
  name: 'Железо+',
  brand: null,
  barcode: null,
  per100g: {
    kcal: 250,
    protein: 0,
    fat: 0,
    carbs: 27.5,
    iron: 105,
    vitC: 2000,
    vitB6: 35,
    vitB9: 5000,
    vitB12: 62.5,
  },
  serving: { label: 'таблетка', grams: 4 },
  confidence: 'medium',
  warnings: ['Масса таблетки оценена в 4 г: на упаковке не указана'],
};

describe('vitamins and minerals from a label', () => {
  it('are accepted by the validator and kept', () => {
    const r = validateLabel(tablet);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.per100g).toMatchObject({ iron: 105, vitC: 2000, vitB12: 62.5 });
  });

  it('a negative or non-number amount is rejected', () => {
    expect(validateLabel({ ...tablet, per100g: { ...tablet.per100g, iron: -1 } }).ok).toBe(false);
    expect(validateLabel({ ...tablet, per100g: { ...tablet.per100g, vitC: 'много' } }).ok).toBe(
      false,
    );
  });

  it('null means "not on the label" and is simply left out', () => {
    const r = validateLabel({ ...tablet, per100g: { ...tablet.per100g, zinc: null } });
    expect(r.ok && 'zinc' in r.value.per100g).toBe(false);
  });

  it('reach the product draft', () => {
    const r = validateLabel(tablet);
    if (!r.ok) throw new Error('invalid');
    const { draft } = labelToDraft(r.value);
    expect(draft.per100g).toMatchObject({ iron: 105, vitC: 2000, vitB6: 35, vitB9: 5000 });
    expect(draft.servings).toEqual([{ label: 'таблетка', grams: 4 }]);
  });

  it('several reads vote on each vitamin too', () => {
    const mk = (iron: number) => {
      const r = validateLabel({ ...tablet, per100g: { ...tablet.per100g, iron } });
      if (!r.ok) throw new Error('invalid');
      return r.value;
    };
    expect(mergeLabelReads([mk(105), mk(10.5), mk(105)]).per100g.iron).toBe(105);
  });

  it('the prompts ask for every one of them, with units, and say not to convert per 100 g', () => {
    for (const p of [PROMPT_LABEL, PROMPT_PHOTO]) {
      for (const k of LABEL_MICRO_KEYS) expect(p).toContain(`"${k}":null`);
      expect(p).toContain('мкг');
      expect(p).toMatch(/"per":\s*"100g\|100ml\|serving"/);
      expect(p).toContain('сам на 100 г НЕ пересчитывай');
    }
  });

  it('printed per-tablet values are converted by the app, with a fixed internal mass', () => {
    // Exactly as printed on the pack, per 1 tablet; whatever mass the model guessed (here 1 g).
    const r = validateLabel({
      name: 'Железо+',
      per: 'serving',
      per100g: {
        kcal: 10,
        protein: 0,
        fat: 0,
        carbs: 1.1,
        iron: 4.2,
        vitC: 80,
        vitB6: 1.4,
        vitB9: 200,
        vitB12: 2.5,
      },
      serving: { label: 'таблетка', grams: 1 },
      confidence: 'medium',
      warnings: [],
    });
    if (!r.ok) throw new Error('invalid');
    const { draft } = labelToDraft(r.value);
    // Per 100 g with a tablet of 10 g: ten tablets.
    expect(draft.per100g).toMatchObject({
      kcal: 100,
      carbs: 11,
      iron: 42,
      vitC: 800,
      vitB6: 14,
      vitB9: 2000,
      vitB12: 25,
    });
    expect(draft.servings).toEqual([{ label: 'таблетка', grams: 10 }]);
    expect(draft.unit).toBe('таблетка');
  });

  it('a food label per serving is converted by the printed mass of the serving', () => {
    const r = validateLabel({
      name: 'Батончик',
      per: 'serving',
      per100g: { kcal: 200, protein: 10, fat: 8, carbs: 20 },
      serving: { label: 'батончик', grams: 40 },
      confidence: 'high',
      warnings: [],
    });
    if (!r.ok) throw new Error('invalid');
    const { draft } = labelToDraft(r.value);
    expect(draft.per100g).toMatchObject({ kcal: 500, protein: 25, fat: 20, carbs: 50 });
    expect(draft.unit).toBeUndefined();
  });

  it('numbers given per 100 g are kept as they are', () => {
    const r = validateLabel({
      name: 'Творог',
      per: '100g',
      per100g: { kcal: 100, protein: 10, fat: 5, carbs: 3 },
      serving: null,
      confidence: 'high',
      warnings: [],
    });
    if (!r.ok) throw new Error('invalid');
    expect(labelToDraft(r.value).draft.per100g).toMatchObject({ kcal: 100, protein: 10 });
  });

  it('reads of per-tablet values vote after the exact conversion', () => {
    const mk = (iron: number) => {
      const r = validateLabel({
        name: 'x',
        per: 'serving',
        per100g: { kcal: 0, protein: 0, fat: 0, carbs: 1.1, iron },
        serving: { label: 'таблетка', grams: 4 },
        confidence: 'high',
        warnings: [],
      });
      if (!r.ok) throw new Error('invalid');
      return r.value;
    };
    const merged = mergeLabelReads([mk(4.2), mk(42), mk(4.2)]);
    expect(merged.per100g.iron).toBe(42);
    expect(merged.serving).toEqual({ label: 'таблетка', grams: 10 });
  });

  it('the real read of the iron tablets: B12 left in mg (0,0025) becomes 2,5 µg per tablet', () => {
    // What the model actually answered for the three photos at a readable size.
    const r = validateLabel({
      name: 'Железо + Витамины C, B6, B12, фолиевая кислота со вкусом апельсина',
      brand: null,
      per100g: {
        kcal: 10,
        protein: 0,
        fat: 0,
        carbs: 1,
        iron: 4.2,
        vitC: 80,
        vitB6: 1.4,
        vitB9: 200,
        vitB12: 0.0025,
      },
      per: 'serving',
      serving: { label: 'таблетка', grams: 0 },
      confidence: 'high',
      warnings: ['Энергетическая ценность указана на 1 таблетку'],
    });
    if (!r.ok) throw new Error('invalid');
    const { draft } = labelToDraft(r.value);
    // ×10: per «100 g» = ten tablets of the fixed 10 g.
    expect(draft.per100g).toMatchObject({
      iron: 42,
      vitC: 800,
      vitB6: 14,
      vitB9: 2000,
      vitB12: 25,
    });
    expect(draft.unit).toBe('таблетка');
  });
});
