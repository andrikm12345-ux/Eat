import { useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { formatGrams, formatKcal } from '../../domain/format';
import { microLines } from '../../domain/microLines';
import { isKcalInconsistent, scaleNutrients } from '../../domain/nutrients';
import type { Food } from '../../domain/types';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { defaultPortion, portionItem } from '../../services/portions';
import { logFood } from '../../services/entries';
import { toast, useUi } from '../../state/ui';
import { Button, Card, Chips, Collapsible, Notice, NumberField, Row, Stat } from '../../ui/kit';
import { Page } from '../../ui/Page';
import { useAddTarget } from './addTarget';
import styles from './add.module.css';
import { DateField, TimeField } from '../../ui/DateTimeFields';
import { Loading } from '../../ui/states';

const t = ru.portion;

export default function PortionPage() {
  const { id } = useParams();
  const food = useLiveQuery(async () => (id ? ((await repos.foods.get(id)) ?? null) : null), [id]);
  if (food === undefined)
    return (
      <Page title={t.title}>
        <Loading />
      </Page>
    );
  if (food === null) return <Page title={t.title}>{t.notFound}</Page>;
  const portion = defaultPortion(food);
  return <Portion food={portion ? { ...food, portion } : food} />;
}

function Portion({ food }: { food: Food }) {
  const target = useAddTarget();
  const navigate = useNavigate();
  const setDate = useUi((s) => s.setDate);
  // A product counted in pieces (tablets) is entered in pieces only.
  const pieceUnit =
    food.unit && food.servings.some((s) => s.label === food.unit) ? food.unit : null;
  const [unit, setUnit] = useState<string>(food.portion ? 'basis' : (pieceUnit ?? 'g'));
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [grams, setGrams] = useState<number | null>(
    food.lastGrams ?? food.servings[0]?.grams ?? 100,
  );
  const [count, setCount] = useState<number | null>(1);
  const [date, setD] = useState(target.date);
  const [time, setTime] = useState(target.time);
  const basis = unit === 'basis' ? food.portion : undefined;
  const serving = food.servings.find((s) => s.label === unit);
  const total = basis
    ? (basis.grams ?? 0) * (count ?? 0)
    : serving
      ? (count ?? 0) * serving.grams
      : (grams ?? 0);
  const n =
    basis && count && count > 0
      ? portionItem(food, basis, count).nutrients
      : scaleNutrients(food.per100g, total);
  const valid = basis
    ? !!count && count > 0 && count <= 1000
    : total > 0 && (pieceUnit ? (count ?? 0) <= 1000 : total < 5000);
  const micro = microLines(n);

  async function add() {
    if (!valid || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await logFood(
        repos,
        food,
        total,
        { date, time },
        'catalog',
        basis || serving ? (count ?? undefined) : undefined,
        basis ? undefined : serving,
      );
      setDate(date);
      toast({ text: t.added(food.name) });
      navigate('/');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  async function keepProduct() {
    const id = 'personal-' + food.id;
    await repos.db.transaction('rw', repos.db.foods, async () => {
      const existing = await repos.foods.get(id, { includeDeleted: true });
      if (existing?.deletedAt) await repos.foods.restore(id);
      else if (!existing)
        await repos.foods.add({
          id,
          name: food.name,
          brand: food.brand,
          barcode: food.barcode,
          per100g: food.per100g,
          servings: food.servings,
          portion: food.portion,
          preferGrams: food.preferGrams,
          unit: food.unit,
          source: 'user',
          verified: food.verified,
        });
    });
    toast({ text: 'Продукт сохранён в «Мои продукты»' });
  }

  return (
    <Page title={food.name}>
      {food.source === 'base' && (
        <Button variant="text" onClick={() => void keepProduct()}>
          Сохранить в «Мои продукты»
        </Button>
      )}
      {food.nutritionEvidence && (
        <p className={styles.muted}>
          <a href={food.nutritionEvidence.url} target="_blank" rel="noopener noreferrer">
            Карточка товара
          </a>{' '}
          · {new Date(food.nutritionEvidence.fetchedAt).toLocaleDateString('ru')}
        </p>
      )}
      {food.brand && <p className={styles.muted}>{food.brand}</p>}
      {isKcalInconsistent(basis?.nutrients ?? food.per100g) && (
        <Notice>{ru.search.inconsistent}</Notice>
      )}
      {(food.portion?.grams || (!food.portion && food.servings.length > 0 && !pieceUnit)) && (
        <Chips
          label={t.unit}
          value={unit}
          onChange={setUnit}
          options={[
            { value: 'g', label: t.gramsUnit },
            ...(food.portion ? [{ value: 'basis', label: food.portion.label }] : []),
            ...food.servings.map((s) => ({
              value: s.label,
              label: `${s.label} (${formatGrams(s.grams)} г)`,
            })),
          ]}
        />
      )}
      {basis || (pieceUnit && serving) ? (
        <div className={styles.stepper}>
          <button
            type="button"
            className={styles.stepBtn}
            aria-label={t.piecesMinus}
            onClick={() => setCount(Math.max(0, Math.round((count ?? 0) - 1)))}
          >
            −
          </button>
          <NumberField
            label={t.pieces}
            value={count}
            onChange={setCount}
            suffix={basis?.label ?? serving?.label}
            autoFocus
          />
          <button
            type="button"
            className={styles.stepBtn}
            aria-label={t.piecesPlus}
            onClick={() => setCount(Math.round((count ?? 0) + 1))}
          >
            +
          </button>
        </div>
      ) : serving ? (
        <NumberField label={t.count} value={count} onChange={setCount} suffix={serving.label} />
      ) : (
        <div className={styles.stepper}>
          <button
            type="button"
            className={styles.stepBtn}
            aria-label={t.minus}
            onClick={() => setGrams(Math.max(0, (grams ?? 0) - 10))}
          >
            −
          </button>
          <NumberField
            label={t.grams}
            value={grams}
            onChange={setGrams}
            suffix={t.gramsUnit}
            autoFocus
          />
          <button
            type="button"
            className={styles.stepBtn}
            aria-label={t.plus}
            onClick={() => setGrams((grams ?? 0) + 10)}
          >
            +
          </button>
        </div>
      )}
      <Card>
        <p className={styles.big}>
          {formatKcal(n.kcal)} {ru.units.kcal}
        </p>
        <Stat label={ru.foods.protein} value={`${formatGrams(n.protein)} г`} />
        <Stat label={ru.foods.fat} value={`${formatGrams(n.fat)} г`} />
        <Stat label={ru.foods.carbs} value={`${formatGrams(n.carbs)} г`} />
        {n.fiber !== undefined && (
          <Stat label={ru.foods.fiber} value={`${formatGrams(n.fiber)} г`} />
        )}
        {micro.length > 0 && (
          <Collapsible inline title={t.microToggle(micro.length)} defaultOpen={!!pieceUnit}>
            {micro.map((line) => (
              <p key={line} className={styles.muted} style={{ margin: 0 }}>
                {line}
              </p>
            ))}
          </Collapsible>
        )}
      </Card>
      <Row>
        <DateField label={ru.today.date} value={date} onChange={setD} />
        <TimeField label={ru.today.time} value={time} onChange={setTime} />
      </Row>
      <Button block onClick={() => void add()} disabled={!valid || busy} hint={ru.hints.grams}>
        {t.add}
      </Button>
    </Page>
  );
}
