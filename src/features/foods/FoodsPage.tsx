import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '../../db/repos';
import { duplicatePairs } from '../../domain/foodDuplicates';
import { formatKcal, formatGrams } from '../../domain/format';
import { sumNutrients } from '../../domain/nutrients';
import { normalizeSearch } from '../../domain/text';
import type { Food, Nutrients } from '../../domain/types';
import { ru } from '../../i18n/ru';
import { itemFromFood } from '../../services/entries';
import { amountLabel, defaultPortion, portionItem } from '../../services/portions';
import { toast } from '../../state/ui';
import { BottomSheet } from '../../ui/BottomSheet';
import { IconMore } from '../../ui/icons';
import { Button, LinkButton, NumberField, TextField } from '../../ui/kit';
import { Page } from '../../ui/Page';
import { EmptyState, Loading } from '../../ui/states';
import { useAddTarget } from '../add/addTarget';
import shared from '../add/add.module.css';
import { ShareItemSheet } from '../friends/ShareItemButton';
import styles from './FoodsPage.module.css';

const filters = [
  ['all', 'Все'],
  ['favorite', 'Избранное'],
  ['recent', 'Недавние'],
  ['frequent', 'Частые'],
] as const;

function macros(n: Nutrients) {
  const value = (amount?: number) => (amount === undefined ? '—' : formatGrams(amount));
  return `Б ${value(n.protein)} · Ж ${value(n.fat)} · У ${value(n.carbs)}`;
}

function makeItem(f: Food, count: number) {
  const portion = defaultPortion(f);
  if (portion) return portionItem(f, portion, count);
  const serving = f.unit ? f.servings.find((s) => s.label === f.unit) : undefined;
  const item = itemFromFood(f, count * (serving?.grams ?? 1));
  if (serving) item.quantity = { count, unit: serving.label, gramsPerUnit: serving.grams };
  return item;
}

function foodBasis(portion: Food['portion']) {
  if (!portion) return '100 г';
  const size = portion.grams
    ? `${portion.estimatedGrams ? '≈ ' : ''}${formatGrams(portion.grams)} г`
    : portion.milliliters
      ? `${formatGrams(portion.milliliters)} мл`
      : undefined;
  const label = portion.kind === 'piece' ? '1 шт.' : portion.label;
  return size && normalizeSearch(size) !== normalizeSearch(label) ? `${label} · ${size}` : label;
}

function FoodOrigin({ food }: { food: Food }) {
  const source = food.nutritionEvidence;
  if (source && /^https:\/\//i.test(source.url)) {
    return (
      <a href={source.url} target="_blank" rel="noreferrer">
        {source.manufacturer || (source.kind === 'retailer' ? 'Карточка товара' : 'Производитель')}
      </a>
    );
  }
  return food.source === 'off'
    ? 'Open Food Facts'
    : food.source === 'ai_label'
      ? 'Этикетка'
      : 'Личный каталог';
}

export default function FoodsPage() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<(typeof filters)[number][0]>('all');
  const [category, setCategory] = useState('');
  const [basket, setBasket] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);
  const [mealLabel, setMealLabel] = useState('');
  const [logError, setLogError] = useState(false);
  const [actions, setActions] = useState<Food | null>(null);
  const [share, setShare] = useState<Food | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [dockHeight, setDockHeight] = useState(0);
  const dock = useRef<HTMLElement>(null);
  const submitting = useRef(false);
  const closeActions = useCallback(() => setActions(null), []);
  const closeShare = useCallback(() => setShare(null), []);
  const closeDetails = useCallback(() => setDetailsOpen(false), []);
  const target = useAddTarget();
  const navigate = useNavigate();
  const catalog = useLiveQuery(
    async () =>
      (await repos.foods.list({ includeMerged: true })).filter((f) => f.source !== 'base'),
    [],
  );
  const foods = (catalog ?? [])
    .filter((f) => !f.mergedIntoId)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const archived = (catalog ?? []).filter((f) => f.mergedIntoId);
  const normalized = normalizeSearch(query);
  const visible = foods.filter(
    (food) =>
      (!category || food.category === category) &&
      (filter !== 'favorite' || food.favorite) &&
      (filter !== 'recent' || food.lastUsedAt) &&
      (filter !== 'frequent' || food.useCount > 0) &&
      normalizeSearch([food.name, food.brand, food.manufacturer, food.barcode].join(' ')).includes(
        normalized,
      ),
  );
  if (filter === 'frequent') visible.sort((a, b) => b.useCount - a.useCount);
  if (filter === 'recent')
    visible.sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''));

  const duplicates = duplicatePairs(foods);
  async function merge(primary: Food, copy: Food) {
    if (!(await repos.foods.mergeDuplicate(primary.id, copy.id))) {
      toast({ text: 'Карточки изменились. Проверьте продукты ещё раз.' });
      return;
    }
    setBasket((previous) => {
      const { [copy.id]: amount, ...rest } = previous;
      return { ...rest, [primary.id]: (previous[primary.id] ?? 0) + (amount ?? 0) };
    });
    toast({
      text: 'Дубликат скрыт из каталога',
      action: { label: ru.common.undo, run: () => repos.foods.restoreDuplicate(copy.id) },
    });
  }

  const selection = foods.flatMap((f) => {
    const amount = basket[f.id];
    return amount && amount > 0 && amount < 10000 ? [makeItem(f, amount)] : [];
  });
  const totals = sumNutrients(selection.map((i) => i.nutrients));
  const hasSelection = selection.length > 0;
  useEffect(() => {
    const element = dock.current;
    if (!hasSelection || !element) return;
    const update = () => setDockHeight(element.getBoundingClientRect().height);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasSelection]);

  async function logSelection() {
    if (submitting.current || !selection.length) return;
    submitting.current = true;
    setBusy(true);
    setLogError(false);
    try {
      await repos.db.transaction('rw', repos.db.entries, repos.db.foods, async () => {
        await repos.entries.add({
          date: target.date,
          time: target.time,
          mealLabel: mealLabel.trim() || undefined,
          source: 'catalog',
          items: selection,
        });
        for (const item of selection)
          if (item.foodId) await repos.foods.markUsed(item.foodId, item.grams);
      });
      toast({ text: 'Продукты добавлены в дневник' });
      navigate('/');
    } catch {
      setLogError(true);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Page title={ru.foods.title}>
      {catalog === undefined && <Loading />}
      {catalog && !foods.length && (
        <EmptyState
          kind="foods"
          text={ru.foods.empty}
          action={{ label: ru.foods.new, to: `/foods/new${target.qs}` }}
        />
      )}
      {!!foods.length && (
        <div className={styles.search}>
          <TextField
            label="Поиск по моим продуктам"
            type="search"
            value={query}
            onChange={setQuery}
          />
          <div className={styles.controls} aria-label="Фильтры продуктов">
            {filters.map(([value, label]) => (
              <button
                type="button"
                key={value}
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className={styles.searchActions}>
            <LinkButton variant="secondary" to={`/foods/new${target.qs}`}>
              {ru.foods.new}
            </LinkButton>
            <details>
              <summary>Категории{category ? ` · ${category}` : ''}</summary>
              <select
                className={shared.input}
                aria-label="Категория"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Все категории</option>
                {[...new Set(foods.flatMap((f) => (f.category ? [f.category] : [])))]
                  .sort()
                  .map((c) => (
                    <option key={c}>{c}</option>
                  ))}
              </select>
            </details>
          </div>
        </div>
      )}
      {!!duplicates.length && (
        <details className={styles.management}>
          <summary>Возможные дубликаты ({duplicates.length})</summary>
          {duplicates.map(([primary, copy]) => (
            <div key={copy.id}>
              <p>
                <Link to={`/foods/${primary.id}/edit`}>{primary.name}</Link>
                {' · '}
                <Link to={`/foods/${copy.id}/edit`}>Вторая карточка</Link>
              </p>
              <p className={shared.muted}>
                После объединения лишняя карточка скроется. Рецепты, шаблоны и дневник сохранят
                исходные данные.
              </p>
              <Button variant="secondary" onClick={() => void merge(primary, copy)}>
                Объединить карточки
              </Button>
            </div>
          ))}
        </details>
      )}
      {!!archived.length && (
        <details className={styles.management}>
          <summary>Объединённые продукты ({archived.length})</summary>
          {archived.map((food) => (
            <div className={styles.archived} key={food.id}>
              <span>{food.name}</span>
              <Button variant="text" onClick={() => void repos.foods.restoreDuplicate(food.id)}>
                Восстановить
              </Button>
            </div>
          ))}
        </details>
      )}
      {!!foods.length && !visible.length && <p className={shared.muted}>Продукты не найдены</p>}
      {!!visible.length && (
        <ul className={styles.foods}>
          {visible.map((food) => {
            const portion = defaultPortion(food);
            const n = portion?.nutrients ?? food.per100g;
            const unit = portion?.label ?? food.unit ?? 'г';
            const step = portion || food.unit ? 1 : 10;
            return (
              <li key={food.id} className={styles.product}>
                <div className={styles.nameRow}>
                  <Link className={styles.name} to={`/foods/${food.id}/edit`}>
                    {food.name}
                  </Link>
                  <button
                    type="button"
                    className={styles.more}
                    aria-label={`Действия: ${food.name}`}
                    onClick={() => setActions(food)}
                  >
                    <IconMore />
                  </button>
                </div>
                <div className={styles.nutrients}>
                  {foodBasis(portion)} ·{' '}
                  {n.kcal === undefined ? '— ккал' : `${formatKcal(n.kcal)} ккал`} · {macros(n)}
                </div>
                <div className={styles.quantityRow}>
                  <small className={styles.origin}>
                    {(food.manufacturer || food.brand) && <>{food.manufacturer || food.brand} · </>}
                    <FoodOrigin food={food} />
                  </small>
                  <div className={styles.stepper}>
                    <button
                      type="button"
                      aria-label={`Уменьшить: ${food.name}`}
                      disabled={!basket[food.id]}
                      onClick={() =>
                        setBasket((b) => ({
                          ...b,
                          [food.id]: Math.max(0, (b[food.id] ?? 0) - step),
                        }))
                      }
                    >
                      −
                    </button>
                    <NumberField
                      label="Количество"
                      ariaLabel={`Количество: ${food.name}`}
                      value={basket[food.id] ?? 0}
                      suffix={unit}
                      onChange={(v) => setBasket((b) => ({ ...b, [food.id]: v }))}
                    />
                    <button
                      type="button"
                      aria-label={`Увеличить: ${food.name}`}
                      onClick={() =>
                        setBasket((b) => ({
                          ...b,
                          [food.id]: Math.max(0, b[food.id] ?? 0) + step,
                        }))
                      }
                    >
                      +
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {hasSelection && (
        <div className={styles.dockSpacer} style={{ height: dockHeight }} aria-hidden="true" />
      )}
      {hasSelection &&
        createPortal(
          <aside ref={dock} className={styles.dock} aria-label="Выбранные продукты">
            <div className={styles.dockRow}>
              <button
                type="button"
                className={styles.dockDetails}
                onClick={() => setDetailsOpen(true)}
              >
                <strong role="status">
                  Выбрано {selection.length} · {formatKcal(totals.kcal)} ккал
                </strong>
                <small>Порции и приём пищи</small>
              </button>
              <Button disabled={busy} onClick={() => void logSelection()}>
                Добавить в дневник
              </Button>
            </div>
            {logError && (
              <small role="alert">Не удалось добавить продукты. Попробуйте ещё раз.</small>
            )}
          </aside>,
          document.body,
        )}
      <BottomSheet
        open={detailsOpen && hasSelection}
        title="Выбранные продукты"
        onClose={closeDetails}
      >
        <ul>
          {selection.map((item) => (
            <li key={item.foodId}>
              {item.name} · {amountLabel(item)}
            </li>
          ))}
        </ul>
        <p>{macros(totals)}</p>
        <TextField label="Приём пищи" value={mealLabel} onChange={setMealLabel} />
        <Button block disabled={busy} onClick={() => void logSelection()}>
          Добавить в дневник
        </Button>
      </BottomSheet>
      {actions && (
        <BottomSheet open title={actions.name} onClose={closeActions}>
          <div className={styles.actionMenu}>
            <Button
              variant="secondary"
              onClick={async () => {
                await repos.foods.edit(actions.id, { favorite: !actions.favorite });
                closeActions();
                toast({
                  text: actions.favorite ? 'Удалено из избранного' : 'Добавлено в избранное',
                });
              }}
            >
              {actions.favorite ? 'Убрать из избранного' : 'В избранное'}
            </Button>
            <LinkButton variant="secondary" to={`/foods/${actions.id}/edit`}>
              Редактировать
            </LinkButton>
            {!defaultPortion(actions) && !actions.unit && (
              <LinkButton variant="secondary" to={`/foods/${actions.id}/edit?measure=piece`}>
                Настроить учёт поштучно
              </LinkButton>
            )}
            <Button
              variant="secondary"
              onClick={() => {
                setShare(actions);
                closeActions();
              }}
            >
              Поделиться
            </Button>
            <Button
              variant="danger"
              aria-label={`${ru.common.delete}: ${actions.name}`}
              onClick={async () => {
                await repos.foods.softDelete(actions.id);
                closeActions();
                toast({
                  text: ru.foods.deleted,
                  action: { label: ru.common.undo, run: () => repos.foods.restore(actions.id) },
                });
              }}
            >
              {ru.common.delete}
            </Button>
          </div>
        </BottomSheet>
      )}
      {share && <ShareItemSheet source={{ kind: 'food', record: share }} close={closeShare} />}
    </Page>
  );
}
