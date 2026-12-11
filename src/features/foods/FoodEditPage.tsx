import { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { repos } from '../../db/repos';
import { findFoodDuplicate, foodIdentity } from '../../domain/foodDuplicates';
import type { Food } from '../../domain/types';
import { scaleNutrients } from '../../domain/nutrients';
import { ru } from '../../i18n/ru';
import { toast, useUi } from '../../state/ui';
import { DateField, TimeField } from '../../ui/DateTimeFields';
import { defaultPortion, portionItem } from '../../services/portions';
import { Button, Card, Row, TextField } from '../../ui/kit';
import { Page } from '../../ui/Page';
import { addQs, useAddTarget } from '../add/addTarget';
import { FoodForm, type FoodDraft } from './FoodForm';
import { Loading } from '../../ui/states';
import { knownStores } from '../../domain/price';

const t = ru.foods;
const mealsLabel = (label: string) => label.trim() || undefined;

/** /foods/new (optionally `?log=1&barcode=…`) and /foods/:id/edit */
export default function FoodEditPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const setDay = useUi((state) => state.setDate);
  const target = useAddTarget();
  const food = useLiveQuery(async () => (id ? ((await repos.foods.get(id)) ?? null) : null), [id]);
  const entryId = params.get('entry');
  const itemIndex = Number(params.get('item') ?? '0');
  const entryItem = useLiveQuery(
    async () => (entryId ? ((await repos.entries.get(entryId))?.items[itemIndex] ?? null) : null),
    [entryId, itemIndex],
  );
  const log = params.get('log') === '1';
  const manual = params.get('manual') === '1';
  const [date, setDate] = useState(target.date);
  const [time, setTime] = useState(target.time);
  const [mealLabel, setMealLabel] = useState('');
  const confirmedDuplicate = useRef('');
  const [duplicate, setDuplicate] = useState<Food | undefined>();
  async function acceptNew(draft: FoodDraft) {
    const signature = [foodIdentity(draft), draft.barcode].join('|');
    const same = findFoodDuplicate(
      draft,
      (await repos.foods.list()).filter((f) => f.source !== 'base'),
    );
    if (same && confirmedDuplicate.current !== signature) {
      confirmedDuplicate.current = signature;
      setDuplicate(same);
      return false;
    }
    return true;
  }
  const stores = useLiveQuery(async () => knownStores(await repos.foods.list()), []) ?? [];

  if ((id && food === undefined) || (entryId && entryItem === undefined))
    return (
      <Page title={t.edit}>
        <Loading />
      </Page>
    );

  const entryUnitGrams = entryItem?.quantity ? entryItem.quantity.gramsPerUnit : entryItem?.grams;
  const initial: FoodDraft = food
    ? {
        name: food.name,
        brand: food.brand,
        barcode: food.barcode,
        per100g: food.per100g,
        portion: defaultPortion(food),
        preferGrams: food.preferGrams,
        manufacturer: food.manufacturer,
        category: food.category,
        servings: food.servings,
        unit: food.unit,
        store: food.store,
        price: food.price,
        priceGrams: food.priceGrams,
      }
    : {
        name: entryItem?.name ?? params.get('name') ?? '',
        barcode: params.get('barcode') ?? undefined,
        per100g: {},
        servings: [],
        ...(entryItem && (entryItem.quantity || entryItem.grams > 0)
          ? {
              portion: {
                kind: entryItem.quantity?.unit.match(/^шт\.?$/)
                  ? ('piece' as const)
                  : entryItem.quantity?.unit === 'мл'
                    ? ('ml' as const)
                    : ('serving' as const),
                label: entryItem.quantity?.unit ?? 'порция',
                ...(entryItem.quantity?.estimatedGrams ? { estimatedGrams: true as const } : {}),
                ...(entryUnitGrams && entryUnitGrams > 0 ? { grams: entryUnitGrams } : {}),
                ...(entryItem.quantity?.millilitersPerUnit
                  ? { milliliters: entryItem.quantity.millilitersPerUnit }
                  : {}),
                nutrients:
                  entryItem.quantity && entryItem.quantity.count > 0
                    ? scaleNutrients(entryItem.nutrients, 100 / entryItem.quantity.count)
                    : entryItem.nutrients,
              },
            }
          : {}),
      };

  return (
    <Page title={food ? t.edit : manual ? 'Ручной ввод' : t.new}>
      {manual && (
        <Card>
          <Row>
            <DateField label={ru.today.date} value={date} onChange={setDate} />
            <TimeField label={ru.today.time} value={time} onChange={setTime} />
          </Row>
          <TextField label="Приём пищи" value={mealLabel} onChange={setMealLabel} />
        </Card>
      )}
      {duplicate && (
        <p role="status">
          В каталоге уже есть <Link to={`/foods/${duplicate.id}/edit`}>{duplicate.name}</Link>.
          Повторное нажатие сохранит отдельную карточку.
        </p>
      )}
      <FoodForm
        key={food?.id ?? 'new'}
        initial={initial}
        stores={stores}
        startInPieces={params.get('measure') === 'piece'}
        allowPortion
        logger={
          manual
            ? {
                both: true,
                onLog: async (draft, grams, options) => {
                  if (!options) return;
                  if (options.save && !(await acceptNew(draft))) return;
                  await repos.db.transaction('rw', repos.db.foods, repos.db.entries, async () => {
                    const created = options?.save
                      ? await repos.foods.add({ ...draft, source: 'user', verified: true })
                      : undefined;
                    const { foodId: temporary, ...snapshot } = draft.portion
                      ? portionItem(
                          { id: created?.id ?? '', name: draft.name },
                          draft.portion,
                          options.count ?? 1,
                        )
                      : {
                          foodId: created?.id,
                          name: draft.name,
                          grams,
                          nutrients: options.snapshot,
                        };
                    await repos.entries.add({
                      date,
                      time,
                      mealLabel: mealsLabel(mealLabel),
                      source: 'manual',
                      items: [{ ...snapshot, ...(temporary ? { foodId: temporary } : {}) }],
                    });
                    if (created) await repos.foods.markUsed(created.id, grams);
                  });
                  setDay(date);
                  navigate('/');
                },
              }
            : undefined
        }
        saveLabel={log ? t.saveAndLog : t.save}
        extraActions={
          food ? (
            <Button
              variant="danger"
              onClick={async () => {
                await repos.foods.softDelete(food.id);
                toast({
                  text: t.deleted,
                  action: { label: ru.common.undo, run: () => repos.foods.restore(food.id) },
                });
                navigate('/foods', { replace: true });
              }}
            >
              {ru.common.delete}
            </Button>
          ) : undefined
        }
        onSave={async (d) => {
          if (food) {
            await repos.foods.edit(food.id, {
              ...d,
              brand: d.brand,
              barcode: d.barcode,
              unit: d.unit,
              portion: d.portion,
              preferGrams: d.preferGrams,
              manufacturer: d.manufacturer,
              category: d.category,
              store: d.store,
              price: d.price,
              priceGrams: d.priceGrams,
              verified: true,
              nutritionEvidence:
                d.name === food.name &&
                d.brand === food.brand &&
                d.barcode === food.barcode &&
                d.manufacturer === food.manufacturer &&
                JSON.stringify(d.per100g) === JSON.stringify(food.per100g) &&
                JSON.stringify(d.portion) === JSON.stringify(food.portion)
                  ? food.nutritionEvidence
                  : undefined,
            });
            toast({ text: t.saved });
            navigate(-1);
            return;
          }
          if (!(await acceptNew(d))) return;
          const created = await repos.foods.add({ ...d, source: 'user', verified: true });
          toast({ text: t.saved });
          navigate(log ? `/add/food/${created.id}${addQs(target.date, target.time)}` : '/foods', {
            replace: true,
          });
        }}
      />
    </Page>
  );
}
