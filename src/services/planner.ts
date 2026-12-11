import type { Repos } from '../db/repos';
import { newId } from '../db/ids';
import { dayTotals } from '../domain/day';
import { exerciseBonus } from '../domain/met';
import { scaleNutrients, sumNutrients } from '../domain/nutrients';
import type { EntryItem, Food, Nutrients, Recipe } from '../domain/types';
import { itemFromFood } from './entries';
import { portionItem, rescaleQuantity } from './portions';

export type FamilyMember = { id: string; name: string; diaryKcal: number };
const FAMILY_KEY = 'plannerFamily';
const FAMILY_PREFIX = FAMILY_KEY + ':';
type Ingredient = { name: string; id: string; grams: number; cost?: number };
export type PlannedMeal = {
  id: string;
  date: string;
  time: string;
  item: EntryItem;
  cost?: number;
  ingredients: Ingredient[];
};
const prefix = 'foodPlan:';
const keyOf = (id: string) => prefix + id;
const entryId = (meal: PlannedMeal) => 'planned-' + meal.id;

export async function listFamilyMembers(r: Repos): Promise<FamilyMember[]> {
  const [legacy, records] = await Promise.all([
    r.settings.get<FamilyMember[]>(FAMILY_KEY, []),
    r.db.settings.where('key').startsWith(FAMILY_PREFIX).toArray(),
  ]);
  const members = new Map(legacy.map((member) => [member.id, member]));
  for (const record of records) {
    const id = record.key.slice(FAMILY_PREFIX.length);
    const member = record.value as FamilyMember | null;
    if (record.deletedAt || !member) members.delete(id);
    else members.set(id, member);
  }
  return [...members.values()];
}

export async function addFamilyMember(r: Repos, name: string, diaryKcal: number): Promise<void> {
  const id = newId();
  await r.settings.set(FAMILY_PREFIX + id, { id, name, diaryKcal });
}

export function removeFamilyMember(r: Repos, id: string): Promise<void> {
  // Keep the removal in synced settings so a legacy or offline copy cannot bring it back.
  return r.settings.set(FAMILY_PREFIX + id, null);
}

const resize = (item: EntryItem, factor: number) =>
  item.quantity
    ? rescaleQuantity(item, item.quantity.count * factor)
    : {
        ...item,
        grams: item.grams * factor,
        nutrients: scaleNutrients(item.nutrients, 100 * factor),
      };

function purchase(food: Food, grams: number): Ingredient {
  return {
    name: food.name,
    id: food.id,
    grams,
    ...(food.price !== undefined && food.priceGrams && grams > 0
      ? { cost: (food.price * grams) / food.priceGrams }
      : {}),
  };
}

export async function planMeal(
  r: Repos,
  date: string,
  time: string,
  choice: { food: Food } | { recipe: Recipe },
  amount: number,
  replacing?: PlannedMeal,
) {
  if (!Number.isFinite(amount) || amount <= 0) throw new RangeError('Invalid planned amount');
  let item: EntryItem;
  let ingredients: Ingredient[];
  if ('food' in choice) {
    const f = choice.food;
    item = f.portion ? portionItem(f, f.portion, amount) : itemFromFood(f, amount);
    ingredients = [purchase(f, item.grams)];
  } else {
    const recipe = choice.recipe;
    item = {
      recipeId: recipe.id,
      name: recipe.name,
      grams: amount,
      nutrients: scaleNutrients(recipe.per100g, amount),
    };
    const raw = recipe.ingredients.reduce((total, ingredient) => total + ingredient.grams, 0);
    const yieldG = recipe.cookedWeightG || raw;
    const foods = await r.db.foods.bulkGet(recipe.ingredients.map((i) => i.foodId));
    ingredients = recipe.ingredients.flatMap((i, index) => {
      const food = foods[index];
      return food && yieldG > 0 ? [purchase(food, (amount * i.grams) / yieldG)] : [];
    });
  }
  const meal: PlannedMeal = { id: replacing?.id ?? newId(), date, time, item, ingredients };
  if (!replacing) {
    await r.settings.set(keyOf(meal.id), meal);
    return meal;
  }
  return r.db.transaction('rw', r.db.settings, r.db.entries, async () => {
    const current = await r.settings.get<PlannedMeal | null>(keyOf(replacing.id), null);
    if (!current || (await r.entries.get(entryId(current)))) {
      throw new Error('Planned meal is no longer editable');
    }
    await r.settings.set(keyOf(meal.id), meal);
    return meal;
  });
}

export async function readPlan(r: Repos, date: string) {
  const [settings, entries, goal, profile, workouts, family] = await Promise.all([
    r.db.settings.where('key').startsWith(prefix).toArray(),
    r.entries.byDate(date),
    r.goals.goalFor(date),
    r.profile.get(),
    r.workouts.where('date', date),
    listFamilyMembers(r),
  ]);
  const meals = settings
    .filter((s) => !s.deletedAt && s.value)
    .map((s) => s.value as PlannedMeal)
    .filter((m) => m.date === date)
    .sort((a, b) => a.time.localeCompare(b.time));
  // A logged meal stays linked when its time or date is changed in the diary.
  const matched = await r.db.entries.bulkGet(meals.map(entryId));
  const consumed = new Set(matched.flatMap((e) => (e && !e.deletedAt ? [e.id] : [])));
  const pending = meals.filter((m) => !consumed.has(entryId(m)));
  const actual = dayTotals(entries);
  const target = goal
    ? {
        kcal:
          goal.kcal +
          exerciseBonus(
            profile?.exerciseCaloriesMode ?? 'none',
            workouts.reduce((sum, w) => sum + (w.kcal ?? 0), 0),
          ),
        protein: goal.protein,
        fat: goal.fat,
        carbs: goal.carbs,
      }
    : undefined;
  const remaining = target
    ? {
        kcal: target.kcal - actual.kcal,
        protein: target.protein - actual.protein,
        fat: target.fat - actual.fat,
        carbs: target.carbs - actual.carbs,
      }
    : undefined;
  const planned = sumNutrients(meals.map((m) => m.item.nutrients));
  const toEat = sumNutrients(pending.map((m) => m.item.nutrients));
  const factor =
    remaining && remaining.kcal > 0 && toEat.kcal > 0 ? remaining.kcal / toEat.kcal : undefined;
  const familyPortions =
    goal && goal.kcal > 0
      ? family.map((person) => ({ ...person, factor: person.diaryKcal / goal.kcal }))
      : [];
  const householdFactor = 1 + familyPortions.reduce((sum, person) => sum + person.factor, 0);
  const shopping = new Map<string, Ingredient>();
  for (const meal of pending)
    for (const ingredient of meal.ingredients) {
      const existing = shopping.get(ingredient.id);
      shopping.set(ingredient.id, {
        ...ingredient,
        grams: ingredient.grams * householdFactor + (existing?.grams ?? 0),
        cost:
          ingredient.cost === undefined
            ? undefined
            : ingredient.cost * householdFactor + (existing?.cost ?? 0),
      });
    }
  return {
    meals,
    consumed,
    pending,
    actual,
    target,
    remaining,
    planned,
    toEat,
    factor,
    goal,
    familyPortions,
    shopping: [...shopping.values()],
  };
}

export async function changePlan(r: Repos, meal: PlannedMeal, factor: number) {
  if (!Number.isFinite(factor) || factor <= 0) return;
  await r.db.transaction('rw', r.db.settings, r.db.entries, async () => {
    const current = await r.settings.get<PlannedMeal | null>(keyOf(meal.id), null);
    if (!current || (await r.entries.get(entryId(meal)))) return;
    await r.settings.set(keyOf(meal.id), {
      ...current,
      item: resize(current.item, factor),
      ingredients: current.ingredients.map((i) => ({
        ...i,
        grams: i.grams * factor,
        cost: i.cost === undefined ? undefined : i.cost * factor,
      })),
    });
  });
}

export async function eatPlanned(r: Repos, meal: PlannedMeal, amount: number) {
  const basis = meal.item.quantity?.count ?? meal.item.grams;
  if (!Number.isFinite(amount) || amount <= 0 || basis <= 0) return;
  return r.db.transaction('rw', r.db.entries, r.db.settings, async () => {
    const current = await r.settings.get<PlannedMeal | null>(keyOf(meal.id), null);
    if (!current) return;
    const id = entryId(meal);
    const existing = await r.entries.get(id, { includeDeleted: true });
    if (existing && !existing.deletedAt) return existing;
    const currentAmount = current.item.quantity?.count ?? current.item.grams;
    const items = [resize(current.item, amount / currentAmount)];
    if (existing) {
      await r.entries.restore(id);
      return r.entries.edit(id, {
        items,
        date: current.date,
        time: current.time,
        mealLabel: current.item.name,
      });
    }
    return r.entries.add({
      id,
      date: current.date,
      time: current.time,
      mealLabel: current.item.name,
      source: 'manual',
      items,
    });
  });
}

export const familyPortion = (meal: PlannedMeal, factor: number) => resize(meal.item, factor);

export const isMealLogged = (meal: PlannedMeal, logged: Set<string>) => logged.has(entryId(meal));
export const dropMeal = (r: Repos, meal: PlannedMeal) => r.settings.set(keyOf(meal.id), null);
export const macroSummary = (n: Nutrients, format: (v: number) => string) =>
  `Б ${format(n.protein)} · Ж ${format(n.fat)} · У ${format(n.carbs)}`;

export type PlannerSuggestion = {
  time: string;
  choice: { food: Food } | { recipe: Recipe };
  amount: number;
  kcal: number;
};

export function suggestMeals(
  plan: Pick<Awaited<ReturnType<typeof readPlan>>, 'remaining' | 'toEat' | 'meals'>,
  foods: Food[],
  recipes: Recipe[],
  excluded: string[],
  after = '',
): PlannerSuggestion[] {
  const available = (plan.remaining?.kcal ?? 0) - plan.toEat.kcal;
  if (available <= 0) return [];
  const slots = ['08:00', '13:00', '19:00'].filter(
    (time) =>
      time > after && !plan.meals.some((m) => Math.abs(minutes(m.time) - minutes(time)) < 120),
  );
  const names = new Map(foods.map((food) => [food.id, food.name]));
  const candidates = [
    ...recipes.map((recipe) => ({
      choice: { recipe },
      name: recipe.name,
      nutrients: recipe.per100g,
      kcal: recipe.per100g.kcal ?? 0,
      size: 100,
      description: [
        recipe.name,
        ...recipe.ingredients.map(({ foodId }) => names.get(foodId) ?? ''),
      ].join(' '),
    })),
    ...foods
      .filter((f) => f.source !== 'base')
      .map((food) => ({
        choice: { food },
        name: food.name,
        nutrients: food.portion?.nutrients ?? food.per100g,
        kcal: (food.portion?.nutrients ?? food.per100g).kcal ?? 0,
        size: food.portion ? 1 : 100,
        description: [food.name, food.category, food.brand].join(' '),
      })),
  ].filter(
    (c) => c.kcal > 0 && !excluded.some((term) => c.description.toLowerCase().includes(term)),
  );
  const kcalPerMeal = available / slots.length;
  const macros = ['protein', 'fat', 'carbs'] as const;
  const score = ({ nutrients, kcal, choice }: (typeof candidates)[number]) =>
    macros.reduce(
      (total, key) => {
        const remaining = Math.max(0, (plan.remaining?.[key] ?? 0) - (plan.toEat[key] ?? 0));
        const expected = remaining / slots.length;
        const provided = nutrients[key];
        return (
          total +
          (provided === undefined
            ? 1
            : Math.abs((provided * kcalPerMeal) / kcal - expected) / Math.max(10, expected))
        );
      },
      'recipe' in choice ? 0 : 0.35,
    );
  candidates.sort((a, b) => score(a) - score(b));
  return slots.flatMap((time) => {
    const next = candidates
      .filter((c) => !plan.meals.some((meal) => meal.item.name === c.name))
      .find((c) => {
        const ratio = kcalPerMeal / c.kcal;
        return c.size === 1 ? ratio >= 0.25 && ratio <= 3 : ratio >= 0.5 && ratio <= 6;
      });
    if (!next) return [];
    candidates.splice(candidates.indexOf(next), 1);
    const amount = Math.round((kcalPerMeal / next.kcal) * next.size * 10) / 10;
    return [{ time, choice: next.choice, amount, kcal: (next.kcal * amount) / next.size }];
  });
}

function minutes(time: string) {
  const [hours = 0, rest = 0] = time.split(':').map(Number);
  return hours * 60 + rest;
}

export async function saveSuggestedMeals(r: Repos, date: string, suggestions: PlannerSuggestion[]) {
  return r.db.transaction('rw', r.db.settings, r.db.foods, async () => {
    const records = await r.db.settings.where('key').startsWith(prefix).toArray();
    const existing = records.flatMap((record) =>
      !record.deletedAt && record.value ? [record.value as PlannedMeal] : [],
    );
    for (const { time, choice, amount } of suggestions) {
      if (
        !existing.some(
          (meal) => meal.date === date && Math.abs(minutes(meal.time) - minutes(time)) < 120,
        )
      ) {
        await planMeal(r, date, time, choice, amount);
      }
    }
  });
}
