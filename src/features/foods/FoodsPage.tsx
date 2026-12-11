import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { duplicatePairs, findFoodDuplicate } from '../../domain/foodDuplicates';
import { normalizeSearch } from '../../domain/text';
import { sumNutrients } from '../../domain/nutrients';
import { formatKcal, formatGrams } from '../../domain/format';
import { itemFromFood } from '../../services/entries';
import { amountLabel, portionItem } from '../../services/portions';
import { useAddTarget } from '../add/addTarget';
import { useLiveQuery } from 'dexie-react-hooks';
import type { Food } from '../../domain/types';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { toast } from '../../state/ui';
import { Button, Card, LinkButton, NumberField, Row, TextField } from '../../ui/kit';
import { Page } from '../../ui/Page';
import { ShareItemButton } from '../friends/ShareItemButton';
import styles from '../add/add.module.css';
import { EmptyState, Loading } from '../../ui/states';

async function removeFood(f: Food) {
  await repos.foods.softDelete(f.id);
  toast({
    text: ru.foods.deleted,
    action: { label: ru.common.undo, run: () => repos.foods.restore(f.id) },
  });
}

export default function FoodsPage() {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('name');
  const [category, setCategory] = useState('');
  const [basket, setBasket] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [mealLabel, setMealLabel] = useState('');
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [logError, setLogError] = useState(false);
  const target = useAddTarget();
  const navigate = useNavigate();
  const foods = useLiveQuery(
    async () =>
      (await repos.foods.list())
        .filter((f) => f.source !== 'base')
        .sort((a, b) => a.name.localeCompare(b.name, 'ru')),
    [],
  );
  const visible = (foods ?? []).filter(
    (food) =>
      (!category || food.category === category) &&
      (sort !== 'favorite' || food.favorite) &&
      normalizeSearch([food.name, food.brand, food.manufacturer, food.barcode].join(' ')).includes(
        normalizeSearch(query),
      ),
  );
  if (sort === 'frequent') visible.sort((a, b) => b.useCount - a.useCount);
  if (sort === 'recent')
    visible.sort((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? ''));
  const duplicates = duplicatePairs(foods ?? []).filter(([, copy]) => !reviewed.includes(copy.id));
  async function mergeMissing(primary: Food, copy: Food) {
    await repos.db.transaction('rw', repos.db.foods, async () => {
      const [current, other] = await Promise.all([
        repos.foods.get(primary.id),
        repos.foods.get(copy.id),
      ]);
      if (!current || !other || !findFoodDuplicate(current, [other])) return;
      await repos.foods.edit(current.id, {
        brand: current.brand || other.brand,
        manufacturer: current.manufacturer || other.manufacturer,
        barcode: current.barcode || other.barcode,
        category: current.category || other.category,
        favorite: current.favorite || other.favorite,
      });
    });
    setReviewed((ids) => [...ids, copy.id]);
    toast({ text: 'Заполнены недостающие сведения' });
  }
  const unit = (f: Food) => f.portion?.label ?? (f.unit || 'г');
  const step = (f: Food) => (f.portion || f.unit ? 1 : 10);
  function makeItem(f: Food, count: number) {
    if (f.portion) return portionItem(f, f.portion, count);
    const serving = f.unit ? f.servings.find((s) => s.label === f.unit) : undefined;
    const item = itemFromFood(f, count * (serving?.grams ?? 1));
    if (serving) item.quantity = { count, unit: serving.label, gramsPerUnit: serving.grams };
    return item;
  }
  const selection = (foods ?? []).flatMap((f) => {
    const count = basket[f.id];
    return count && count > 0 && count < 10000 ? [makeItem(f, count)] : [];
  });
  const totals = sumNutrients(selection.map((i) => i.nutrients));
  async function logSelection() {
    if (submitting.current || selection.length === 0) return;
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
      {foods === undefined && <Loading />}
      {foods && foods.length > 0 && (
        <div className={styles.actions}>
          <LinkButton to={`/foods/new${target.qs}`}>{ru.foods.new}</LinkButton>
        </div>
      )}
      {foods && foods.length === 0 && (
        <EmptyState
          kind="foods"
          text={ru.foods.empty}
          action={{ label: ru.foods.new, to: '/foods/new' }}
        />
      )}
      {!!foods?.length && (
        <Card>
          <TextField label="Поиск по моим продуктам" value={query} onChange={setQuery} />
          <Row>
            <label>
              Сортировка{' '}
              <select
                className={styles.input}
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="name">По названию</option>
                <option value="recent">Недавние</option>
                <option value="frequent">Частые</option>
                <option value="favorite">Избранное</option>
              </select>
            </label>
            <label>
              Категория{' '}
              <select
                className={styles.input}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Все</option>
                {[...new Set(foods.flatMap((f) => (f.category ? [f.category] : [])))]
                  .sort()
                  .map((c) => (
                    <option key={c}>{c}</option>
                  ))}
              </select>
            </label>
          </Row>
        </Card>
      )}
      {!!foods?.length && visible.length === 0 && (
        <p className={styles.muted}>Продукты не найдены</p>
      )}
      {!!duplicates.length && (
        <details className={styles.details}>
          <summary>Похожие продукты ({duplicates.length})</summary>
          {duplicates.map(([primary, copy]) => (
            <div key={copy.id} className={styles.catalogCard}>
              <p>
                <Link to={`/foods/${primary.id}/edit`}>{primary.name}</Link>
                {' и '}
                <Link to={`/foods/${copy.id}/edit`}>{copy.name}</Link>
              </p>
              <p className={styles.muted}>
                Объединение заполнит пустые сведения в первой карточке. Обе карточки и записи
                дневника сохранятся.
              </p>
              <Button variant="secondary" onClick={() => void mergeMissing(primary, copy)}>
                Объединить сведения
              </Button>
            </div>
          ))}
        </details>
      )}
      {!!selection.length && (
        <div className={styles.catalogBasket}>
          <strong>
            Выбрано {selection.length} · {formatKcal(totals.kcal)} ккал
          </strong>
          <details>
            <summary>Порции и приём пищи</summary>
            <ul>
              {selection.map((i) => (
                <li key={i.foodId}>
                  {i.name} · {amountLabel(i)}
                </li>
              ))}
            </ul>
            <p>
              Б {formatGrams(totals.protein)} · Ж {formatGrams(totals.fat)} · У{' '}
              {formatGrams(totals.carbs)}
            </p>
            <TextField label="Приём пищи" value={mealLabel} onChange={setMealLabel} />
          </details>
          {logError && <p role="alert">Не удалось добавить продукты. Попробуйте ещё раз.</p>}
          <Button block disabled={busy} onClick={() => void logSelection()}>
            Добавить выбранное
          </Button>
        </div>
      )}
      {!!visible.length && (
        <ul className={styles.list}>
          {visible.map((f) => {
            const n = f.portion?.nutrients ?? f.per100g;
            const origin = f.nutritionEvidence;
            const publisher =
              origin?.manufacturer ||
              (origin?.kind === 'retailer' ? 'Карточка товара' : 'Производитель');
            return (
              <li key={f.id} className={styles.foodCompact}>
                <Link className={styles.foodName} to={`/foods/${f.id}/edit`}>
                  {f.name}
                </Link>
                {f.manufacturer || f.brand ? <small>{f.manufacturer || f.brand}</small> : null}
                <small>
                  {f.portion
                    ? [
                        f.portion.label,
                        f.portion.grams && `${formatGrams(f.portion.grams)} г`,
                        f.portion.milliliters && `${formatGrams(f.portion.milliliters)} мл`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : '100 г'}
                  {' · '}
                  {n.kcal === undefined ? 'Калории неизвестны' : `${formatKcal(n.kcal)} ккал`}
                  {' · Б '}
                  {n.protein === undefined ? '—' : formatGrams(n.protein)}
                  {' · Ж '}
                  {n.fat === undefined ? '—' : formatGrams(n.fat)}
                  {' · У '}
                  {n.carbs === undefined ? '—' : formatGrams(n.carbs)}
                </small>
                <small>
                  {origin && /^https:\/\//i.test(origin.url) ? (
                    <a href={origin.url} target="_blank" rel="noreferrer">
                      {publisher}
                    </a>
                  ) : f.source === 'off' ? (
                    'Open Food Facts'
                  ) : f.source === 'ai_label' ? (
                    'Данные этикетки'
                  ) : (
                    'Личный каталог'
                  )}
                </small>
                <div className={styles.foodTools}>
                  <Button
                    variant="secondary"
                    aria-label={`Уменьшить: ${f.name}`}
                    disabled={!basket[f.id]}
                    onClick={() =>
                      setBasket((b) => ({ ...b, [f.id]: Math.max(0, (b[f.id] ?? 0) - step(f)) }))
                    }
                  >
                    −
                  </Button>
                  <div className={styles.foodCount}>
                    <NumberField
                      label="Количество"
                      ariaLabel={`Количество: ${f.name}`}
                      value={basket[f.id] ?? 0}
                      suffix={unit(f)}
                      onChange={(v) => setBasket((b) => ({ ...b, [f.id]: v }))}
                    />
                  </div>
                  <Button
                    variant="secondary"
                    aria-label={`Увеличить: ${f.name}`}
                    onClick={() =>
                      setBasket((b) => ({ ...b, [f.id]: Math.max(0, b[f.id] ?? 0) + step(f) }))
                    }
                  >
                    +
                  </Button>
                </div>
                <details>
                  <summary aria-label={`Действия: ${f.name}`}>Действия</summary>
                  <div className={styles.toolbar}>
                    <Button
                      variant="text"
                      aria-pressed={!!f.favorite}
                      onClick={() => void repos.foods.edit(f.id, { favorite: !f.favorite })}
                    >
                      {f.favorite ? 'Убрать из избранного' : 'В избранное'}
                    </Button>
                    <ShareItemButton source={{ kind: 'food', record: f }} />
                    <LinkButton variant="text" to={`/foods/${f.id}/edit`}>
                      Редактировать
                    </LinkButton>
                    <Button
                      variant="text"
                      aria-label={`${ru.common.delete}: ${f.name}`}
                      onClick={() => void removeFood(f)}
                    >
                      {ru.common.delete}
                    </Button>
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
