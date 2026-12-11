import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router';
import { repos } from '../../db/repos';
import { addDays, formatDateRu, toLocalDate, toLocalTime, weekDays } from '../../domain/dates';
import { formatGrams, formatKcal } from '../../domain/format';
import { toast, useUi } from '../../state/ui';
import { amountLabel } from '../../services/portions';
import {
  addFamilyMember,
  changePlan,
  dropMeal,
  eatPlanned,
  familyPortion,
  isMealLogged,
  listFamilyMembers,
  macroSummary,
  planMeal,
  readPlan,
  removeFamilyMember,
  saveSuggestedMeals,
  suggestMeals,
  type PlannedMeal,
} from '../../services/planner';
import { DateField, TimeField } from '../../ui/DateTimeFields';
import { BottomSheet } from '../../ui/BottomSheet';
import { PlannerFoodPicker, type Choice } from './PlannerFoodPicker';
import { Page } from '../../ui/Page';
import { Button, Card, NumberField, Row, TextField } from '../../ui/kit';
import styles from '../add/add.module.css';

export default function PlannerPage() {
  const selected = useUi((s) => s.date);
  const [date, setDate] = useState(selected);
  const [time, setTime] = useState(() => toLocalTime(new Date()));
  const [relative, setRelative] = useState('');
  const [relativeKcal, setRelativeKcal] = useState<number | null>(null);
  const family = useLiveQuery(() => listFamilyMembers(repos), []);
  const [choice, setChoice] = useState<Choice>();
  const [section, setSection] = useState<
    'add' | 'picker' | 'settings' | 'shopping' | 'auto' | null
  >(null);
  const [week, setWeek] = useState(false);
  const [editing, setEditing] = useState<PlannedMeal | null>(null);
  const [logging, setLogging] = useState<PlannedMeal | null>(null);
  const [excluded, setExcluded] = useState<string | undefined>();
  const [error, setError] = useState(false);
  const close = useCallback(() => {
    setSection(null);
    setLogging(null);
    setEditing(null);
  }, []);
  const closePicker = useCallback(() => setSection(editing ? null : 'add'), [editing]);
  const preferences = useLiveQuery(() => repos.settings.get('plannerExclusions', ''), []);
  const exclusions = (excluded ?? preferences ?? '')
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const [amount, setAmount] = useState<number | null>(null);
  const busy = useRef(false);
  const [actualAmount, setActualAmount] = useState<number | null>(null);
  const plan = useLiveQuery(() => readPlan(repos, date), [date]);
  const catalog = useLiveQuery(async () => {
    const [foods, recipes] = await Promise.all([repos.foods.list(), repos.recipes.list()]);
    return { foods: foods.filter((f) => f.source !== 'base'), recipes };
  }, []);
  const product = choice && 'food' in choice ? choice.food : undefined;
  const days = weekDays(date);
  const weekPlan = useLiveQuery(
    async () =>
      week
        ? Promise.all(
            weekDays(date).map(async (day) => ({
              day,
              plan: await readPlan(repos, day),
            })),
          )
        : [],
    [week, days[0]],
  );
  const now = new Date();
  const today = toLocalDate(now);
  const suggestions =
    plan && catalog && date >= today
      ? suggestMeals(
          plan,
          catalog.foods,
          catalog.recipes,
          exclusions,
          date === today ? toLocalTime(now) : '',
        )
      : [];
  async function add() {
    if (busy.current || !amount || amount <= 0 || !choice) return;
    busy.current = true;
    try {
      await planMeal(repos, date, time, choice, amount, editing ?? undefined);
      setChoice(undefined);
      setAmount(null);
      close();
    } catch {
      setError(true);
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
      <div className={styles.toolbar}>
        <Button
          variant={!week ? 'primary' : 'secondary'}
          aria-pressed={!week}
          onClick={() => {
            setDate(today);
            setWeek(false);
          }}
        >
          Сегодня
        </Button>
        <Button
          variant={week ? 'primary' : 'secondary'}
          aria-pressed={week}
          onClick={() => setWeek(true)}
        >
          Неделя
        </Button>
        <Button variant="text" onClick={() => setSection('settings')}>
          Настройки
        </Button>
      </div>
      {week ? (
        <Card title="Рацион на неделю">
          <Row>
            <Button variant="text" onClick={() => setDate(addDays(date, -7))}>
              Предыдущая
            </Button>
            <Button variant="text" onClick={() => setDate(addDays(date, 7))}>
              Следующая
            </Button>
          </Row>
          {weekPlan?.map(({ day, plan: daily }) => (
            <div key={day} className={styles.catalogCard}>
              <Button
                variant="text"
                onClick={() => {
                  setDate(day);
                  setWeek(false);
                }}
              >
                {formatDateRu(day, 'EEEE, d MMMM')}
              </Button>
              <p>
                {daily.meals.length
                  ? daily.meals.map((meal) => meal.item.name).join(', ')
                  : 'День свободен'}
              </p>
              {!!daily.meals.length && <p>{formatKcal(daily.planned.kcal)} ккал</p>}
            </div>
          ))}
        </Card>
      ) : (
        <>
          <DateField label="Дата рациона" value={date} onChange={setDate} />
          <div className={styles.toolbar}>
            <Button
              onClick={() => {
                setError(false);
                setSection('auto');
              }}
            >
              Составить рацион
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setError(false);
                setSection('add');
              }}
            >
              Добавить блюдо
            </Button>
            <Button variant="text" onClick={() => setSection('shopping')}>
              Список покупок
            </Button>
          </div>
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
                    <div className={styles.toolbar}>
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setLogging(meal);
                          setActualAmount(meal.item.quantity?.count ?? meal.item.grams);
                        }}
                      >
                        Съедено
                      </Button>
                      <Button
                        variant="text"
                        onClick={() => {
                          setEditing(meal);
                          setActualAmount(meal.item.quantity?.count ?? meal.item.grams);
                        }}
                      >
                        Изменить
                      </Button>
                      <Button variant="text" onClick={() => void dropMeal(repos, meal)}>
                        Убрать из плана
                      </Button>
                    </div>
                  )}
                </div>
              ))}
              {!!plan.factor && Math.abs(plan.factor - 1) >= 0.05 && (
                <>
                  <p>
                    Оставшиеся приёмы пищи можно пересчитать по текущей цели и записям дневника.
                  </p>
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
          {plan && !plan.meals.length && <Card title="Рацион">На этот день блюд пока нет.</Card>}
        </>
      )}
      {section === 'settings' && (
        <BottomSheet open title="Настройки планировщика" onClose={close}>
          <TextField
            label="Исключить из подбора, через запятую"
            value={excluded ?? preferences ?? ''}
            onChange={setExcluded}
          />
          <p className={styles.muted}>
            Подбор проверяет названия и известные ингредиенты. При аллергии проверяйте полный
            состав.
          </p>
          <Button
            onClick={async () => {
              await repos.settings.set('plannerExclusions', excluded ?? preferences ?? '');
              setExcluded(undefined);
              close();
            }}
          >
            Сохранить предпочтения
          </Button>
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
                  <Button variant="text" onClick={() => void removeFamilyMember(repos, person.id)}>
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
                  await addFamilyMember(repos, relative.trim(), relativeKcal);
                  setRelative('');
                  setRelativeKcal(null);
                }}
              >
                Добавить участника
              </Button>
            </details>
          </Card>
        </BottomSheet>
      )}
      {section === 'add' && (
        <BottomSheet open title={editing ? 'Заменить блюдо' : 'Добавить блюдо'} onClose={close}>
          <Button variant="secondary" onClick={() => setSection('picker')}>
            {choice
              ? 'food' in choice
                ? choice.food.name
                : choice.recipe.name
              : 'Выбрать продукт или рецепт'}
          </Button>
          <Row>
            <NumberField
              label="Плановая порция"
              suffix={product?.portion?.label ?? 'г'}
              value={amount}
              onChange={setAmount}
            />
            <TimeField label="Время приёма пищи" value={time} onChange={setTime} />
          </Row>
          {error && <p role="alert">Не удалось сохранить блюдо. Попробуйте ещё раз.</p>}
          <Button block disabled={!choice || !amount || amount <= 0} onClick={() => void add()}>
            Запланировать
          </Button>
        </BottomSheet>
      )}
      {section === 'picker' && (
        <PlannerFoodPicker
          foods={catalog?.foods.filter((f) => f.source !== 'base') ?? []}
          recipes={catalog?.recipes ?? []}
          onClose={closePicker}
          onChoose={(picked) => {
            setChoice(picked);
            setAmount('food' in picked && picked.food.portion ? 1 : 100);
            setSection('add');
          }}
        />
      )}
      {section === 'auto' && (
        <BottomSheet open title="Составить рацион" onClose={close}>
          {suggestions.length ? (
            <>
              <p>Предложение из ваших продуктов и рецептов на свободные приёмы пищи.</p>
              <ul>
                {suggestions.map(({ time: at, choice: chosen, amount: size, kcal }) => (
                  <li key={at}>
                    {at} · {'food' in chosen ? chosen.food.name : chosen.recipe.name} ·{' '}
                    {formatGrams(size)}{' '}
                    {'food' in chosen ? (chosen.food.portion?.label ?? 'г') : 'г'} ·{' '}
                    {formatKcal(kcal)} ккал
                  </li>
                ))}
              </ul>
              {error && <p role="alert">Не удалось сохранить рацион. Попробуйте ещё раз.</p>}
              <Button
                block
                onClick={async () => {
                  if (busy.current) return;
                  busy.current = true;
                  try {
                    await saveSuggestedMeals(repos, date, suggestions);
                    close();
                  } catch {
                    setError(true);
                  } finally {
                    busy.current = false;
                  }
                }}
              >
                Добавить в план
              </Button>
            </>
          ) : (
            <p>
              Подбору нужны дневная цель, свободные приёмы пищи и подходящие продукты или рецепты.
            </p>
          )}
        </BottomSheet>
      )}
      {!section && (editing || logging) && (
        <BottomSheet
          open
          title={logging ? 'Отметить съеденное' : 'Изменить порцию'}
          onClose={close}
        >
          {editing && (
            <Button
              variant="text"
              onClick={() => {
                setTime(editing.time);
                setError(false);
                setChoice(undefined);
                setSection('picker');
              }}
            >
              Выбрать другое блюдо
            </Button>
          )}
          <NumberField
            label={logging ? 'Фактическая порция' : 'Плановая порция'}
            suffix={(editing ?? logging)?.item.quantity?.unit ?? 'г'}
            value={actualAmount}
            onChange={setActualAmount}
          />
          <Button
            disabled={!actualAmount || actualAmount <= 0}
            onClick={async () => {
              if (logging) return complete();
              if (!editing || !actualAmount) return;
              const original = editing.item.quantity?.count ?? editing.item.grams;
              await changePlan(repos, editing, actualAmount / original);
              close();
            }}
          >
            {logging ? 'Записать в дневник' : 'Сохранить порцию'}
          </Button>
        </BottomSheet>
      )}
      {section === 'shopping' && (
        <BottomSheet open title="Список покупок" onClose={close}>
          {plan?.shopping.length ? (
            <>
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
            </>
          ) : (
            <p>Покупок на выбранную дату пока нет.</p>
          )}
        </BottomSheet>
      )}
    </Page>
  );
}
