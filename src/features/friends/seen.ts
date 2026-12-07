import type { Repos } from '../../db/repos';
import { ACCOUNT, getSession } from '../../services/account';
import type { ReceivedShare } from './sharedItem';
import type { FeedPost } from './types';

export type SeenFriendsPosts = { login: string; ids: string[] };

export const friendPostKey = (post: FeedPost) =>
  `${post.login}/${post.date}/${post.milestone}/${post.createdAt}`;

export const friendShareKey = (share: ReceivedShare) => `share/${share.id}`;

export async function markFriendsSeen(
  repos: Repos,
  session: { login: string; token: string },
  ids: string[],
) {
  if (!ids.length) return;
  await repos.db.transaction('rw', repos.db.settings, async () => {
    const current = await getSession(repos);
    if (current?.login !== session.login || current.token !== session.token) return;
    const seen = await repos.settings.get<SeenFriendsPosts | null>(ACCOUNT.friendsSeen, null);
    const previous = new Set(seen?.login === session.login ? seen.ids : []);
    if (ids.every((id) => previous.has(id))) return;
    await repos.settings.set(ACCOUNT.friendsSeen, {
      login: session.login,
      ids: [...new Set([...ids, ...previous])].slice(0, 128),
    });
  });
}
