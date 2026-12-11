import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { toLocalDate } from '../../domain/dates';
import { amountLabel } from '../../services/portions';
import { entryTitle, groupStacks, minutesToTime, timeToMinutes } from '../../domain/day';
import { formatGrams, formatKcal } from '../../domain/format';
import { sumNutrients } from '../../domain/nutrients';
import type { Entry, LocalDate } from '../../domain/types';
import { ru } from '../../i18n/ru';
import { useUi } from '../../state/ui';
import { useSwipe } from '../../ui/useSwipe';
import { EntryActions } from './EntryActions';
import { deleteWithUndo, repeatWithUndo } from './entryOps';
import { useLeaving } from './useLeaving';
import styles from './today.module.css';

const t = ru.today;
const DAY_START = 6 * 60;
const DAY_END = 24 * 60 - 1;

const macroLine = (n: Entry['totals']) =>
  `Б ${formatGrams(n.protein)} · Ж ${formatGrams(n.fat)} · У ${formatGrams(n.carbs)}`;

export function DayFlow({ date, entries }: { date: LocalDate; entries: Entry[] }) {
  const [menu, setMenu] = useState<Entry | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const openAdd = useUi((s) => s.openAdd);
  const { list, leaving, isFresh } = useLeaving(entries);
  const stacks = groupStacks(list);

  const parts: React.ReactNode[] = [];
  let cursor = Math.min(
    DAY_START,
    stacks[0] ? timeToMinutes((stacks[0][0] as Entry).time) - 30 : DAY_START,
  );
  // "Now" in minutes, on today's flow only: a "+" in the gap that contains it adds at this time.
  const now = new Date();
  const nowMin = date === toLocalDate(now) ? now.getHours() * 60 + now.getMinutes() : null;
  const gap = (from: number, to: number, key: string) => {
    if (to - from < 5) return;
    const height = Math.max(26, Math.min(34, (to - from) * 0.1));
    const empty = stacks.length === 0;
    const hereNow = nowMin !== null && nowMin >= from && nowMin <= to;
    const nowTime = nowMin !== null ? minutesToTime(Math.round(nowMin / 5) * 5) : undefined;
    const onClick = (ev: MouseEvent<HTMLButtonElement>) => {
      // An empty day or the gap with the current moment: add right now, like the big "+".
      if (empty && !hereNow) return openAdd();
      if (hereNow && nowTime) return openAdd(nowTime);
      const rect = ev.currentTarget.getBoundingClientRect();
      const ratio = rect.height ? (ev.clientY - rect.top) / rect.height : 0.5;
      const m = Math.round((from + Math.min(1, Math.max(0, ratio)) * (to - from)) / 5) * 5;
      openAdd(minutesToTime(m));
    };
    parts.push(
      <button
        key={key}
        type="button"
        className={styles.gap}
        style={{ height }}
        onClick={onClick}
        aria-label={
          empty && !hereNow
            ? ru.add.fab
            : hereNow && nowTime
              ? t.addAt(nowTime)
              : t.addAt(minutesToTime(Math.round((from + to) / 2 / 5) * 5))
        }
      />,
    );
  };

  stacks.forEach((stack, i) => {
    const first = stack[0] as Entry;
    const last = stack[stack.length - 1] as Entry;
    gap(cursor, timeToMinutes(first.time), `g${i}`);
    const id = first.id;
    const expanded = open.has(id) || stack.length === 1;
    parts.push(
      <div key={id} className={styles.stack} data-entry={id}>
        <span className={styles.stackTime}>{first.time}</span>
        <span className={styles.dot} aria-hidden="true" />
        {expanded ? (
          <>
            {stack.map((e) => (
              <EntryRow
                key={e.id}
                entry={e}
                onMenu={() => setMenu(e)}
                leaving={leaving.has(e.id)}
                fresh={isFresh(e.id)}
              />
            ))}
            {stack.length > 1 && (
              <button type="button" className={styles.collapse} onClick={() => toggle(id)}>
                {t.collapse}
              </button>
            )}
          </>
        ) : (
          // A row that is only leaving (a ghost) neither counts nor adds its calories.
          (() => {
            const live = stack.filter((e) => !leaving.has(e.id));
            return live.length ? <StackRow stack={live} onOpen={() => toggle(id)} /> : null;
          })()
        )}
      </div>,
    );
    cursor = timeToMinutes(last.time);
  });
  gap(cursor, DAY_END, 'gend');

  function toggle(id: string) {
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  // The list has its own scroll inside a box of limited height: many entries do not stretch the
  // card. Today opens at the latest entries; another day from its start.
  const scroller = useRef<HTMLDivElement>(null);
  const today = nowMin !== null;
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = today ? el.scrollHeight : 0;
  }, [today, date]);
  // Follow a new entry within the flow without scrolling its parent page.
  const freshId = list.find((e) => isFresh(e.id))?.id;
  useEffect(() => {
    const el = scroller.current;
    if (!freshId || !el) return;
    const row = el.querySelector(`[data-entry="${freshId}"], [data-row="${freshId}"]`);
    if (!row) return;
    const bounds = row.getBoundingClientRect();
    const top = el.getBoundingClientRect().top + el.clientTop;
    const bottom = top + el.clientHeight;
    if (bounds.top < top) el.scrollTop += bounds.top - top;
    else if (bounds.bottom > bottom) el.scrollTop += bounds.bottom - bottom;
  }, [freshId]);

  return (
    <>
      {entries.length === 0 && <p className={styles.empty}>{t.empty}</p>}
      <div className={styles.flowScroll} ref={scroller} data-testid="day-flow">
        <div className={styles.flow}>{parts}</div>
      </div>
      <EntryActions entry={menu} onClose={() => setMenu(null)} />
    </>
  );
}

function StackRow({ stack, onOpen }: { stack: Entry[]; onOpen: () => void }) {
  const totals = sumNutrients(stack.map((e) => e.totals));
  return (
    <div className={styles.rowWrap}>
      <div className={styles.row}>
        <button type="button" className={styles.rowMain} onClick={onOpen} aria-expanded={false}>
          <span className={styles.rowTitle}>{stack.map((e) => entryTitle(e, 30)).join(', ')}</span>
          <span className={styles.rowSub}>{macroLine(totals)}</span>
        </button>
        <button
          type="button"
          className={`${styles.count} ${styles.countBtn}`}
          onClick={onOpen}
          tabIndex={-1}
        >
          {t.stackCount(stack.length)}
        </button>
        <span className={styles.rowKcal}>
          {formatKcal(totals.kcal)}
          <span className={styles.rowKcalUnit}>{ru.units.kcal}</span>
        </span>
        <span className={styles.more} aria-hidden="true" />
      </div>
    </div>
  );
}

function EntryRow({
  entry,
  onMenu,
  leaving = false,
  fresh = false,
}: {
  entry: Entry;
  onMenu: () => void;
  leaving?: boolean;
  fresh?: boolean;
}) {
  const navigate = useNavigate();
  const sw = useSwipe({
    onLeft: () => void deleteWithUndo(entry),
    onRight: () => void repeatWithUndo(entry),
    onLongPress: onMenu,
  });
  return (
    <div
      className={`${styles.rowWrap} ${leaving ? styles.leaving : ''} ${fresh ? styles.fresh : ''}`}
      data-row={entry.id}
    >
      {sw.dx !== 0 && (
        <div className={styles.swipeBg} aria-hidden="true">
          <span>{t.repeatNow}</span>
          <span>{ru.common.delete}</span>
        </div>
      )}
      <div
        className={`${styles.row} ${sw.dragging ? styles.rowDragging : ''}`}
        style={{ transform: sw.dx ? `translateX(${sw.dx}px)` : undefined }}
        {...sw.handlers}
      >
        <button
          type="button"
          className={styles.rowMain}
          onClick={() => {
            if (!sw.consumeClick()) navigate(`/entry/${entry.id}`);
          }}
        >
          <span className={styles.rowTitle}>{entryTitle(entry)}</span>
          {/* The time is already on the timeline to the left: not repeated here. */}
          <span className={styles.rowSub}>
            {[...entry.items.map(amountLabel).filter(Boolean), macroLine(entry.totals)].join(' · ')}
          </span>
        </button>
        <span className={styles.rowKcal}>
          {formatKcal(entry.totals.kcal)}
          <span className={styles.rowKcalUnit}>{ru.units.kcal}</span>
        </span>
        <button type="button" className={styles.more} aria-label={t.actions} onClick={onMenu}>
          ⋯
        </button>
      </div>
    </div>
  );
}
