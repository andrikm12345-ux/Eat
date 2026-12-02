import type { Repos } from '../../db/repos';
import { ACCOUNT, getSession } from '../../services/account';
import type { FeedPost } from './types';

export type SeenFriendsPosts = { login: string; ids: string[] };

export const friendPostKey = (post: FeedPost) =>
  `${post.login}/${post.date}/${post.milestone}/${post.createdAt}`;

export async function markFriendsSeen(
  repos: Repos,
  session: { login: string; token: string },
  posts: FeedPost[],
) {
  const ids = posts.filter((post) => !post.mine).map(friendPostKey);
  if (!ids.length) return;
  await repos.db.transaction('rw', repos.db.settings, async () => {
    const current = await getSession(repos);
    if (current?.login !== session.login || current.token !== session.token) return;
    const seen = await repos.settings.get<SeenFriendsPosts | null>(ACCOUNT.friendsSeen, null);
    const previous = new Set(seen?.login === session.login ? seen.ids : []);
    if (ids.every((id) => previous.has(id))) return;
    await repos.settings.set(ACCOUNT.friendsSeen, {
      login: session.login,
      // The server returns up to 40 posts. Keep a little history across changes to that window.
      ids: [...new Set([...ids, ...previous])].slice(0, 80),
    });
  });
}
