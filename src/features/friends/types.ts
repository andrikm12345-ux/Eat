import type { ReceivedShare, SharedItem } from './sharedItem';

export const milestones = ['protein', 'energy', 'streak'] as const;
export type Milestone = (typeof milestones)[number];
export type Friendship = 'incoming' | 'outgoing' | 'accepted';

export type Contact = {
  login: string;
  status: Friendship;
  since: number;
};

export type FriendPost = {
  date: string;
  milestone: Milestone;
  createdAt: number;
};

export type FeedPost = FriendPost & { login: string; mine: boolean };

export type FriendsView = {
  contacts: Contact[];
  posts: FeedPost[];
  shares?: ReceivedShare[];
};

export type FriendsAction =
  | { action: 'invite' | 'accept' | 'remove'; login: string }
  | { action: 'publish' | 'withdraw'; date: string; milestone: Milestone }
  | { action: 'send_share'; login: string; requestId: string; item: SharedItem }
  | { action: 'dismiss_share'; id: string };

export const friendsLiveProtocol = 'eat-friends-v1';
export const friendsLiveChanged = 'changed';
