import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { repos } from '../../db/repos';
import { SETTINGS } from '../../db/settingsKeys';
import { android, isAndroidApp } from '../../services/android';
import { ru } from '../../i18n/ru';
import { forceUpdate } from '../../pwa/forceUpdate';
import { isInstalledWebApp, webDevice } from '../../pwa/webDevice';
import { Button, Card, Notice, Switch } from '../../ui/kit';
import { Page } from '../../ui/Page';
import styles from '../add/add.module.css';

const t = ru.about;

export default function AboutPage() {
  const [offline, setOffline] = useState(false);
  const settings = SETTINGS.skyEffects;
  const effects = useLiveQuery(() => repos.settings.get(settings.key, settings.def), []);
  const device = isAndroidApp ? null : webDevice();
  const installHint =
    !device || isInstalledWebApp()
      ? null
      : device === 'ios'
        ? t.iphone
        : device === 'android'
          ? t.android
          : t.desktop;
  return (
    <Page title={t.title}>
      <Card>
        <img src="/icons/caloriq.svg" width="64" height="64" alt="" />
        <h2>{ru.appName}</h2>
        <p className={styles.muted}>{t.version(__APP_RELEASE__)}</p>
        <p>{t.text}</p>
        {offline && <Notice>{t.updateOffline}</Notice>}
        {isAndroidApp && !android && <Notice>{t.androidUpdateUnavailable}</Notice>}
        <p className={styles.muted}>{isAndroidApp ? t.androidUpdateHint : t.updateText}</p>
        <Button
          block
          variant="secondary"
          disabled={isAndroidApp && !android}
          onClick={() => {
            if (!navigator.onLine) return setOffline(true);
            setOffline(false);
            if (isAndroidApp) return android?.checkForUpdates();
            void forceUpdate();
          }}
        >
          {isAndroidApp ? t.androidCheckUpdate : t.updateGo}
        </Button>
      </Card>
      <Card title="Оформление">
        {effects !== undefined && (
          <Switch
            label="Сезонные эффекты"
            checked={effects}
            onChange={(checked) => void repos.settings.set(settings.key, checked)}
          />
        )}
      </Card>
      <Card title="Источники данных">
        <ul>
          <li>USDA FoodData Central (SR Legacy) · общественное достояние</li>
          <li>Open Food Facts · ODbL, поиск по штрихкоду</li>
          <li>Личный каталог, данные с этикеток и справочные значения</li>
        </ul>
        <p className={styles.muted}>
          Подтверждённый адрес карточки указан рядом с пищевой ценностью.
        </p>
      </Card>
      {installHint && (
        <details className={styles.details}>
          <summary>{t.install}</summary>
          <p>{installHint}</p>
        </details>
      )}
    </Page>
  );
}
