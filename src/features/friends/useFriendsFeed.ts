import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useRef, useState } from 'react';
import { repos } from '../../db/repos';
import { ru } from '../../i18n/ru';
import { getSession } from '../../services/account';
import { FriendsError, loadFriends } from '../../services/friends';
import { watchFriends } from './live';
import type { FriendsView } from './types';

export function friendErrorText(error: unknown) {
  const errors = ru.friends.errors;
  if (!(error instanceof FriendsError)) return errors.network;
  const key = error.message as keyof typeof errors;
  return Object.hasOwn(errors, key) ? errors[key] : errors.unavailable;
}

export function useFriendsFeed() {
  const session = useLiveQuery(() => getSession(repos), []);
  const token = session?.token;
  const login = session?.login;
  const [result, setResult] = useState<{ token: string; data?: FriendsView; error?: string }>();
  const active = useRef<AbortController | null>(null);

  const refresh = useCallback(() => {
    if (!token || !login) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    return loadFriends({ token, login }, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ token, data });
      },
      (error: unknown) => {
        if (!controller.signal.aborted)
          setResult((previous) => ({
            token,
            data: previous?.token === token ? previous.data : undefined,
            error: friendErrorText(error),
          }));
      },
    );
  }, [login, token]);

  useEffect(() => {
    if (!token) return;
    const stop = watchFriends(token, () => void refresh());
    return () => {
      stop();
      active.current?.abort();
    };
  }, [refresh, token]);

  const visible = result?.token === token ? result : undefined;
  return { session, data: visible?.data, error: visible?.error, refresh };
}
