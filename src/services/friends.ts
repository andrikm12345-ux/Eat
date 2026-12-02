import type { Repos } from '../db/repos';
import { dayStatus, dayTotals } from '../domain/day';
import { exerciseBonus } from '../domain/met';
import type { FriendsAction, FriendsView, Milestone } from '../features/friends/types';
import { loadStreaks } from './gamification';

export class FriendsError extends Error {}

export async function friendsRequest<T>(
  session: { login: string; token: string },
  action?: FriendsAction,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch('/api/friends', {
    headers: {
      authorization: `Bearer ${session.token}`,
      'x-account-login': session.login,
      ...(action ? { 'content-type': 'application/json' } : {}),
    },
    ...(action ? { method: 'POST', body: JSON.stringify(action) } : {}),
    ...(signal ? { signal } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new FriendsError(data?.error ?? 'unavailable');
  return data as T;
}

export const loadFriends = (session: { login: string; token: string }, signal?: AbortSignal) =>
  friendsRequest<FriendsView>(session, undefined, signal);

export async function shareableMilestones(r: Repos, today: string): Promise<Milestone[]> {
  const entries = await r.entries.byDate(today);
  if (entries.length === 0) return [];
  const [goal, workouts, profile, streaks] = await Promise.all([
    r.goals.goalFor(today),
    r.workouts.where('date', today),
    r.profile.get(),
    loadStreaks(r, today),
  ]);
  const totals = dayTotals(entries);
  const bonus = exerciseBonus(
    profile?.exerciseCaloriesMode ?? 'none',
    workouts.reduce((sum, workout) => sum + (workout.kcal ?? 0), 0),
  );
  const available: Milestone[] = [];
  if (goal && goal.protein > 0 && totals.protein >= goal.protein) available.push('protein');
  const kcalTarget = (goal?.kcal ?? 0) + bonus;
  if (
    goal &&
    goal.kcal > 0 &&
    totals.kcal >= kcalTarget &&
    dayStatus(totals.kcal, kcalTarget) === 'close'
  )
    available.push('energy');
  if (streaks.log.current >= 7 && streaks.log.current % 7 === 0) available.push('streak');
  return available;
}
