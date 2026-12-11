import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { repos } from '../../db/repos';
import { SETTINGS } from '../../db/settingsKeys';
import { ru } from '../../i18n/ru';
import { android, isAndroidApp } from '../../services/android';
import { buildRemindersIcs, shareOrDownload } from '../../services/ics';
import { toast } from '../../state/ui';
import { Button, Card, Notice, OptionList, Switch } from '../../ui/kit';
import { Page } from '../../ui/Page';
import styles from '../add/add.module.css';
import { TimeField } from '../../ui/DateTimeFields';
import { Loading } from '../../ui/states';

const t = ru.reminders;

function useSettings() {
  return useLiveQuery(async () => {
    const get = <K extends keyof typeof SETTINGS>(k: K) =>
      repos.settings.get(SETTINGS[k].key, SETTINGS[k].def as (typeof SETTINGS)[K]['def']);
    const [weighTime, measureWeekday, reviewWeekday, reviewTime, notify, badge, confetti, vibrate] =
      await Promise.all([
        get('weighTime'),
        get('measureWeekday'),
        get('reviewWeekday'),
        get('reviewTime'),
        get('notifyWhileOpen'),
        get('badgeMode'),
        get('confetti'),
        get('vibrate'),
      ]);
    return {
      weighTime,
      measureWeekday,
      reviewWeekday,
      reviewTime,
      notify,
      badge,
      confetti,
      vibrate,
    };
  }, []);
}

const set = (k: keyof typeof SETTINGS, v: unknown) => void repos.settings.set(SETTINGS[k].key, v);

export default function RemindersPage() {
  const s = useSettings();
  const [denied, setDenied] = useState(false);
  if (!s)
    return (
      <Page title={t.title}>
        <Loading />
      </Page>
    );
  const weekdaySelect = (id: string, label: string, value: number, key: keyof typeof SETTINGS) => (
    <div style={{ marginBottom: 'var(--sp-3)' }}>
      <label className={styles.muted} htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className={styles.input}
        value={value}
        onChange={(e) => set(key, Number(e.target.value))}
      >
        {ru.measure.weekdays.map((d, i) => (
          <option key={d} value={i}>
            {d}
          </option>
        ))}
      </select>
    </div>
  );
  const badgeSupported =
    typeof (navigator as Navigator & { setAppBadge?: unknown }).setAppBadge === 'function';
  const canNotify = isAndroidApp || 'Notification' in window;

  return (
    <Page title={t.title}>
      <Card title={t.calendarTitle}>
        <p className={styles.muted}>{t.calendarHint}</p>
        <TimeField label={t.weighTime} value={s.weighTime} onChange={(v) => set('weighTime', v)} />
        {weekdaySelect('m-day', t.measureDay, s.measureWeekday, 'measureWeekday')}
        {weekdaySelect('r-day', t.reviewDay, s.reviewWeekday, 'reviewWeekday')}
        <TimeField
          label={t.reviewTime}
          value={s.reviewTime}
          onChange={(v) => set('reviewTime', v)}
        />
        <Button
          block
          onClick={async () => {
            const saved = await shareOrDownload(
              'dnevnik-reminders.ics',
              'text/calendar',
              await buildRemindersIcs(repos),
            );
            if (saved !== 'cancelled') toast({ text: t.downloaded });
          }}
        >
          {t.saveCalendar}
        </Button>
      </Card>
      <Card title={t.notifyTitle}>
        {canNotify ? (
          <Switch
            label={t.notify}
            hint={isAndroidApp ? t.androidNotifyHint : t.notifyHint}
            checked={s.notify}
            onChange={async (v) => {
              if (v && android) android.allowNotifications();
              if (
                v &&
                !isAndroidApp &&
                'Notification' in window &&
                Notification.permission !== 'granted'
              ) {
                const p = await Notification.requestPermission();
                if (p !== 'granted') {
                  setDenied(p === 'denied');
                  return;
                }
              }
              setDenied(false);
              set('notifyWhileOpen', v);
            }}
          />
        ) : (
          <p className={styles.muted}>{t.notifyUnavailable}</p>
        )}
        {denied && <Notice>{t.notifyDenied}</Notice>}
      </Card>
      {!isAndroidApp && (
        <Card title={t.badgeTitle}>
          {!badgeSupported && <p className={styles.muted}>{t.badgeUnsupported}</p>}
          <OptionList
            label={t.badgeTitle}
            value={s.badge}
            onChange={(v) => set('badgeMode', v)}
            options={(['none', 'protein', 'weigh'] as const).map((v) => ({
              value: v,
              title: t.badge[v],
            }))}
          />
        </Card>
      )}
      <Card title={t.celebrate}>
        <Switch label={t.confetti} checked={s.confetti} onChange={(v) => set('confetti', v)} />
        <Switch label={t.vibrate} checked={s.vibrate} onChange={(v) => set('vibrate', v)} />
      </Card>
    </Page>
  );
}
