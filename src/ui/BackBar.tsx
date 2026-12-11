import { useSky } from './sky/useSky';
import { ru } from '../i18n/ru';
import { IconBack } from './icons';
import { usePageTitleStore } from './pageTitle';
import { useGoBack } from './useGoBack';
import styles from './BackBar.module.css';

/**
 * The top of every inner screen: a strip of the same sky as on the tabs, a round back button
 * and the screen's title (falls back to "Сегодня" without history).
 */
export function BackBar({ title: own, bleed = false }: { title?: string; bleed?: boolean } = {}) {
  const { style, tone } = useSky();
  const goBack = useGoBack();
  const stored = usePageTitleStore((s) => s.title);
  const title = own ?? stored;
  return (
    <div className={`${styles.bar} ${bleed ? styles.bleed : ''}`} data-sky={tone} style={style}>
      <div className={styles.row}>
        <button type="button" className={styles.back} aria-label={ru.common.back} onClick={goBack}>
          <IconBack />
        </button>
        {/* The real heading is on the page itself; this is its picture on the sky. */}
        <span className={styles.title} aria-hidden="true">
          {title}
        </span>
        <span className={styles.spacer} />
      </div>
    </div>
  );
}
