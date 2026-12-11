import { useRef, useState } from 'react';
import { formatGrams, formatKcal } from '../../domain/format';
import {
  atwaterKcal,
  emptyNutrients,
  isKcalInconsistent,
  scaleNutrients,
} from '../../domain/nutrients';
import type { Food, Nutrients, Serving } from '../../domain/types';
import { per100FromPortion } from '../../services/portions';
import { ru } from '../../i18n/ru';
import { isValidEan } from '../../domain/ean';
import { LABEL_MICRO_KEYS } from '../../ai/validators';
import { NUTRIENT_DEFS } from '../../domain/nutrientDefs';
import { COUNTED_IN_PIECES } from '../../domain/pieces';
import { formatRub, pricePer100g } from '../../domain/price';
import {
  Button,
  Card,
  Chips,
  Collapsible,
  Notice,
  NumberField,
  Row,
  Switch,
  TextField,
} from '../../ui/kit';
import styles from './foodForm.module.css';

const t = ru.foods;

export type FoodDraft = {
  name: string;
  brand?: string | undefined;
  barcode?: string | undefined;
  per100g: Partial<Nutrients>;
  portion?: Food['portion'];
  manufacturer?: string;
  category?: string;
  servings: Serving[];
  unit?: string | undefined;
  store?: string | undefined;
  price?: number | undefined;
  priceGrams?: number | undefined;
};

export type SavedFood = Pick<Food, 'name' | 'per100g' | 'servings'> & {
  portion?: Food['portion'];
  manufacturer?: string;
  category?: string;
  brand?: string;
  barcode?: string;
  unit?: string;
  store?: string;
  price?: number;
  priceGrams?: number;
};

/** What the price is for: 100 g, a kilo or a pack with its own weight. */
type PriceFor = '100' | '1000' | 'pack';
const PRICE_OPTIONS = [
  { value: '100', label: t.priceFor100 },
  { value: '1000', label: t.priceForKg },
  { value: 'pack', label: t.priceForPack },
] as const;

const OPTIONAL = ['fiber', 'sugar', 'satFat', 'salt'] as const;
const MICROS = NUTRIENT_DEFS.filter((d) => (LABEL_MICRO_KEYS as readonly string[]).includes(d.key));

/** Food editor. Returns a complete per-100 g record (kcal from Atwater when empty). */
export function FoodForm({
  initial,
  stores = [],
  onSave,
  saveLabel = t.save,
  extraActions,
  logger,
  allowPortion = false,
}: {
  initial: FoodDraft;
  /** Shops entered before, offered as quick choices. */
  stores?: string[];
  onSave: (d: SavedFood) => void | Promise<void>;
  saveLabel?: string;
  extraActions?: React.ReactNode;
  allowPortion?: boolean;
  /**
   * Adds a "how much did you eat" block: the portion is recalculated from the per-100 g values
   * as the grams change, and one button saves the food and logs it.
   */
  logger?: {
    onLog: (
      d: SavedFood,
      grams: number,
      opts?: { save: boolean; snapshot: Nutrients },
    ) => void | Promise<void>;
    both?: boolean;
  };
}) {
  const [name, setName] = useState(initial.name);
  const [brand, setBrand] = useState(initial.brand ?? '');
  const [barcode, setBarcode] = useState(initial.barcode ?? '');
  const [mode, setMode] = useState<'100' | 'portion'>(initial.portion ? 'portion' : '100');
  const [labelPer100, setLabelPer100] = useState(false);
  const [measure, setMeasure] = useState<'g' | 'ml' | 'piece' | 'serving'>(
    initial.portion?.kind ?? 'g',
  );
  const [size, setSize] = useState<number | null>(initial.portion?.grams ?? null);
  const [volume, setVolume] = useState<number | null>(initial.portion?.milliliters ?? null);
  const [label, setLabel] = useState(initial.portion?.label ?? '');
  const [manufacturer, setManufacturer] = useState(initial.manufacturer ?? '');
  const [category, setCategory] = useState(initial.category ?? '');
  const [n, setN] = useState<Partial<Record<string, number | null>>>({
    ...(initial.portion?.nutrients ?? initial.per100g),
  });
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const drafts = useRef<Partial<Record<'100' | 'portion', typeof n>>>({});
  const [servings, setServings] = useState<{ label: string; grams: number | null }[]>(
    initial.servings,
  );
  const [grams, setGrams] = useState<number | null>(initial.portion?.grams ?? 100);
  // Counted in pieces (tablets, capsules): the amount eaten is a number of pieces.
  const [byPiece, setByPiece] = useState(!!initial.unit);
  const [pieces, setPieces] = useState<number | null>(1);
  const [store, setStore] = useState(initial.store ?? '');
  const [price, setPrice] = useState<number | null>(initial.price ?? null);
  const [priceFor, setPriceFor] = useState<PriceFor>(
    initial.priceGrams === 100
      ? '100'
      : initial.priceGrams === 1000
        ? '1000'
        : initial.priceGrams
          ? 'pack'
          : '1000',
  );
  const [packGrams, setPackGrams] = useState<number | null>(
    initial.priceGrams && initial.priceGrams !== 100 && initial.priceGrams !== 1000
      ? initial.priceGrams
      : null,
  );
  const priceGrams = priceFor === 'pack' ? packGrams : Number(priceFor);
  const per100Price = pricePer100g(price ?? undefined, priceGrams ?? undefined);
  const priceNeedsGrams =
    price !== null && price > 0 && priceFor === 'pack' && !(packGrams && packGrams > 0);
  // The vitamins the label gave stay on top; the rest is folded away. The split is fixed at the
  // start, so a field does not jump away while it is being typed in.
  const [readMicros] = useState(() =>
    MICROS.filter((d) => typeof initial.per100g[d.key] === 'number'),
  );
  const otherMicros = MICROS.filter((d) => !readMicros.includes(d));
  const microRows = (list: typeof MICROS) =>
    Array.from({ length: Math.ceil(list.length / 2) }, (_, i) => list.slice(i * 2, i * 2 + 2)).map(
      (pair) => (
        <Row key={pair.map((d) => d.key).join()}>
          {pair.map((d) => (
            <NumberField
              key={d.key}
              label={d.name}
              suffix={d.unit}
              value={val(d.key)}
              onChange={set(d.key)}
            />
          ))}
        </Row>
      ),
    );
  const val = (k: string) => (typeof n[k] === 'number' ? (n[k] as number) : null);
  const set = (k: string) => (v: number | null) => setN((p) => ({ ...p, [k]: v }));

  const macros = { protein: val('protein') ?? 0, fat: val('fat') ?? 0, carbs: val('carbs') ?? 0 };
  const kcal = val('kcal') ?? atwaterKcal(macros);
  const entered: Nutrients = { ...macros, kcal };
  for (const [k, v] of Object.entries(n)) {
    if (typeof v === 'number' && !(k in entered)) entered[k] = v;
  }
  const actual = allowPortion && mode === 'portion';
  const mass = size !== null && Number.isFinite(size) && size > 0 ? size : undefined;
  const ml = volume !== null && Number.isFinite(volume) && volume > 0 ? volume : undefined;
  const canConvert = mass !== undefined && measure !== 'ml';
  const normalized =
    actual && !labelPer100 ? (canConvert ? per100FromPortion(entered, mass) : undefined) : entered;
  const portionNutrition =
    actual && labelPer100 && canConvert ? scaleNutrients(entered, mass) : entered;
  const per100g = normalized ?? emptyNutrients();
  const inconsistent = val('kcal') !== null && isKcalInconsistent(entered);
  function switchMode(next: '100' | 'portion') {
    if (next === mode) return;
    drafts.current[mode] = n;
    const portionMass =
      mass ?? (next === 'portion' && measure === 'g' && grams && grams > 0 ? grams : undefined);
    if (mode === 'portion' && labelPer100) {
      setLabelPer100(false);
    } else if (portionMass && measure !== 'ml') {
      if (!mass) setSize(portionMass);
      const multiplier = next === 'portion' ? portionMass / 100 : 100 / portionMass;
      setN((previous) =>
        Object.fromEntries(
          Object.entries(previous).map(([key, value]) => [
            key,
            typeof value === 'number' ? value * multiplier : value,
          ]),
        ),
      );
    } else setN(drafts.current[next] ?? {});
    setMode(next);
  }
  const portionLabel =
    measure === 'g'
      ? 'порция'
      : measure === 'ml'
        ? label.trim() || 'порция'
        : label.trim() || (measure === 'piece' ? 'шт.' : 'порция');
  const unitPortion: Food['portion'] = actual
    ? {
        kind: measure === 'g' ? 'serving' : measure,
        label: portionLabel,
        nutrients: portionNutrition,
        ...(mass === undefined || measure === 'ml' ? {} : { grams: mass }),
        ...(ml === undefined || measure === 'g' ? {} : { milliliters: ml }),
      }
    : undefined;
  // A serving needs grams. Without a name it is called "порция" (it used to be dropped silently);
  // a named serving without grams stops the saving and says so.
  const withGrams = servings.filter((s) => s.grams && s.grams > 0);
  const validServings: Serving[] = withGrams.map((s, i) => ({
    label: s.label.trim() || (i === 0 ? t.servingDefault : `${t.servingDefault} ${i + 1}`),
    grams: s.grams as number,
  }));
  const pieceServing = byPiece ? validServings[0] : undefined;
  const pieceLike = validServings.some((s) => COUNTED_IN_PIECES.test(s.label));
  // Vitamins are for supplements (what the label reader found, or tablets/capsules): not for food.
  const isSupplement = byPiece || pieceLike || readMicros.length > 0;
  const noGrams = servings.find((s) => s.label.trim() && !(s.grams && s.grams > 0));
  const nameOk = name.trim().length > 0;
  const amountsOk = Object.values(n).every((v) => v == null || (Number.isFinite(v) && v >= 0));
  const kcalOk = amountsOk && kcal >= 0 && (!normalized || normalized.kcal <= 900);
  const macrosOk = !normalized || normalized.protein + normalized.fat + normalized.carbs <= 100.5;
  const sizeOk =
    !actual ||
    (labelPer100 ? canConvert : measure === 'g' ? !!mass : measure === 'ml' ? !!ml : true);
  const valuesKnown =
    !actual || ['kcal', 'protein', 'fat', 'carbs'].every((key) => val(key) !== null);
  const valid =
    nameOk && kcalOk && macrosOk && sizeOk && valuesKnown && !noGrams && !priceNeedsGrams;
  /** What is missing, said under the disabled save button. */
  const problem = !nameOk
    ? t.needName
    : !valuesKnown
      ? 'Укажите калории и все три значения БЖУ для порции.'
      : !sizeOk
        ? labelPer100
          ? 'Для пересчёта с этикетки укажите вес порции в граммах.'
          : 'Укажите размер порции больше нуля.'
        : !kcalOk
          ? t.kcalRange
          : !macrosOk
            ? t.macrosRange
            : noGrams
              ? t.servingNeedsGrams(noGrams.label.trim())
              : priceNeedsGrams
                ? t.packNeedsGrams
                : null;
  const eatenGrams = actual
    ? (unitPortion?.grams ?? 0)
    : pieceServing
      ? (pieces ?? 0) * pieceServing.grams
      : (grams ?? 0);
  const portion = actual ? portionNutrition : scaleNutrients(per100g, eatenGrams);
  const gramsOk = actual
    ? sizeOk
    : pieceServing
      ? pieces !== null && pieces > 0 && pieces <= 1000
      : grams !== null && grams > 0 && grams < 5000;
  const code = barcode.trim();
  const record = () => ({
    name: name.trim(),
    per100g,
    servings: validServings,
    ...(unitPortion ? { portion: unitPortion } : {}),
    ...(manufacturer.trim() ? { manufacturer: manufacturer.trim() } : {}),
    ...(category.trim() ? { category: category.trim() } : {}),
    ...(brand.trim() ? { brand: brand.trim() } : {}),
    ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
    ...(byPiece && validServings[0] ? { unit: validServings[0].label } : {}),
    ...(store.trim() ? { store: store.trim() } : {}),
    ...(price !== null && price > 0 && priceGrams && priceGrams > 0 ? { price, priceGrams } : {}),
  });
  async function submit(action: 'save' | 'log' | 'both') {
    if (saving.current || !valid || (action !== 'save' && !gramsOk)) return;
    saving.current = true;
    setBusy(true);
    try {
      if (action === 'save') await onSave(record());
      else
        await logger?.onLog(record(), eatenGrams, { save: action === 'both', snapshot: portion });
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const codeSuspicious = [8, 12, 13].includes(code.length) && !isValidEan(code);

  return (
    <>
      <Card>
        <TextField label={t.name} value={name} onChange={setName} autoFocus={!initial.name} />
        <TextField label={t.brand} value={brand} onChange={setBrand} />
        {allowPortion && (
          <Row>
            <TextField label="Производитель" value={manufacturer} onChange={setManufacturer} />
            <TextField label="Категория" value={category} onChange={setCategory} />
          </Row>
        )}
        <TextField
          label={t.barcode}
          value={barcode}
          onChange={setBarcode}
          inputMode="numeric"
          {...(codeSuspicious ? { hint: t.barcodeCheck } : {})}
        />
      </Card>
      <Card title={t.buyTitle}>
        <TextField label={t.store} value={store} onChange={setStore} />
        {stores.length > 0 && (
          <Chips
            label={t.store}
            value={store.trim()}
            onChange={setStore}
            options={stores.slice(0, 6).map((s) => ({ value: s, label: s }))}
          />
        )}
        <NumberField label={t.price} suffix="₽" value={price} onChange={setPrice} />
        <Chips
          label={t.priceForLabel}
          value={priceFor}
          onChange={setPriceFor}
          options={PRICE_OPTIONS}
        />
        {priceFor === 'pack' && (
          <NumberField label={t.packGrams} suffix="г" value={packGrams} onChange={setPackGrams} />
        )}
        {per100Price !== null && (
          <p className={styles.portionMacros}>{t.pricePer100(formatRub(per100Price))}</p>
        )}
      </Card>
      <Card title={actual && !labelPer100 ? 'КБЖУ всей порции' : t.per100}>
        {allowPortion && (
          <>
            <Chips
              label="Основа расчёта"
              value={mode}
              onChange={switchMode}
              options={[
                { value: '100', label: 'На 100 г' },
                { value: 'portion', label: 'На мою порцию' },
              ]}
            />
            {actual && (
              <>
                <Chips
                  label="Единица порции"
                  value={measure}
                  onChange={setMeasure}
                  options={[
                    { value: 'g', label: 'Граммы' },
                    { value: 'ml', label: 'Миллилитры' },
                    { value: 'piece', label: 'Штуки' },
                    { value: 'serving', label: 'Своя порция' },
                  ]}
                />
                {measure !== 'g' && (
                  <TextField label="Название одной порции" value={label} onChange={setLabel} />
                )}
                {measure !== 'ml' && (
                  <NumberField
                    label={measure === 'g' ? 'Вес порции' : 'Вес одной единицы, если известен'}
                    suffix="г"
                    value={size}
                    onChange={setSize}
                  />
                )}
                {measure !== 'g' && (
                  <NumberField
                    label={measure === 'ml' ? 'Объём порции' : 'Объём одной единицы, если известен'}
                    suffix="мл"
                    value={volume}
                    onChange={setVolume}
                  />
                )}
                {(measure !== 'ml' || labelPer100) && (
                  <Switch
                    label="Цифры с этикетки на 100 г"
                    checked={labelPer100}
                    onChange={setLabelPer100}
                    hint={
                      labelPer100
                        ? 'Введите цифры с упаковки. Приложение пересчитает их на указанный вес.'
                        : 'Поля ниже относятся ко всей порции. Включите переключатель, если цифры указаны на 100 г.'
                    }
                  />
                )}
              </>
            )}
          </>
        )}
        <NumberField
          label={t.kcal}
          suffix={ru.units.kcal}
          value={val('kcal')}
          onChange={set('kcal')}
          hint={val('kcal') === null ? t.kcalFromMacros : undefined}
        />
        <Row>
          <NumberField
            label={t.protein}
            suffix="г"
            value={val('protein')}
            onChange={set('protein')}
          />
          <NumberField label={t.fat} suffix="г" value={val('fat')} onChange={set('fat')} />
          <NumberField label={t.carbs} suffix="г" value={val('carbs')} onChange={set('carbs')} />
        </Row>
        {actual && labelPer100 && canConvert && valuesKnown && (
          <p className={styles.portionMacros} aria-live="polite">
            {formatGrams(mass)} г · {formatKcal(portionNutrition.kcal)} ккал · Б{' '}
            {formatGrams(portionNutrition.protein)} · Ж {formatGrams(portionNutrition.fat)} · У{' '}
            {formatGrams(portionNutrition.carbs)}
          </p>
        )}
        {inconsistent && !isSupplement && (
          <Notice>{t.inconsistent(formatKcal(atwaterKcal(macros)))}</Notice>
        )}
        <Row>
          {OPTIONAL.slice(0, 2).map((k) => (
            <NumberField key={k} label={t[k]} suffix="г" value={val(k)} onChange={set(k)} />
          ))}
        </Row>
        <Row>
          {OPTIONAL.slice(2).map((k) => (
            <NumberField key={k} label={t[k]} suffix="г" value={val(k)} onChange={set(k)} />
          ))}
        </Row>
      </Card>
      {isSupplement && (
        <Card>
          <Collapsible title={t.microTitle} defaultOpen={readMicros.length > 0}>
            <p>{t.microHint}</p>
            {microRows(readMicros)}
            {otherMicros.length > 0 && (
              <Collapsible title={t.microMore(otherMicros.length)}>
                {microRows(otherMicros)}
              </Collapsible>
            )}
          </Collapsible>
        </Card>
      )}
      <Card title={t.servings}>
        {servings.map((s, i) => (
          <Row key={i}>
            <TextField
              label={t.servingLabel}
              value={s.label}
              onChange={(v) =>
                setServings(servings.map((x, j) => (j === i ? { ...x, label: v } : x)))
              }
            />
            <NumberField
              label={t.servingGrams}
              suffix="г"
              value={s.grams}
              onChange={(v) =>
                setServings(servings.map((x, j) => (j === i ? { ...x, grams: v } : x)))
              }
            />
          </Row>
        ))}
        <div className={styles.servingActions}>
          <Button
            variant="text"
            onClick={() => setServings([...servings, { label: '', grams: null }])}
          >
            {t.addServing}
          </Button>
          {servings.length > 0 && (
            <Button variant="text" onClick={() => setServings(servings.slice(0, -1))}>
              {t.removeServing}
            </Button>
          )}
        </div>
      </Card>
      {validServings.length > 0 && (byPiece || pieceLike) && (
        <Card>
          <Switch
            label={t.countInUnit(validServings[0]?.label ?? '')}
            checked={byPiece}
            onChange={setByPiece}
            hint={t.countHint}
          />
        </Card>
      )}
      {logger && (
        <Card title={t.eatenTitle}>
          {actual ? null : pieceServing ? (
            <NumberField
              label={t.eatenPieces(pieceServing.label)}
              suffix={pieceServing.label}
              value={pieces}
              onChange={setPieces}
            />
          ) : (
            <NumberField
              label={t.eatenGrams}
              suffix={ru.units.g}
              value={grams}
              onChange={setGrams}
            />
          )}
          {!actual && validServings.length > 0 && !pieceServing && (
            <Chips
              label={t.servings}
              value={grams}
              onChange={setGrams}
              options={validServings.map((s) => ({
                value: s.grams,
                label: `${s.label} · ${formatGrams(s.grams)}\u00A0${ru.units.g}`,
              }))}
            />
          )}
          <div className={styles.portion} aria-live="polite">
            <div className={styles.portionKcal}>
              {formatKcal(portion.kcal)}
              <small>{ru.units.kcal}</small>
            </div>
            <div className={styles.portionMacros}>
              {(
                [
                  [t.protein, portion.protein],
                  [t.fat, portion.fat],
                  [t.carbs, portion.carbs],
                ] as const
              ).map(([label, v]) => (
                <div key={label}>
                  <b>{`${formatGrams(v)}\u00A0${ru.units.g}`}</b>
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}
      <div className={styles.actions}>
        {logger && (
          <Button
            block
            disabled={busy || !valid || !gramsOk}
            hint={problem ?? (gramsOk ? null : t.needGrams)}
            onClick={() => void submit('log')}
          >
            {t.addToDiary}
          </Button>
        )}
        <Button
          block
          variant={logger ? 'secondary' : 'primary'}
          disabled={busy || !valid}
          hint={logger ? null : problem}
          onClick={() => void submit('save')}
        >
          {logger ? t.onlySave : saveLabel}
        </Button>
        {logger?.both && (
          <Button
            block
            variant="secondary"
            disabled={busy || !valid || !gramsOk}
            onClick={() => void submit('both')}
          >
            {t.saveAndLog}
          </Button>
        )}
        {extraActions}
      </div>
    </>
  );
}
