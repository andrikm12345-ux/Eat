import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { addDays } from '../../domain/dates';
import { frequentAround, timeToMinutes } from '../../domain/day';
import type { Food } from '../../domain/types';
import type { FoodDraft } from '../../domain/off';
import { formatKcal } from '../../domain/format';
import { cacheOffDraft, searchOff } from '../../services/off';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { Button, Chips, LinkButton } from '../../ui/kit';
import { Page } from '../../ui/Page';
import { hasGramNutrition } from '../../services/portions';
import { useAddTarget } from './addTarget';
import { useCatalog } from './catalog';
import { FoodRow } from './FoodRow';
import styles from './add.module.css';

const t = ru.search;
const MIN_ONLINE_CHARS = 3;
const ONLINE_DEBOUNCE_MS = 600;
/** Online results per query for this session (no repeated requests). */
const OFF_CACHE = new Map<string, FoodDraft[]>();

/** Fat filter: foods with at most this many grams of fat per 100 g (0 = filter is off). */
const FAT_LIMITS = [0, 1, 3] as const;
const FAT_OPTIONS = [
  { value: 0, label: t.fatAny },
  { value: 1, label: t.fatFree },
  { value: 3, label: t.fatLow },
] as const;
const MAX_FAT_LIST = 60;

/** Food picker. With `onPick` it works as an embedded chooser (e.g. "заменить на продукт"). */
export function FoodSearch({
  onPick,
  autoFocus = true,
  gramsOnly = false,
}: {
  onPick?: (f: Food) => void;
  autoFocus?: boolean;
  gramsOnly?: boolean;
}) {
  const { date, time, qs } = useAddTarget();
  const [q, setQ] = useState('');
  const [fatMax, setFatMax] = useState<number>(FAT_LIMITS[0]);
  const catalog = useCatalog();
  const recentEntries = useLiveQuery(() => repos.entries.inRange(addDays(date, -60), date), [date]);

  const byId = useMemo(() => new Map((catalog.foods ?? []).map((f) => [f.id, f])), [catalog.foods]);
  const frequent = useMemo(
    () =>
      frequentAround(recentEntries ?? [], timeToMinutes(time), { limit: 6 })
        .map((id) => byId.get(id))
        .filter((f): f is Food => !!f),
    [recentEntries, time, byId],
  );
  const recent = useMemo(
    () =>
      (catalog.foods ?? [])
        .filter((f) => f.lastUsedAt)
        .sort((a, b) => (b.lastUsedAt as string).localeCompare(a.lastUsedAt as string))
        .slice(0, 10),
    [catalog.foods],
  );
  const fatOk = (f: Food) => fatMax === 0 || (f.per100g.fat <= fatMax && f.per100g.kcal > 0);
  const results = q.trim() ? catalog.search(q, fatMax ? 300 : 50).filter(fatOk) : [];
  // No query with the filter on: the lean foods of the whole base, most protein first.
  const lean = useMemo(
    () =>
      fatMax === 0
        ? []
        : (catalog.foods ?? [])
            .filter((f) => f.per100g.fat <= fatMax && f.per100g.kcal > 0)
            .sort((a, b) => b.per100g.protein - a.per100g.protein || a.per100g.fat - b.per100g.fat)
            .slice(0, MAX_FAT_LIST),
    [catalog.foods, fatMax],
  );
  const [off, setOff] = useState<{
    q: string;
    state: 'busy' | 'ok' | 'offline' | 'error';
    drafts: FoodDraft[];
  } | null>(null);
  const navigate = useNavigate();

  // Online search runs by itself while typing (debounced); results are kept per query.
  const query = q.trim();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (query.length < MIN_ONLINE_CHARS) return;
    const cached = OFF_CACHE.get(query);
    let cancelled = false;
    const timer = setTimeout(
      async () => {
        if (cached) {
          if (!cancelled) setOff({ q: query, state: 'ok', drafts: cached });
          return;
        }
        setOff({ q: query, state: 'busy', drafts: [] });
        const res = await searchOff(query);
        if (cancelled) return;
        if (res.kind === 'ok') OFF_CACHE.set(query, res.drafts);
        setOff({ q: query, state: res.kind, drafts: res.kind === 'ok' ? res.drafts : [] });
      },
      cached ? 0 : ONLINE_DEBOUNCE_MS,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, tick]);
  const offNow = off && off.q === query && query.length >= MIN_ONLINE_CHARS ? off : null;

  async function pickOff(d: FoodDraft) {
    const food = await cacheOffDraft(repos, d);
    if (onPick) onPick(food);
    else navigate(link(food));
  }
  const link = (f: Food) => `/add/food/${f.id}${qs}`;
  const list = (foods: Food[]) => (
    <ul className={styles.list}>
      {foods
        .filter((f) => !gramsOnly || hasGramNutrition(f))
        .map((f) => (
          <FoodRow key={f.id} food={f} to={link(f)} {...(onPick ? { onPick } : {})} />
        ))}
    </ul>
  );

  return (
    <>
      <div className={styles.searchBox}>
        <input
          className={styles.input}
          type="search"
          placeholder={t.placeholder}
          aria-label={t.placeholder}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus={autoFocus}
          autoComplete="off"
          enterKeyHint="search"
        />
      </div>
      <Chips label={t.fatLabel} value={fatMax} options={FAT_OPTIONS} onChange={setFatMax} />
      {!onPick && (
        <div className={styles.actions}>
          <LinkButton to={`/foods/new${qs}&log=1`} variant="secondary">
            {t.createFood}
          </LinkButton>
          <LinkButton to={`/add/quick${qs}`} variant="secondary">
            {t.quick}
          </LinkButton>
        </div>
      )}
      {q.trim() ? (
        <>
          {results.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>{t.results}</h2>
              {list(results)}
            </>
          )}
          {results.length === 0 &&
            offNow?.state !== 'busy' &&
            !(offNow?.state === 'ok' && offNow.drafts.length > 0) && (
              <p className={styles.muted}>{t.nothing}</p>
            )}
          {offNow?.state === 'busy' && <p className={styles.muted}>{t.searchingOff}</p>}
          {offNow?.state === 'offline' && <p className={styles.muted}>{t.offOffline}</p>}
          {(offNow?.state === 'error' || offNow?.state === 'offline') && (
            <Button variant="secondary" block onClick={() => setTick((n) => n + 1)}>
              {t.retry}
            </Button>
          )}
          {offNow?.state === 'error' && <p className={styles.muted}>{t.offError}</p>}
          {offNow?.state === 'ok' && offNow.drafts.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>{t.offResults}</h2>
              {
                <>
                  <ul className={styles.list}>
                    {offNow.drafts.map((d, i) => (
                      <li key={`${d.barcode ?? ''}-${i}`} className={styles.row}>
                        <button
                          type="button"
                          className={styles.rowLink}
                          onClick={() => void pickOff(d)}
                        >
                          <span className={styles.rowMain}>
                            <span className={styles.rowName}>
                              {d.name}
                              {d.brand ? ` · ${d.brand}` : ''}
                            </span>
                            <span className={styles.rowSub}>
                              {t.per100(formatKcal(d.per100g.kcal))}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className={styles.muted}>{t.offUnverified}</p>
                </>
              }
            </>
          )}
        </>
      ) : fatMax > 0 ? (
        <>
          <h2 className={styles.sectionTitle}>{fatMax === 1 ? t.fatFreeTitle : t.fatLowTitle}</h2>
          {lean.length > 0 ? list(lean) : <p className={styles.muted}>{t.nothing}</p>}
          <p className={styles.muted}>{t.fatHint}</p>
        </>
      ) : (
        <>
          {frequent.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>{t.frequent}</h2>
              {list(frequent)}
            </>
          )}
          {recent.length > 0 && (
            <>
              <h2 className={styles.sectionTitle}>{t.recent}</h2>
              {list(recent)}
            </>
          )}
        </>
      )}
    </>
  );
}

export default function SearchPage() {
  return (
    <Page title={t.title}>
      <FoodSearch />
    </Page>
  );
}
