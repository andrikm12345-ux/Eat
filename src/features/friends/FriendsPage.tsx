import { android, copyText } from '../../services/android';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { repos } from '../../db/repos';
import { toLocalDate } from '../../domain/dates';
import { ru } from '../../i18n/ru';
import { ACCOUNT } from '../../services/account';
import { friendsRequest, shareableMilestones } from '../../services/friends';
import { toast } from '../../state/ui';
import { IconCopy, IconFriends, IconPulse, IconSpark, IconTrash, IconTrophy } from '../../ui/icons';
import { Button, Card, LinkButton, Notice, TextField } from '../../ui/kit';
import { Page } from '../../ui/Page';
import { Loading } from '../../ui/states';
import styles from './FriendsPage.module.css';
import { friendInvite, friendsUrl } from './invite';
import { ReceivedItems } from './ReceivedItems';
import { friendPostKey, friendShareKey, markFriendsSeen, type SeenFriendsPosts } from './seen';
import type { Contact, FeedPost, FriendsAction } from './types';
import { friendErrorText, useFriendsFeed } from './useFriendsFeed';

const t = ru.friends;
const milestoneIcons = { protein: IconSpark, energy: IconPulse, streak: IconTrophy };
const formatter = new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long' });
const initials = (login: string) => login.slice(0, 1).toUpperCase();

export default function FriendsPage() {
  const [params] = useSearchParams();
  const invitation = friendInvite(params) ?? '';
  const { session, data, error: feedError, refresh } = useFriendsFeed();
  const requestedView = params.get('view');
  const [tab, setTab] = useState<'feed' | 'people' | 'received'>(
    invitation || requestedView === 'people'
      ? 'people'
      : requestedView === 'received'
        ? 'received'
        : 'feed',
  );
  const [login, setLogin] = useState(invitation);
  const [actionError, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const today = toLocalDate(new Date());
  const available = useLiveQuery(() => shareableMilestones(repos, today), [today]);
  const seen = useLiveQuery(
    () => repos.settings.get<SeenFriendsPosts | null>(ACCOUNT.friendsSeen, null),
    [],
  );
  const account = session?.login;
  const error = actionError || feedError;
  const contacts = data?.contacts ?? [];
  const incoming = contacts.filter((contact) => contact.status === 'incoming');
  const accepted = contacts.filter((contact) => contact.status === 'accepted');
  const outgoing = contacts.filter((contact) => contact.status === 'outgoing');
  const seenIds = new Set(seen?.login === account ? seen?.ids : []);
  const unreadShares =
    seen !== undefined && data?.shares?.some((share) => !seenIds.has(friendShareKey(share)));
  const unshared = available?.filter(
    (milestone) =>
      !data?.posts.some((p) => p.mine && p.date === today && p.milestone === milestone),
  );

  useEffect(() => {
    if (!session || !data || document.visibilityState !== 'visible') return;
    if (tab === 'feed') {
      const ids = data.posts.filter((post) => !post.mine).map(friendPostKey);
      void markFriendsSeen(repos, session, ids).catch(() => undefined);
    } else if (tab === 'received') {
      void markFriendsSeen(repos, session, data.shares?.map(friendShareKey) ?? []).catch(
        () => undefined,
      );
    }
  }, [data, session, tab]);

  async function act(action: FriendsAction) {
    if (!session || busy) return;
    setBusy(true);
    setError('');
    try {
      await friendsRequest(session, action);
      if (action.action === 'invite' || (action.action === 'accept' && login === action.login))
        setLogin('');
      await refresh();
      toast({ text: t.done[action.action] });
    } catch (error) {
      setError(friendErrorText(error));
    } finally {
      setBusy(false);
    }
  }

  async function copyInvite() {
    if (!account) return;
    const url = new URL(friendsUrl(account), window.location.origin);
    try {
      await copyText(url.href);
      toast({ text: t.copied });
    } catch {
      setError(t.copyFailed);
    }
  }

  return (
    <Page title={t.title}>
      <div className={styles.space}>
        <section className={styles.hero}>
          <span className={styles.heroIcon}>
            <IconFriends />
          </span>
          <div>
            <h2>{t.hero}</h2>
            <p>{t.privacy}</p>
          </div>
        </section>
        {session === null && <LinkButton to="/account">{t.signIn}</LinkButton>}
        {session && (
          <>
            <div className={styles.tabs} role="group" aria-label={t.title}>
              <button type="button" aria-pressed={tab === 'feed'} onClick={() => setTab('feed')}>
                {t.feed}
              </button>
              <button
                type="button"
                aria-pressed={tab === 'people'}
                onClick={() => setTab('people')}
              >
                {t.people}
                {incoming.length > 0 && <span className={styles.count}>{incoming.length}</span>}
              </button>
              <button
                type="button"
                aria-pressed={tab === 'received'}
                onClick={() => setTab('received')}
              >
                {t.received}
                {unreadShares && <span className={styles.unread} aria-label={t.newShares} />}
              </button>
            </div>
            {error && (
              <div role="alert">
                <Notice>{error}</Notice>
              </div>
            )}
            {!data && !error && <Loading />}
            {tab === 'received' && data && (
              <ReceivedItems shares={data.shares ?? []} session={session} refresh={refresh} />
            )}
            {tab === 'feed' && data && (
              <>
                {accepted.length > 0 && !!unshared?.length && (
                  <Card title={t.share} tone="mint">
                    <div className={styles.milestones}>
                      {unshared.map((milestone) => {
                        const Icon = milestoneIcons[milestone];
                        return (
                          <Button
                            key={milestone}
                            variant="secondary"
                            className={styles.shareButton}
                            disabled={busy}
                            onClick={() => void act({ action: 'publish', date: today, milestone })}
                          >
                            <Icon width={18} height={18} /> {t.milestones[milestone]}
                          </Button>
                        );
                      })}
                    </div>
                  </Card>
                )}
                {data.posts.length > 0 ? (
                  <ul className={styles.feed} aria-label={t.feed}>
                    {data.posts.map((post) => (
                      <Post
                        key={friendPostKey(post)}
                        post={post}
                        today={today}
                        onWithdraw={
                          busy
                            ? undefined
                            : () =>
                                void act({
                                  action: 'withdraw',
                                  date: post.date,
                                  milestone: post.milestone,
                                })
                        }
                      />
                    ))}
                  </ul>
                ) : (
                  <Card tone="sand">
                    <div className={styles.empty}>
                      <IconSpark />
                      <h2>{accepted.length ? t.emptyFeed : t.firstFriend}</h2>
                      <p>{accepted.length ? t.emptyFeedHint : t.firstFriendHint}</p>
                      {accepted.length === 0 && (
                        <Button variant="secondary" onClick={() => setTab('people')}>
                          {t.addFriend}
                        </Button>
                      )}
                    </div>
                  </Card>
                )}
              </>
            )}
            {tab === 'people' && (
              <>
                <Card title={t.addFriend} tone="mint">
                  <form
                    className={styles.form}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (login.trim())
                        void act({ action: 'invite', login: login.trim().replace(/^@/, '') });
                    }}
                  >
                    <TextField
                      label={t.login}
                      value={login}
                      onChange={setLogin}
                      placeholder={t.placeholder}
                      autoComplete="off"
                      autoCapitalize="none"
                      maxLength={33}
                    />
                    <Button type="submit" block disabled={busy || !login.trim()}>
                      {t.send}
                    </Button>
                  </form>
                  <div className={styles.invite}>
                    <span>{t.yours(account ?? '')}</span>
                    {!android && (
                      <Button variant="text" onClick={() => void copyInvite()}>
                        <IconCopy width={16} height={16} /> {t.copy}
                      </Button>
                    )}
                  </div>
                </Card>
                {incoming.length > 0 && (
                  <ContactList title={t.incoming} contacts={incoming} busy={busy} act={act} />
                )}
                {accepted.length > 0 && (
                  <ContactList title={t.people} contacts={accepted} busy={busy} act={act} />
                )}
                {outgoing.length > 0 && (
                  <ContactList title={t.outgoing} contacts={outgoing} busy={busy} act={act} />
                )}
              </>
            )}
          </>
        )}
        {session === undefined && <Loading />}
      </div>
    </Page>
  );
}

function ContactList({
  title,
  contacts,
  busy,
  act,
}: {
  title: string;
  contacts: Contact[];
  busy: boolean;
  act: (action: FriendsAction) => Promise<void>;
}) {
  return (
    <Card title={title}>
      <ul className={styles.contacts}>
        {contacts.map((contact) => (
          <li key={contact.login} className={styles.person}>
            <span className={styles.avatar} aria-hidden="true">
              {initials(contact.login)}
            </span>
            <strong>@{contact.login}</strong>
            <div className={styles.actions}>
              {contact.status === 'incoming' && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void act({ action: 'accept', login: contact.login })}
                >
                  {t.accept}
                </Button>
              )}
              <Button
                variant="text"
                disabled={busy}
                aria-label={t.removeLabel[contact.status](contact.login)}
                onClick={() => void act({ action: 'remove', login: contact.login })}
              >
                {t.remove[contact.status]}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Post({
  post,
  today,
  onWithdraw,
}: {
  post: FeedPost;
  today: string;
  onWithdraw?: () => void;
}) {
  const Icon = milestoneIcons[post.milestone];
  return (
    <li className={styles.post}>
      <div className={styles.byline}>
        <span className={styles.avatar} aria-hidden="true">
          {initials(post.login)}
        </span>
        <strong>{post.mine ? t.you : `@${post.login}`}</strong>
        <time dateTime={post.date}>
          {post.date === today ? t.today : formatter.format(new Date(`${post.date}T12:00:00`))}
        </time>
        {post.mine && (
          <Button
            variant="text"
            className={styles.withdraw}
            aria-label={t.withdraw}
            disabled={!onWithdraw}
            onClick={onWithdraw}
          >
            <IconTrash width={17} height={17} />
          </Button>
        )}
      </div>
      <div className={`${styles.event} ${styles[post.milestone]}`}>
        <Icon />
        <span>{t.milestones[post.milestone]}</span>
      </div>
    </li>
  );
}
