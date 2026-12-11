import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AI_KEYS } from '../../ai/settings';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { analyzeMealLocally } from '../../services/localMeal';
import { analyzeMealByParts, type MealStage } from '../../services/mealParts';
import { clearPending, markDescribing, rememberPending } from '../../services/describeResume';
import { offerAiUpgrade } from './upgrade';
import { useReview } from '../../state/review';
import { Button, Card, LinkButton, Notice } from '../../ui/kit';
import { Page } from '../../ui/Page';
import styles from '../add/add.module.css';
import { useAddTarget } from '../add/addTarget';
import { SHOW_AI_SETUP_HINT } from '../flags';
import { useAiConfig } from './useAi';

const t = ru.ai;
const stages: Record<MealStage, string> = {
  catalog: 'Ищем продукты',
  sources: 'Проверяем интернет-источники',
  nutrients: 'Рассчитываем КБЖУ',
  result: 'Готовим результат',
};

/** How long to wait for the AI before showing the quick catalog result (ms). */
export const AI_WAIT_MS = 20_000;

/** Describe a meal in words → "Анализировать": AI when configured, otherwise catalog + OFF. */
export default function AiTextPage() {
  const target = useAddTarget();
  const navigate = useNavigate();
  const setDraft = useReview((s) => s.setDraft);
  const cfg = useAiConfig();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<MealStage>('catalog');
  const [error, setError] = useState<string | null>(null);
  const useAiNow = !!cfg?.ready && cfg.consent;

  async function analyze() {
    setBusy(true);
    setStage('catalog');
    setError(null);
    try {
      if (useAiNow) {
        try {
          // By parts: the catalog first, then the web and the AI only for what is left.
          // The AI may take over a minute: if it is not done in AI_WAIT_MS, the quick catalog
          // result is shown and the AI's answer is offered when it arrives.
          // Kept until the AI is done, so a minimised or reloaded app can finish the job.
          markDescribing(true);
          await rememberPending(repos, {
            text,
            date: target.date,
            time: target.time,
            at: Date.now(),
          });
          const aiRun = analyzeMealByParts(repos, text, target, setStage);
          void aiRun
            .then(
              () => undefined,
              () => undefined,
            )
            .then(() => {
              markDescribing(false);
              void clearPending(repos);
            });
          const waited = await Promise.race([
            aiRun.then((draft) => ({ draft })),
            new Promise<{ draft: null }>((resolve) =>
              setTimeout(() => resolve({ draft: null }), AI_WAIT_MS),
            ),
          ]);
          if (waited.draft) {
            setDraft(waited.draft);
            navigate('/review');
            return;
          }
          const quick = await analyzeMealLocally(repos, text, target, { note: t.text.aiLateNote });
          setDraft(quick);
          navigate('/review');
          aiRun.then(
            (late) => offerAiUpgrade(quick, late),
            () => undefined,
          );
          return;
        } catch (e) {
          // AI unavailable → still give the user a result.
          setDraft(
            await analyzeMealLocally(repos, text, target, {
              note: t.text.aiFailedNote((e as Error).message),
            }),
          );
          navigate('/review');
          return;
        }
      }
      setDraft(await analyzeMealLocally(repos, text, target));
      navigate('/review');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title={t.text.title}>
      <label className={styles.muted} htmlFor="ai-text">
        {t.text.label}
      </label>
      <textarea
        id="ai-text"
        className={`${styles.input} ${styles.describe}`}
        rows={3}
        placeholder="Напишите, что и сколько вы съели"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <p className={styles.muted}>Каша 200 г, молоко 150 мл, банан 1 шт.</p>
      <p className={styles.muted} role="status">
        {busy ? stages[stage] : useAiNow ? t.enabled : 'Поиск по каталогу'}
      </p>
      {error && <Notice>{t.error(error)}</Notice>}
      <Button block onClick={() => void analyze()} disabled={busy || text.trim().length < 2}>
        {busy ? (useAiNow ? t.workingText : t.working) : t.text.go}
      </Button>
      <details className={styles.details}>
        <summary>Как это работает</summary>
        <p>{t.text.hint}</p>
      </details>
      {cfg && !useAiNow && (cfg.ready || SHOW_AI_SETUP_HINT) && (
        <Card>
          <p className={styles.muted} style={{ marginTop: '0' }}>
            {cfg.ready ? t.text.consentNote : t.text.localNote}
          </p>
          {cfg.ready ? (
            <Button
              variant="secondary"
              onClick={() => void repos.settings.set(AI_KEYS.consent, true)}
            >
              {t.consentAccept}
            </Button>
          ) : (
            <LinkButton to="/more/ai" variant="secondary">
              {t.setup}
            </LinkButton>
          )}
        </Card>
      )}
    </Page>
  );
}
