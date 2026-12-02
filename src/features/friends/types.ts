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
};

export type FriendsAction =
  | { action: 'invite' | 'accept' | 'remove'; login: string }
  | { action: 'publish' | 'withdraw'; date: string; milestone: Milestone };

export const friendsLiveProtocol = 'eat-friends-v1';
export const friendsLiveChanged = 'changed';
