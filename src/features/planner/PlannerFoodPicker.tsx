import { useState } from 'react';
import { formatGrams, formatKcal } from '../../domain/format';
import { normalizeSearch } from '../../domain/text';
import type { Food, Recipe } from '../../domain/types';
import { BottomSheet } from '../../ui/BottomSheet';
import { Button, TextField } from '../../ui/kit';
import styles from '../add/add.module.css';

export type Choice = { food: Food } | { recipe: Recipe };
const groups = ['Все', 'Мои продукты', 'Избранное', 'Недавние', 'Рецепты'] as const;

export function PlannerFoodPicker({
  foods,
  recipes,
  onChoose,
  onClose,
}: {
  foods: Food[];
  recipes: Recipe[];
  onChoose: (choice: Choice) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<(typeof groups)[number]>('Все');
  const [category, setCategory] = useState('');
  const [limit, setLimit] = useState(30);
  const [selected, setSelected] = useState<Choice>();
  const normalized = normalizeSearch(query);
  const shown =
    group === 'Рецепты'
      ? []
      : foods.filter(
          (food) =>
            (!category || food.category === category) &&
            (group !== 'Избранное' || food.favorite) &&
            (group !== 'Недавние' || food.lastUsedAt) &&
            normalizeSearch([food.name, food.manufacturer, food.brand].join(' ')).includes(
              normalized,
            ),
        );
  if (group === 'Недавние')
    shown.sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''));
  const choices: Choice[] = [
    ...((group === 'Рецепты' || group === 'Все') && !category
      ? recipes
          .filter((r) => normalizeSearch(r.name).includes(normalized))
          .map((recipe) => ({ recipe }))
      : []),
    ...shown.map((food) => ({ food })),
  ];

  return (
    <BottomSheet open title="Продукт или рецепт" onClose={onClose}>
      <TextField
        label="Поиск по названию или производителю"
        value={query}
        onChange={(v) => {
          setQuery(v);
          setLimit(30);
          setSelected(undefined);
        }}
      />
      <div className={styles.toolbar}>
        {groups.map((label) => (
          <Button
            key={label}
            aria-pressed={group === label}
            variant={group === label ? 'primary' : 'text'}
            onClick={() => {
              setGroup(label);
              setCategory('');
              setLimit(30);
              setSelected(undefined);
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      {group !== 'Рецепты' && (
        <label>
          Категория
          <select
            className={styles.input}
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setLimit(30);
              setSelected(undefined);
            }}
          >
            <option value="">Все категории</option>
            {[...new Set(foods.flatMap((f) => (f.category ? [f.category] : [])))]
              .sort()
              .map((c) => (
                <option key={c}>{c}</option>
              ))}
          </select>
        </label>
      )}
      {selected && (
        <Button block onClick={() => onChoose(selected)}>
          Подтвердить выбор
        </Button>
      )}
      <ul className={styles.list}>
        {choices.slice(0, limit).map((choice) => {
          const item = 'food' in choice ? choice.food : choice.recipe;
          const food = 'food' in choice ? choice.food : undefined;
          const n = food?.portion?.nutrients ?? item.per100g;
          const picked =
            selected &&
            ('food' in selected
              ? 'food' in choice && selected.food.id === item.id
              : 'recipe' in choice && selected.recipe.id === item.id);
          return (
            <li
              className={styles.foodCompact}
              key={('food' in choice ? 'food-' : 'recipe-') + item.id}
            >
              <Button
                variant={picked ? 'primary' : 'secondary'}
                aria-pressed={!!picked}
                onClick={() => setSelected(choice)}
              >
                {item.name}
              </Button>
              <small>
                {food?.manufacturer || food?.brand || (!food && 'Рецепт') || ''}
                {' · '}
                {food?.portion?.label ?? '100 г'}
                {food?.portion?.grams ? ` · ${formatGrams(food.portion.grams)} г` : ''}
                {food?.portion?.milliliters ? ` · ${formatGrams(food.portion.milliliters)} мл` : ''}
                {n.kcal === undefined ? '' : ` · ${formatKcal(n.kcal)} ккал`}
              </small>
            </li>
          );
        })}
      </ul>
      {!choices.length && <p className={styles.muted}>Ничего не найдено</p>}
      {choices.length > limit && (
        <Button variant="text" onClick={() => setLimit((n) => n + 30)}>
          Показать ещё
        </Button>
      )}
    </BottomSheet>
  );
}
