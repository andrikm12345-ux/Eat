import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { PROMPT_PHOTO } from '../../ai/prompts';
import { runAi } from '../../ai/run';
import { validatePhoto } from '../../ai/validators';
import type { FoodDraft } from '../../domain/off';
import type { Nutrients } from '../../domain/types';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { labelToDraft, mealToDraft, mergeLabelReads } from '../../services/aiFood';
import { searchWeb } from '../../services/webSearch';
import { logFood } from '../../services/entries';
import { checkLabelWithOff } from '../../services/offCheck';
import { useReview } from '../../state/review';
import { toast } from '../../state/ui';
import { Button, LinkButton, Notice, TextField } from '../../ui/kit';
import { Page } from '../../ui/Page';
import { addQs, useAddTarget } from '../add/addTarget';
import { VISION_AI_ENABLED } from '../flags';
import { FoodForm } from '../foods/FoodForm';
import { AiGate } from './AiGate';
import { toImageBlocks } from './images';
import { PhotoPicker } from './PhotoPicker';
import { Unavailable } from './Unavailable';

const t = ru.ai;

/**
 * One "Фото" screen for both cases: the model decides whether the picture shows a meal
 * (estimate → review screen) or a nutrition label (read → product form).
 */
function AiPhotoInner() {
  const target = useAddTarget();
  const [params] = useSearchParams();
  const barcode = params.get('barcode') ?? undefined;
  const log = params.get('log') === '1';
  const navigate = useNavigate();
  const setDraft = useReview((s) => s.setDraft);
  const manualTo = barcode
    ? `/foods/new?barcode=${encodeURIComponent(barcode)}`
    : `/add/search${target.qs}`;
  const [files, setFiles] = useState<File[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [product, setProduct] = useState<{
    draft: FoodDraft;
    warnings: string[];
    alt?: Nutrients;
  } | null>(null);

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const images = await toImageBlocks(files);
      const options = {
        kind: 'photo' as const,
        vision: true,
        system: PROMPT_PHOTO,
        content: [
          ...images,
          {
            type: 'text' as const,
            text: note.trim() ? `Уточнение: ${note.trim()}` : 'Что на фото?',
          },
        ],
        validate: validatePhoto,
      };
      const { value, runId } = await runAi(repos, options);
      if (value.kind === 'label') {
        // One digit is easy to misread (5,8 → 9,8): read the label twice more at once and
        // keep, for every number, what the reads agree on. A failed extra read is ignored.
        const more = await Promise.all(
          [0, 1].map(() =>
            runAi(repos, options).then(
              (r) => r.value,
              () => null,
            ),
          ),
        );
        const labels = [
          value.label,
          ...more.flatMap((v) => (v && v.kind === 'label' ? [v.label] : [])),
        ];
        const read = labelToDraft(mergeLabelReads(labels), barcode);
        // A known barcode: compare with Open Food Facts (a short extra wait, never an error).
        const check = read.draft.portion
          ? null
          : await checkLabelWithOff(read.draft).catch(() => null);
        setProduct({
          ...read,
          ...(check ? { warnings: [...read.warnings, check.note] } : {}),
          ...(check?.alt ? { alt: check.alt } : {}),
        });
      } else {
        const branded = value.meal.items
          .filter((item) => /[a-z«"“]|(?:пят[её]рочк|магнит|вкусвилл|лавка)/i.test(item.searchHint))
          .slice(0, 2);
        const found = await Promise.all(branded.map((item) => searchWeb(repos, item.searchHint)));
        const refs = found.flatMap((result) => result?.sources ?? []);
        const draft = await mealToDraft(repos, value.meal, target, {
          entrySource: 'ai_photo',
          aiRunId: runId,
          refs,
        });
        setDraft({ ...draft, sources: refs });
        navigate('/review');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (product) {
    return (
      <>
        <h2 style={{ fontSize: 'var(--fs-4)' }}>{t.photo.productTitle}</h2>
        {product.warnings.map((w) => (
          <Notice key={w}>{w}</Notice>
        ))}
        {product.alt && (
          <Button
            variant="secondary"
            onClick={() =>
              setProduct({
                ...product,
                draft: { ...product.draft, per100g: product.alt as Nutrients },
                warnings: product.warnings.filter((w) => !w.startsWith('Open Food Facts')),
              })
            }
          >
            {t.photo.takeOff}
          </Button>
        )}
        <FoodForm
          key={`${product.draft.per100g.kcal}-${product.draft.per100g.protein}`}
          initial={product.draft}
          allowPortion
          saveLabel={log ? ru.foods.saveAndLog : ru.foods.save}
          logger={{
            onLog: async (d, grams) => {
              const f = await repos.foods.add({ ...d, source: 'ai_label', verified: true });
              await logFood(
                repos,
                f,
                grams,
                { date: target.date, time: target.time },
                'ai_photo',
                f.portion ? 1 : undefined,
              );
              toast({ text: ru.portion.added(f.name) });
              navigate('/', { replace: true });
            },
          }}
          onSave={async (d) => {
            const f = await repos.foods.add({ ...d, source: 'ai_label', verified: true });
            toast({ text: t.photo.productSaved });
            navigate(log ? `/add/food/${f.id}${addQs(target.date, target.time)}` : '/foods', {
              replace: true,
            });
          }}
          extraActions={
            <Button variant="secondary" onClick={() => setProduct(null)}>
              {ru.common.cancel}
            </Button>
          }
        />
      </>
    );
  }

  return (
    <>
      <p className={styles0.muted}>{t.photo.hint}</p>
      <PhotoPicker files={files} onChange={setFiles} max={4} label={t.photo.add} />
      <TextField
        label={t.photo.note}
        placeholder={t.photo.notePlaceholder}
        value={note}
        onChange={setNote}
      />
      {error && (
        <Notice>
          {t.error(error)}{' '}
          <LinkButton to={manualTo} variant="text">
            {t.manual}
          </LinkButton>
        </Notice>
      )}
      <Button block onClick={() => void go()} disabled={busy || files.length === 0}>
        {busy ? t.working : t.photo.go}
      </Button>
    </>
  );
}

import styles0 from '../add/add.module.css';

export default function AiPhotoPage() {
  const target = useAddTarget();
  if (!VISION_AI_ENABLED) return <Unavailable title={t.photo.title} />;
  return (
    <Page title={t.photo.title}>
      <AiGate manualTo={`/add/search${target.qs}`}>
        <AiPhotoInner />
      </AiGate>
    </Page>
  );
}
