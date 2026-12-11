import { useState } from 'react';
import { android } from '../../services/android';
import { ru } from '../../i18n/ru';
import { forceUpdate } from '../../pwa/forceUpdate';
import { Button, Card, Notice } from '../../ui/kit';
import { Page } from '../../ui/Page';
import styles from '../add/add.module.css';

const t = ru.about;

export default function AboutPage() {
  const [offline, setOffline] = useState(false);
  return (
    <Page title={t.title}>
      <Card>
        <img src="/icons/caloriq.svg" width="64" height="64" alt="" />
        <h2>CaloriQ</h2>
        <p className={styles.muted}>{t.version(__APP_RELEASE__)}</p>
        <p>Дневник питания, веса и активности. Записывайте еду вручную или с помощью ИИ.</p>
        {offline && <Notice>{t.updateOffline}</Notice>}
        <Button
          block
          variant="secondary"
          onClick={() => {
            if (android) return android.checkForUpdates();
            if (!navigator.onLine) return setOffline(true);
            setOffline(false);
            void forceUpdate();
          }}
        >
          {android ? t.androidCheckUpdate : t.updateGo}
        </Button>
      </Card>
      <Card title="Источники данных">
        <ul>
          <li>USDA FoodData Central (SR Legacy) · общественное достояние</li>
          <li>Open Food Facts · ODbL, поиск по штрихкоду</li>
          <li>Личный каталог, данные с этикеток и справочные значения</li>
          <li>Tavily · поиск публичных карточек магазинов и производителей</li>
        </ul>
        <p className={styles.muted}>
          Подтверждённый адрес карточки указан рядом с пищевой ценностью.
        </p>
      </Card>
      {!android && (
        <details className={styles.details}>
          <summary>{t.install}</summary>
          <p>{t.iphone}</p>
          <p>{t.android}</p>
        </details>
      )}
    </Page>
  );
}
