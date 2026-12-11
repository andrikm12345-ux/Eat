import { toLocalDate } from '../../domain/dates';
import { dayTotals } from '../../domain/day';
import { ru } from '../../i18n/ru';
import { useUi } from '../../state/ui';
import { Card } from '../../ui/kit';
import pageStyles from '../../ui/Page.module.css';
import { TrendCard } from '../weight/TrendCard';
import { Banners } from './Banners';
import { StreakRow } from './StreakRow';
import { exerciseBonus } from '../../domain/met';
import { ActivityCard } from './ActivityCard';
import { DayFlow } from './DayFlow';
import { DayHero } from './DayHero';
import { useDay } from './useDay';
import { MicroDayCard } from './MicroDayCard';
import { TopUpCard } from './TopUpCard';
import { WaterCard } from './WaterCard';
import styles from './today.module.css';

export default function TodayPage() {
  const date = useUi((s) => s.date);
  const today = toLocalDate(new Date());
  const day = useDay(date);
  const bonus = day
    ? exerciseBonus(
        day.mode,
        day.workouts.reduce((s, w) => s + (w.kcal ?? 0), 0),
      )
    : 0;
  // In 'half'/'full' modes workout calories are added to that day's goal.
  const goal = day?.goal ? { ...day.goal, kcal: day.goal.kcal + bonus } : null;
  return (
    <section className={`${pageStyles.page} stagger`} aria-label={ru.pages.today.title}>
      {day && (
        <>
          <DayHero
            date={day.date}
            entries={day.entries}
            totals={dayTotals(day.entries)}
            goal={goal}
          />
          <Banners />
          {day.entries.length === 0 && <StreakRow meta={day.meta} empty showStreak={false} />}
          <Card title={ru.today.flowTitle} tone="food">
            <DayFlow key={day.date} date={day.date} entries={day.entries} />
          </Card>
          <MicroDayCard date={day.date} entries={day.entries} />
          {goal && day.date === today && day.entries.length > 0 && (
            <TopUpCard today={today} totals={dayTotals(day.entries)} goal={goal} />
          )}
          <div className={styles.pair}>
            <TrendCard />
            <WaterCard meta={day.meta} goalMl={day.goal?.waterMl} />
          </div>
          <ActivityCard meta={day.meta} workouts={day.workouts} mode={day.mode} />
        </>
      )}
    </section>
  );
}
