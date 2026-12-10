import { useLiveQuery } from 'dexie-react-hooks';
import { useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { rescaleItem } from '../../domain/day';
import { formatGrams, formatKcal } from '../../domain/format';
import { sumNutrients } from '../../domain/nutrients';
import type { Entry, EntryItem } from '../../domain/types';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { amountLabel, rescaleQuantity } from '../../services/portions';
import { useAddTarget } from '../add/addTarget';
import { recalcFromFoods } from '../../services/entries';
import { toast } from '../../state/ui';
import { Button, Card, LinkButton, NumberField, Row, Stat, TextField } from '../../ui/kit';
import { Page } from '../../ui/Page';
import styles from '../add/add.module.css';
import { DateField, TimeField } from '../../ui/DateTimeFields';
import { Loading } from '../../ui/states';

const t = ru.entry;

export default function EntryPage() {
  const { id } = useParams();
  const entry = useLiveQuery(
    async () => (id ? ((await repos.entries.get(id)) ?? null) : null),
    [id],
  );
  if (entry === undefined)
    return (
      <Page title={t.title}>
        <Loading />
      </Page>
    );
  if (entry === null) return <Page title={t.title}>{t.notFound}</Page>;
  return <EntryEditor key={entry.updatedAt} entry={entry} />;
}

function EntryEditor({ entry }: { entry: Entry }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const repeat = params.get('repeat') === '1';
  const target = useAddTarget();
  const [items, setItems] = useState<EntryItem[]>(entry.items);
  const [date, setDate] = useState(repeat ? target.date : entry.date);
  const [time, setTime] = useState(repeat ? target.time : entry.time);
  const [label, setLabel] = useState(entry.mealLabel ?? '');
  const [note, setNote] = useState(entry.note ?? '');
  const totals = sumNutrients(items.map((i) => i.nutrients));
  const saving = useRef(false);
  const canRecalc = entry.items.some((i) => i.foodId);

  async function save() {
    if (saving.current || !items.length) return;
    saving.current = true;
    try {
      if (repeat) {
        await repos.entries.add({
          date,
          time,
          items,
          source: 'repeat',
          mealLabel: label.trim() || undefined,
          note: note.trim() || undefined,
        });
        toast({ text: ru.repeat.added });
        navigate('/');
        return;
      }
      await repos.entries.edit(entry.id, {
        items,
        date,
        time,
        mealLabel: label.trim() || undefined,
        note: note.trim() || undefined,
      });
      toast({ text: ru.goals.saved });
      navigate(-1);
    } finally {
      saving.current = false;
    }
  }

  async function remove() {
    await repos.entries.softDelete(entry.id);
    toast({
      text: ru.today.deleted,
      action: { label: ru.common.undo, run: () => repos.entries.restore(entry.id) },
    });
    navigate(-1);
  }

  return (
    <Page title={repeat ? 'Повторить с изменениями' : t.title}>
      <Card title={t.items}>
        {items.map((it, i) => (
          <div key={i}>
            <p style={{ margin: 'var(--sp-1) 0', fontWeight: 'var(--fw-semibold)' }}>{it.name}</p>
            <Row>
              {it.quantity ? (
                <NumberField
                  label={it.unit ? ru.portion.pieces : 'Количество'}
                  suffix={it.quantity.unit}
                  value={it.quantity.count}
                  onChange={(v) =>
                    v !== null &&
                    v > 0 &&
                    setItems(items.map((x, j) => (j === i ? rescaleQuantity(x, v) : x)))
                  }
                />
              ) : it.unit ? (
                <NumberField
                  label={ru.portion.pieces}
                  suffix={it.unit.label}
                  value={it.grams ? Math.round((it.grams / it.unit.grams) * 100) / 100 : null}
                  onChange={(v) =>
                    v !== null &&
                    v > 0 &&
                    setItems(
                      items.map((x, j) =>
                        j === i && x.unit ? rescaleItem(x, v * x.unit.grams) : x,
                      ),
                    )
                  }
                />
              ) : (
                <NumberField
                  label={ru.portion.grams}
                  suffix="г"
                  value={it.grams || null}
                  onChange={(v) =>
                    v !== null &&
                    v > 0 &&
                    setItems(items.map((x, j) => (j === i ? rescaleItem(x, v) : x)))
                  }
                />
              )}
              <div className={styles.muted} style={{ alignSelf: 'center' }}>
                {formatKcal(it.nutrients.kcal)} ккал · Б {formatGrams(it.nutrients.protein)} · Ж{' '}
                {formatGrams(it.nutrients.fat)} · У {formatGrams(it.nutrients.carbs)}
              </div>
            </Row>
            {it.quantity && <p className={styles.muted}>{amountLabel(it)}</p>}
            {!repeat && !it.foodId && it.grams > 0 && (
              <LinkButton variant="text" to={`/foods/new?entry=${entry.id}&item=${i}`}>
                В мои продукты
              </LinkButton>
            )}
            {items.length > 1 && (
              <Button variant="text" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                {t.removeItem}
              </Button>
            )}
          </div>
        ))}
        <Stat label={t.total} value={`${formatKcal(totals.kcal)} ${ru.units.kcal}`} />
      </Card>
      <Card>
        <TextField label={t.mealLabel} value={label} onChange={setLabel} />
        <Row>
          <DateField label={ru.today.date} value={date} onChange={setDate} />
          <TimeField label={ru.today.time} value={time} onChange={setTime} />
        </Row>
        <TextField label={t.note} value={note} onChange={setNote} />
      </Card>
      {!repeat && canRecalc && (
        <Button
          variant="text"
          block
          onClick={async () => {
            const n = await recalcFromFoods(repos, entry);
            toast({ text: t.recalcDone(n) });
          }}
        >
          {t.recalc}
        </Button>
      )}
      <Row>
        {!repeat && (
          <Button variant="danger" onClick={() => void remove()}>
            {ru.common.delete}
          </Button>
        )}
        <Button onClick={() => void save()} disabled={items.length === 0} hint={ru.hints.entry}>
          {ru.common.save}
        </Button>
      </Row>
    </Page>
  );
}
