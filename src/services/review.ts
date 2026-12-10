import { scaleNutrients } from '../domain/nutrients';
import type { EntryItem } from '../domain/types';
import { foodSearchKey, repos } from '../db/repos';
import type { ReviewDraft, ReviewItem } from '../state/review';
import { PIECE_LABEL } from './aiFood';
import { rememberParts } from './mealMemory';

/** The "1 шт" serving of an item (nothing while the weight of a piece is empty). */
const pieceServings = (i: ReviewItem) =>
  i.piece && i.piece.grams > 0 ? [{ label: PIECE_LABEL, grams: i.piece.grams }] : [];

export const reviewNutrients = (i: ReviewItem) =>
  i.snapshot?.nutrients ?? scaleNutrients(i.per100g, i.grams);

/**
 * Persists reviewed items as one diary entry. Items whose key is in `remember` are the
 * user's corrections of an AI estimate: they are kept as own verified foods, so the next
 * estimate of the same dish starts from the corrected values. Without `remember` (the person
 * switched remembering off) neither the foods nor the described phrases are remembered.
 */
export async function saveReview(d: ReviewDraft, opts: { remember?: ReadonlySet<string> } = {}) {
  // A product identified for a scanned barcode is always kept, so the next scan finds it.
  const keep = new Set(opts.remember);
  const bound = d.barcode && d.items.length === 1 ? d.barcode : undefined;
  if (bound && d.items[0]) keep.add(d.items[0].key);
  const entry = await repos.db.transaction('rw', repos.db.entries, repos.db.foods, async () => {
    const foodIds = new Map<string, string>();
    for (const i of d.items) {
      if (i.foodId || !keep.has(i.key)) continue;
      const key = foodSearchKey(i.name);
      const same = (await repos.foods.list()).find(
        (f) =>
          f.source === 'user' &&
          (bound ? f.barcode === bound : f.searchKey === key && !f.barcode && !f.brand),
      );
      if (same?.verified) {
        foodIds.set(i.key, same.id);
      } else if (same) {
        const others = same.servings.filter((s) => s.label !== PIECE_LABEL);
        const piece = pieceServings(i);
        await repos.foods.edit(same.id, {
          per100g: i.per100g,
          verified: true,
          ...(bound ? { barcode: bound } : {}),
          servings: piece.length ? [...others, ...piece] : same.servings,
        });
        foodIds.set(i.key, same.id);
      } else {
        const f = await repos.foods.add({
          name: i.name,
          per100g: i.per100g,
          servings: pieceServings(i),
          source: 'user',
          ...(i.site?.evidence
            ? {
                nutritionEvidence: i.site.evidence,
                ...(i.site.evidence.manufacturer
                  ? { manufacturer: i.site.evidence.manufacturer }
                  : {}),
              }
            : {}),
          verified: true,
          ...(bound ? { barcode: bound } : {}),
        });
        foodIds.set(i.key, f.id);
      }
    }
    const items: EntryItem[] = d.items.map((i) => {
      if (i.snapshot) return i.snapshot;
      const foodId = i.foodId ?? foodIds.get(i.key);
      return {
        ...(foodId ? { foodId } : {}),
        ...(i.recipeId ? { recipeId: i.recipeId } : {}),
        name: i.name,
        grams: i.grams,
        nutrients: reviewNutrients(i),
        ...(i.site?.evidence ? { nutritionEvidence: i.site.evidence } : {}),
        ...(i.piece && i.piece.grams > 0
          ? {
              quantity: {
                count: i.grams / i.piece.grams,
                unit: 'шт.',
                gramsPerUnit: i.piece.grams,
              },
            }
          : {}),
        ...(i.confidence ? { confidence: i.confidence } : {}),
      };
    });
    const e = await repos.entries.add({
      date: d.date,
      time: d.time,
      items,
      source: d.entrySource,
      ...(d.aiRunId ? { aiRunId: d.aiRunId } : {}),
      ...(d.mealLabel ? { mealLabel: d.mealLabel } : {}),
    });
    for (const i of d.items) {
      const id = i.foodId ?? foodIds.get(i.key);
      if (id) await repos.foods.markUsed(id, i.grams);
    }
    return e;
  });
  // The phrases of a described meal are remembered with what was saved for them, unless the
  // person switched "Запомнить мои поправки" off (then nothing is remembered).
  if (d.memory?.length && opts.remember) await rememberParts(repos, d.memory, d.items);
  return entry;
}

/** Keys of AI items the user has changed by hand (they become `manual`). */
export function correctedKeys(baseline: ReviewItem[], now: ReviewItem[]): string[] {
  const was = new Map(baseline.map((i) => [i.key, i]));
  return now
    .filter(
      (i) =>
        i.source === 'manual' &&
        !i.foodId &&
        (was.get(i.key)?.source === 'ai' || was.get(i.key)?.source === 'web'),
    )
    .map((i) => i.key);
}
