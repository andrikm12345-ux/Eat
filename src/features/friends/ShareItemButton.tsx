import { useCallback, useState } from 'react';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { friendsRequest } from '../../services/friends';
import { makeSharedItem, type ShareSource } from '../../services/sharedItems';
import { toast } from '../../state/ui';
import { BottomSheet } from '../../ui/BottomSheet';
import { IconSend } from '../../ui/icons';
import { Button, LinkButton, Notice } from '../../ui/kit';
import { Loading } from '../../ui/states';
import row from '../add/add.module.css';
import styles from './FriendsPage.module.css';
import { friendErrorText, useFriendsFeed } from './useFriendsFeed';

const t = ru.friends;

export function ShareItemButton({ source }: { source: ShareSource }) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        type="button"
        className={row.rowShare}
        aria-label={t.shareItem + ': ' + source.record.name}
        title={t.shareItem}
        onClick={() => setOpen(true)}
      >
        <IconSend width={20} height={20} />
      </button>
      {open && <ShareItemSheet source={source} close={close} />}
    </>
  );
}

export function ShareItemSheet({ source, close }: { source: ShareSource; close: () => void }) {
  const { session, data, error } = useFriendsFeed();
  const [recipient, setRecipient] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const friends = data?.contacts.filter(({ status }) => status === 'accepted') ?? [];
  const selected = friends.some(({ login }) => login === recipient);

  async function send() {
    if (!session || busy || !selected) return;
    setBusy(true);
    setFailure('');
    try {
      const item = await makeSharedItem(repos, source);
      await friendsRequest(session, { action: 'send_share', login: recipient, requestId, item });
      toast({ text: t.sentItem });
      close();
    } catch (error) {
      setFailure(friendErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet open title={t.shareItem} onClose={close}>
      <div className={styles.shareSheet}>
        <div className={styles.shareHeading}>
          <span>{t.itemKinds[source.kind]}</span>
          <strong>{source.record.name}</strong>
          {source.kind === 'recipe' && <span>{t.recipeShareNote}</span>}
        </div>
        {(error || failure) && (
          <div role="alert">
            <Notice>{failure || error}</Notice>
          </div>
        )}
        {session === null && <LinkButton to="/account">{t.signIn}</LinkButton>}
        {(session === undefined || (session && !data && !error)) && <Loading />}
        {session &&
          data &&
          (friends.length ? (
            <form
              className={styles.form}
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
            >
              <label className={styles.shareSelect}>
                {t.chooseFriend}
                <select
                  value={selected ? recipient : ''}
                  onChange={(event) => setRecipient(event.target.value)}
                  disabled={busy}
                  required
                >
                  <option value="" disabled>
                    —
                  </option>
                  {friends.map(({ login }) => (
                    <option key={login} value={login}>
                      @{login}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" block disabled={!selected || busy}>
                {t.shareItem}
              </Button>
            </form>
          ) : (
            <>
              <Notice>{t.errors.no_friends}</Notice>
              <LinkButton to="/friends?view=people">{t.addFriend}</LinkButton>
            </>
          ))}
      </div>
    </BottomSheet>
  );
}
