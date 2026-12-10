import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { newId } from '../../db/ids';
import { repos } from '../../db/repos';
import { toLocalTime } from '../../domain/dates';
import { formatGrams, formatKcal } from '../../domain/format';
import { toast, useUi } from '../../state/ui';
import { amountLabel } from '../../services/portions';
import {
  changePlan,
  dropMeal,
  eatPlanned,
  FAMILY_KEY,
  familyPortion,
  type FamilyMember,
  isMealLogged,
  macroSummary,
  planMeal,
  readPlan,
  type PlannedMeal,
} from '../../services/planner';
import { DateField, TimeField } from '../../ui/DateTimeFields';
import { Page } from '../../ui/Page';
import { Button, Card, NumberField, Row, TextField } from '../../ui/kit';
import styles from '../add/add.module.css';

export default function PlannerPage() {
  const selected = useUi((s) => s.date);
  const [date, setDate] = useState(selected);
  const [time, setTime] = useState(() => toLocalTime(new Date()));
  const [relative, setRelative] = useState('');
  const [relativeKcal, setRelativeKcal] = useState<number | null>(null);
  const family = useLiveQuery(() => repos.settings.get<FamilyMember[]>(FAMILY_KEY, []), []);
  const [food, setFood] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [logging, setLogging] = useState<PlannedMeal | null>(null);
  const busy = useRef(false);
  const [actualAmount, setActualAmount] = useState<number | null>(null);
  const plan = useLiveQuery(() => readPlan(repos, date), [date]);
  const catalog = useLiveQuery(async () => {
    const [foods, recipes] = await Promise.all([repos.foods.list(), repos.recipes.list()]);
    return { foods: foods.filter((f) => f.source !== 'base'), recipes };
  }, []);
  const product = catalog?.foods.find((f) => f.id === food);
  const recipe = catalog?.recipes.find((r) => r.id === food);
  async function add() {
    const choice = product ? { food: product } : recipe ? { recipe } : null;
    if (busy.current || !amount || amount <= 0 || !choice) return;
    busy.current = true;
    try {
      await planMeal(repos, date, time, choice, amount);
      setFood('');
      setAmount(null);
    } finally {
      busy.current = false;
    }
  }
  async function complete() {
    if (!logging || !actualAmount || actualAmount <= 0) return;
    await eatPlanned(repos, logging, actualAmount);
    setLogging(null);
    toast({ text: 'Фактическая порция в дневнике' });
  }
  return (
    <Page title="План питания">
      <DateField label="Дата рациона" value={date} onChange={setDate} />
      {plan && (
        <Card title="Цель и фактическое питание">
          {plan.target ? (
            <>
              <strong>
                {formatKcal(plan.actual.kcal)} / {formatKcal(plan.target.kcal)} ккал
              </strong>
              <p>{macroSummary(plan.actual, formatGrams)}</p>
              <p>
                Цель · {macroSummary(plan.target, formatGrams)} ·{' '}
                <Link to="/more/profile">Профиль</Link>
              </p>
              {plan.remaining && (
                <p>
                  {plan.remaining.kcal >= 0 ? 'До цели' : 'Сверх цели'}{' '}
                  {formatKcal(Math.abs(plan.remaining.kcal))} ккал
                </p>
              )}
            </>
          ) : (
            <p>
              <Link to="/more/profile">Настроить дневную цель</Link>
            </p>
          )}
        </Card>
      )}
      <Card title="Семейные порции">
        <details>
          <summary>Участники рациона</summary>
          <p>
            Укажите цель из дневника каждого человека. План использует её для расчёта порции и
            покупок.
          </p>
          {family?.map((person) => (
            <Row key={person.id}>
              <span>
                {person.name} · {formatKcal(person.diaryKcal)} ккал
              </span>
              <Button
                variant="text"
                onClick={() =>
                  void repos.settings.set(
                    FAMILY_KEY,
                    family.filter((p) => p.id !== person.id),
                  )
                }
              >
                Убрать
              </Button>
            </Row>
          ))}
          <TextField label="Имя" value={relative} onChange={setRelative} />
          <NumberField
            label="Цель из дневника"
            value={relativeKcal}
            onChange={setRelativeKcal}
            suffix="ккал"
          />
          <Button
            variant="secondary"
            disabled={!relative.trim() || !relativeKcal || relativeKcal <= 0}
            onClick={async () => {
              if (!relative.trim() || !relativeKcal || relativeKcal <= 0) return;
              const previous = await repos.settings.get<FamilyMember[]>(FAMILY_KEY, []);
              await repos.settings.set(FAMILY_KEY, [
                ...previous,
                { id: newId(), name: relative.trim(), diaryKcal: relativeKcal },
              ]);
              setRelative('');
              setRelativeKcal(null);
            }}
          >
            Добавить участника
          </Button>
        </details>
      </Card>
      <Card title="Добавить в план">
        <label>
          Продукт или рецепт
          <select
            className={styles.input}
            value={food}
            onChange={(e) => {
              setFood(e.target.value);
              setAmount(null);
            }}
          >
            <option value="">Выбрать</option>
            <optgroup label="Мои продукты">
              {catalog?.foods.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Рецепты">
              {catalog?.recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <Row>
          <NumberField
            label="Плановая порция"
            suffix={product?.portion?.label ?? 'г'}
            value={amount}
            onChange={setAmount}
          />
          <TimeField label="Время приёма пищи" value={time} onChange={setTime} />
        </Row>
        <Button disabled={!food || !amount || amount <= 0} onClick={() => void add()}>
          Запланировать
        </Button>
      </Card>
      {!!plan?.meals.length && (
        <Card title="Рацион">
          <p>
            {formatKcal(plan.planned.kcal)} ккал · {macroSummary(plan.planned, formatGrams)}
          </p>
          {plan.meals.map((meal) => (
            <div key={meal.id} className={styles.catalogCard}>
              <strong>
                {meal.time} · {meal.item.name}
              </strong>
              <p>
                {amountLabel(meal.item)} · {formatKcal(meal.item.nutrients.kcal)} ккал
              </p>
              {plan.familyPortions.map((person) => {
                const item = familyPortion(meal, person.factor);
                return (
                  <p key={person.id}>
                    {person.name} · {amountLabel(item)} · {formatKcal(item.nutrients.kcal)} ккал
                  </p>
                );
              })}
              {isMealLogged(meal, plan.consumed) ? (
                <span>В дневнике</span>
              ) : (
                <Row>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setLogging(meal);
                      setActualAmount(meal.item.quantity?.count ?? meal.item.grams);
                    }}
                  >
                    Съедено
                  </Button>
                  <Button variant="text" onClick={() => void dropMeal(repos, meal)}>
                    Убрать из плана
                  </Button>
                </Row>
              )}
              {logging?.id === meal.id && (
                <div>
                  <NumberField
                    label="Фактическая порция"
                    suffix={meal.item.quantity?.unit ?? 'г'}
                    value={actualAmount}
                    onChange={setActualAmount}
                  />
                  <Button
                    disabled={!actualAmount || actualAmount <= 0}
                    onClick={() => void complete()}
                  >
                    Записать в дневник
                  </Button>
                </div>
              )}
            </div>
          ))}
          {!!plan.factor && Math.abs(plan.factor - 1) >= 0.05 && (
            <>
              <p>Оставшиеся приёмы пищи можно пересчитать по текущей цели и записям дневника.</p>
              <Button
                variant="secondary"
                onClick={async () => {
                  const factor = plan.factor;
                  if (!factor) return;
                  for (const meal of plan.pending) await changePlan(repos, meal, factor);
                }}
              >
                Адаптировать оставшиеся порции
              </Button>
            </>
          )}
        </Card>
      )}
      {!!plan?.shopping.length && (
        <Card title="Список покупок">
          <ul>
            {plan.shopping.map((i) => (
              <li key={i.id}>
                {i.name}
                {i.grams > 0 ? ` · ${formatGrams(i.grams)} г` : ''}
                {i.cost !== undefined ? ` · ${formatKcal(i.cost)} ₽` : ''}
              </li>
            ))}
          </ul>
          <p>
            По известным ценам ·{' '}
            {formatKcal(plan.shopping.reduce((sum, i) => sum + (i.cost ?? 0), 0))} ₽
          </p>
        </Card>
      )}
    </Page>
  );
}
