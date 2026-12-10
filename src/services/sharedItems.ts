import type { Repos } from '../db/repos';
import { emptyNutrients } from '../domain/nutrients';
import { recipePer100g } from '../domain/recipe';
import type { Food, Recipe, Template } from '../domain/types';
import type { ReceivedShare, SharedFood, SharedItem } from '../features/friends/sharedItem';
import { getSession } from './account';
import { FriendsError } from './friends';

export type ShareSource =
  | { kind: 'food'; record: Food }
  | { kind: 'template'; record: Template }
  | { kind: 'recipe'; record: Recipe };

function foodSnapshot({
  name,
  brand,
  barcode,
  unit,
  per100g,
  servings,
  portion,
}: Food): SharedFood {
  return {
    name,
    brand,
    barcode,
    unit,
    per100g,
    servings: servings ?? [],
    ...(portion ? { portion } : {}),
  };
}

export async function makeSharedItem(r: Repos, source: ShareSource): Promise<SharedItem> {
  if (source.kind === 'food') return { kind: 'food', food: foodSnapshot(source.record) };
  if (source.kind === 'template') {
    return {
      kind: 'template',
      name: source.record.name,
      items: (source.record.items ?? []).map(({ name, grams, snapshot, quantity }) => ({
        name,
        grams,
        snapshot: snapshot ?? emptyNutrients(),
        ...(quantity ? { quantity } : {}),
      })),
    };
  }

  const { name, ingredients, steps, cookedWeightG, servingsCount } = source.record;
  const foods = await r.db.foods.bulkGet(ingredients.map(({ foodId }) => foodId));
  return {
    kind: 'recipe',
    name,
    cookedWeightG,
    servingsCount,
    steps: (steps ?? []).map(({ text }) => text.trim()).filter(Boolean),
    ingredients: ingredients.map(({ grams }, index) => {
      const food = foods[index];
      if (!food) throw new FriendsError('missing_ingredient');
      return { food: foodSnapshot(food), grams };
    }),
  };
}

const idFor = (share: ReceivedShare) => 'shared-' + share.id;

export function savedShare(r: Repos, share: ReceivedShare) {
  const id = idFor(share);
  if (share.item.kind === 'food') return r.foods.get(id);
  if (share.item.kind === 'template') return r.templates.get(id);
  return r.recipes.get(id);
}

/** Import into the current diary with stable IDs so a second tap or device can safely retry. */
export async function saveSharedItem(
  r: Repos,
  session: { login: string; token: string },
  share: ReceivedShare,
) {
  const id = idFor(share);
  const { item } = share;
  await r.db.transaction(
    'rw',
    [r.db.settings, r.db.foods, r.db.templates, r.db.recipes],
    async () => {
      const current = await getSession(r);
      if (current?.login !== session.login || current.token !== session.token)
        throw new FriendsError('unauthorized');
      if (item.kind === 'food') {
        const existing = await r.foods.get(id, { includeDeleted: true });
        if (!existing) await r.foods.add({ ...item.food, id, source: 'user', verified: false });
        else if (existing.deletedAt) await r.foods.restore(id);
        return;
      }
      if (item.kind === 'template') {
        const existing = await r.templates.get(id, { includeDeleted: true });
        if (!existing) await r.templates.create({ id, name: item.name, items: item.items });
        else if (existing.deletedAt) await r.templates.restore(id);
        return;
      }

      const recipe = await r.recipes.get(id, { includeDeleted: true });
      if (recipe) {
        if (recipe.deletedAt) await r.recipes.restore(id);
        return;
      }
      const ingredients = [];
      for (const [index, { food, grams }] of item.ingredients.entries()) {
        const foodId = id + '-' + index;
        const existing = await r.foods.get(foodId, { includeDeleted: true });
        const ingredient =
          existing ?? (await r.foods.add({ ...food, id: foodId, source: 'user', verified: false }));
        ingredients.push({ foodId, grams, per100g: ingredient.per100g });
      }
      await r.recipes.create({
        id,
        name: item.name,
        ingredients: ingredients.map(({ foodId, grams }) => ({ foodId, grams })),
        steps: item.steps.map((text) => ({ text })),
        cookedWeightG: item.cookedWeightG,
        servingsCount: item.servingsCount,
        per100g: recipePer100g(ingredients, item.cookedWeightG),
      });
    },
  );
}
