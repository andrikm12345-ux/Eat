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

  it('the prompts ask for every one of them, with units and the tablet-mass rule', () => {
    for (const p of [PROMPT_LABEL, PROMPT_PHOTO]) {
      for (const k of LABEL_MICRO_KEYS) expect(p).toContain(`"${k}":null`);
      expect(p).toContain('мкг');
      expect(p).toContain('шипучая таблетка');
    }
  });

  it('printed per-tablet values are converted by the app, not by the model', () => {
    // Exactly as on the pack: per 1 tablet, mass of the tablet estimated at 4 g.
    const r = validateLabel({
      name: 'Железо+',
      per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 },
      perServing: {
        kcal: 10,
        carbs: 1.1,
        iron: 4.2,
        vitC: 80,
        vitB6: 1.4,
        vitB9: 200,
        vitB12: 2.5,
      },
      serving: { label: 'таблетка', grams: 4 },
      confidence: 'medium',
      warnings: [],
    });
    if (!r.ok) throw new Error('invalid');
    const { draft } = labelToDraft(r.value);
    expect(draft.per100g).toMatchObject({
      kcal: 250,
      carbs: 27.5,
      iron: 105,
      vitC: 2000,
      vitB6: 35,
      vitB9: 5000,
      vitB12: 62.5,
    });
    expect(draft.unit).toBe('таблетка');
  });

  it('a per-serving read without a mass falls back to the per 100 g values', () => {
    const r = validateLabel({
      name: 'x',
      per100g: { kcal: 100, protein: 1, fat: 1, carbs: 20 },
      perServing: { iron: 4.2 },
      serving: null,
      confidence: 'high',
      warnings: [],
    });
    if (!r.ok) throw new Error('invalid');
    expect(labelToDraft(r.value).draft.per100g.iron).toBeUndefined();
  });

  it('reads of per-serving values vote after the exact conversion', () => {
    const mk = (iron: number) => {
      const r = validateLabel({
        name: 'x',
        per100g: { kcal: 0, protein: 0, fat: 0, carbs: 0 },
        perServing: { carbs: 1.1, iron },
        serving: { label: 'таблетка', grams: 4 },
        confidence: 'high',
        warnings: [],
      });
      if (!r.ok) throw new Error('invalid');
      return r.value;
    };
    expect(mergeLabelReads([mk(4.2), mk(42), mk(4.2)]).per100g.iron).toBe(105);
  });
});
