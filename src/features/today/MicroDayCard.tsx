import { useLiveQuery } from 'dexie-react-hooks';
import { ageOn } from '../../domain/dates';
import { formatGrams } from '../../domain/format';
import { closedMicros, richFoods } from '../../domain/microAdvice';
import { sumNutrients } from '../../domain/nutrients';
import type { Entry } from '../../domain/types';
import { useProfile } from '../../db/hooks';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { Card } from '../../ui/kit';
import styles from './today.module.css';

const t = ru.today.micro;
const MAX_ROWS = 4;

/**
 * After a vitamin or mineral supplement: which daily norms are already reached and which
 * everyday foods rich in them are better left out for the rest of the day. Shown only on a day
 * with a supplement (a product counted in pieces), so it does not clutter ordinary days.
 */
export function MicroDayCard({ date, entries }: { date: string; entries: Entry[] }) {
  const profile = useProfile();
  const foods = useLiveQuery(() => repos.foods.list(), []);
  if (!profile || !foods) return null;
  if (!entries.some((e) => e.items.some((i) => i.unit))) return null;
  const total = sumNutrients(entries.flatMap((e) => e.items.map((i) => i.nutrients)));
  const rows = closedMicros(total, profile.sex, ageOn(profile.birthDate, date)).slice(0, MAX_ROWS);
  if (rows.length === 0) return null;
  return (
    <Card title={t.title} tone="mint">
      {rows.map((r) => {
        const rich = richFoods(foods, r.def.key, 4);
        return (
          <div key={r.def.key} className={styles.topUpRow}>
            <span className={styles.topUpMain}>
              <span className={styles.topUpName}>
                {t.reached(r.def.name, Math.round(r.ratio * 100))}
                {r.overUl ? ` · ${t.overLimit(formatGrams(r.def.ul ?? 0), r.def.unit)}` : ''}
              </span>
              {rich.length > 0 && (
                <span className={styles.topUpBju}>
                  {t.avoid(rich.map((f) => f.name.toLowerCase()).join(', '))}
                </span>
              )}
            </span>
          </div>
        );
      })}
      <p className={styles.topUpHint}>{t.note}</p>
    </Card>
  );
}
