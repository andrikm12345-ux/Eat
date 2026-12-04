import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { repos } from '../../db/repos';
import { formatGrams, formatKcal } from '../../domain/format';
import { ru } from '../../i18n/ru';
import { friendsRequest } from '../../services/friends';
import { savedShare, saveSharedItem } from '../../services/sharedItems';
import { toast } from '../../state/ui';
import { IconSend } from '../../ui/icons';
import { Button, Card, Notice } from '../../ui/kit';
import styles from './FriendsPage.module.css';
import { sharedItemName, type ReceivedShare, type SharedItem } from './sharedItem';
import { friendErrorText } from './useFriendsFeed';

const t = ru.friends;
type Session = { login: string; token: string };

export function ReceivedItems({
  shares,
  session,
  refresh,
}: {
  shares: ReceivedShare[];
  session: Session;
  refresh: () => Promise<void> | undefined;
}) {
  if (!shares.length)
    return (
      <Card tone="sand">
        <div className={styles.empty}>
          <IconSend />
          <h2>{t.emptyInbox}</h2>
          <p>{t.emptyInboxHint}</p>
        </div>
      </Card>
    );
  return (
    <ul className={styles.feed} aria-label={t.received}>
      {shares.map((share) => (
        <ReceivedItem key={share.id} {...{ share, session, refresh }} />
      ))}
    </ul>
  );
}

function ReceivedItem({
  share,
  session,
  refresh,
}: {
  share: ReceivedShare;
  session: Session;
  refresh: () => Promise<void> | undefined;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saved = useLiveQuery(async () => Boolean(await savedShare(repos, share)), [share]);
  const { item, login } = share;
  async function update(action: 'save' | 'dismiss') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'save') {
        await saveSharedItem(repos, session, share);
        toast({ text: t.savedItem });
      } else {
        await friendsRequest(session, { action: 'dismiss_share', id: share.id });
        await refresh();
      }
    } catch (error) {
      setError(friendErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={styles.post}>
      <div className={styles.byline}>
        <span className={styles.avatar} aria-hidden="true">
          {login[0]?.toUpperCase()}
        </span>
        <strong>@{login}</strong>
        <time dateTime={new Date(share.createdAt).toISOString()}>
          {new Date(share.createdAt).toLocaleDateString('ru', { day: 'numeric', month: 'short' })}
        </time>
      </div>
      <div className={styles.shareHeading}>
        <span>{t.itemKinds[item.kind]}</span>
        <strong>{sharedItemName(item)}</strong>
      </div>
      <SharedItemPreview item={item} />
      <div className={styles.shareActions}>
        <Button
          variant="secondary"
          disabled={busy || saved !== false}
          onClick={() => void update('save')}
        >
          {saved ? t.savedItem : t.saveItem}
        </Button>
        <Button variant="text" disabled={busy} onClick={() => void update('dismiss')}>
          {t.dismissItem}
        </Button>
      </div>
      {error && (
        <div role="alert">
          <Notice>{error}</Notice>
        </div>
      )}
    </li>
  );
}

function SharedItemPreview({ item }: { item: SharedItem }) {
  if (item.kind === 'food') {
    const { brand, per100g } = item.food;
    return (
      <div className={styles.shareMeta}>
        {brand && <p>{brand}</p>}
        <p>{ru.search.per100(formatKcal(per100g.kcal))}</p>
      </div>
    );
  }
  const rows =
    item.kind === 'recipe'
      ? item.ingredients.map(({ food, grams }) => ({ name: food.name, grams }))
      : item.items;
  return (
    <details className={styles.shareMeta}>
      <summary>
        {item.kind === 'recipe' ? ru.recipes.ingredients : ru.templates.items(rows.length)}
      </summary>
      <ul>
        {rows.map(({ name, grams }, index) => (
          <li key={index}>
            {name} · {formatGrams(grams)} г
          </li>
        ))}
      </ul>
      {item.kind === 'recipe' && item.steps.length > 0 && (
        <>
          <strong>{t.shareSteps}</strong>
          <ol>
            {item.steps.map((step, index) => (
              <li key={index}>
                <p>{step}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </details>
  );
}
