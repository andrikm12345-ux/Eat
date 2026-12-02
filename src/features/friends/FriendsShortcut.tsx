import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { ACCOUNT } from '../../services/account';
import { IconFriends } from '../../ui/icons';
import { friendPostKey, type SeenFriendsPosts } from './seen';
import { useFriendsFeed } from './useFriendsFeed';
import styles from './FriendsShortcut.module.css';

const t = ru.friends;

export function FriendsShortcut() {
  const { data, session } = useFriendsFeed();
  const seen = useLiveQuery(
    () => repos.settings.get<SeenFriendsPosts | null>(ACCOUNT.friendsSeen, null),
    [],
  );
  const incoming = data?.contacts.filter((contact) => contact.status === 'incoming').length ?? 0;
  const ids = new Set(seen && seen.login === session?.login ? seen.ids : []);
  const unread =
    seen !== undefined && data?.posts.some((post) => !post.mine && !ids.has(friendPostKey(post)));
  const label = incoming ? t.pendingCount(incoming) : unread ? t.newEvents : t.title;

  return (
    <Link
      to={incoming ? '/friends?view=people' : '/friends'}
      className={styles.shortcut}
      aria-label={label}
      title={label}
    >
      <IconFriends width={23} height={23} />
      {incoming > 0 ? (
        <span aria-hidden="true" className={styles.count}>
          {incoming}
        </span>
      ) : (
        unread && <span aria-hidden="true" className={styles.dot} />
      )}
    </Link>
  );
}
