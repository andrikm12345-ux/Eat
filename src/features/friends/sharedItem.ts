import type { EntryQuantity, FoodPortion, Nutrients, Serving } from '../../domain/types';

export type SharedFood = {
  name: string;
  portion?: FoodPortion;
  brand?: string;
  barcode?: string;
  unit?: string;
  per100g: Nutrients;
  servings: Serving[];
};

export type SharedItem =
  | { kind: 'food'; food: SharedFood }
  | {
      kind: 'template';
      name: string;
      items: { name: string; grams: number; snapshot: Nutrients; quantity?: EntryQuantity }[];
    }
  | {
      kind: 'recipe';
      name: string;
      ingredients: { food: SharedFood; grams: number }[];
      steps: string[];
      cookedWeightG?: number;
      servingsCount: number;
    };

export type ReceivedShare = { id: string; login: string; createdAt: number; item: SharedItem };

export const sharedItemName = (item: SharedItem) =>
  item.kind === 'food' ? item.food.name : item.name;
