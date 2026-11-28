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
});
