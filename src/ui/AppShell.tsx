import { useLiveQuery } from 'dexie-react-hooks';
import { Suspense, useCallback, useEffect, useState } from 'react';
import {
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  useNavigationType,
  useSearchParams,
} from 'react-router';
import { useProfile } from '../db/hooks';
import { isAndroidApp } from '../services/android';
import { repos } from '../db/repos';
import { ACCOUNT } from '../services/account';
import { AddSheet } from '../features/add/AddSheet';
import { friendInvite } from '../features/friends/invite';
import { WeighSheet } from '../features/weight/WeighSheet';
import { forceUpdate } from '../pwa/forceUpdate';
import { UpdateBanner } from '../pwa/UpdateBanner';
import { ru } from '../i18n/ru';
import { useUi } from '../state/ui';
import { BackBar } from './BackBar';
import { ADD_TABS, MAIN_TABS } from './nav';
import { Loading } from './states';
import { Button, Card } from './kit';
import { BottomNav } from './BottomNav';
import { ToastHost } from './ToastHost';
import { AchievementCard } from './AchievementCard';
import { Confetti } from './Confetti';
import { useOpenNotifications } from '../pwa/useOpenNotifications';
import { Fab } from './Fab';
import { useGoBack } from './useGoBack';
import { useSwipeBack } from './useSwipeBack';
import styles from './AppShell.module.css';
import { useSky, useTopColor } from './sky/useSky';

/** Manifest shortcut actions (`/?action=…`) that open the add sheet. */
/** The floating "+" lives on every main tab except "Ещё"; form screens keep their own buttons clear. */
const ADD_ACTIONS = new Set(['add']);

function pageClass(pathname: string, navType: string) {
  if (MAIN_TABS.has(pathname)) return 'page-tab';
  return navType === 'POP' ? 'page-back' : 'page-fwd';
}

/** The phone's storage did not answer for a long time: say so, with ways out, instead of a white screen. */
function StuckNotice() {
  return (
    <main className={styles.main}>
      <Card title={ru.stuck.title}>
        <p>{isAndroidApp ? ru.stuck.androidText : ru.stuck.text}</p>
        <Button block onClick={() => window.location.reload()}>
          {ru.stuck.reload}
        </Button>
        {!isAndroidApp && (
          <Button block variant="secondary" onClick={() => void forceUpdate()}>
            {ru.stuck.update}
          </Button>
        )}
      </Card>
    </main>
  );
}

/** How long the first read of the local database may take before the notice appears. */
export const STUCK_AFTER_MS = 6000;

export function AppShell() {
  const { sky } = useSky();
  useTopColor(sky.top);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const navType = useNavigationType();
  const action = params.get('action');
  const addOpen = useUi((s) => s.addSheet.open);
  const openAdd = useUi((s) => s.openAdd);
  const setWeighOpen = useUi((s) => s.setWeighOpen);
  const goBack = useGoBack();

  const clearAction = useCallback(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('action');
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  }, [setParams]);

  useEffect(() => {
    if (action === null) return;
    if (ADD_ACTIONS.has(action)) openAdd();
    if (action === 'weigh') setWeighOpen(true);
    if (action === 'scan') navigate('/add/barcode', { replace: true });
    else clearAction();
  }, [action, clearAction, openAdd, navigate, setWeighOpen]);

  useOpenNotifications();
  const profile = useProfile();
  // The app needs an account: whoever is not signed in is sent to sign in or create one.
  // (The data on the device stays; signing in merges it with the cloud copy.)
  const signedIn = useLiveQuery(
    async () => !!(await repos.settings.get<string>(ACCOUNT.token, '')),
    [],
  );
  // A swipe to the right anywhere goes back; not on "Сегодня" (there it moves the day).
  useSwipeBack(!!signedIn && profile !== null && pathname !== '/', goBack);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    if (signedIn !== undefined) return;
    const t = window.setTimeout(() => setStuck(true), STUCK_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [signedIn]);
  // Never an empty screen: a skeleton while the local database answers, a notice if it does not.
  if (signedIn === undefined) {
    return stuck ? (
      <StuckNotice />
    ) : (
      <main className={styles.main}>
        <Loading />
      </main>
    );
  }
  const invitation = pathname === '/friends' ? friendInvite(params) : null;
  if (!signedIn)
    return (
      <Navigate
        to={
          invitation ? `/account?mode=signIn&invite=${encodeURIComponent(invitation)}` : '/welcome'
        }
        replace
      />
    );
  if (profile === null)
    return (
      <Navigate
        to={invitation ? `/wizard?invite=${encodeURIComponent(invitation)}` : '/wizard'}
        replace
      />
    );

  return (
    <>
      <div className={styles.scrim} aria-hidden="true" />
      {import.meta.env.MODE !== 'android' && <UpdateBanner />}
      <main className={styles.main} data-has-nav data-has-fab={ADD_TABS.has(pathname) || undefined}>
        {!MAIN_TABS.has(pathname) && <BackBar />}
        <Suspense
          fallback={
            <div className={styles.loading}>
              <Loading />
            </div>
          }
        >
          <div className={styles.screen}>
            <div key={pathname} className={pageClass(pathname, navType)}>
              <Outlet />
            </div>
          </div>
        </Suspense>
      </main>
      <BottomNav
        fab={ADD_TABS.has(pathname) ? <Fab onClick={() => openAdd()} expanded={addOpen} /> : null}
      />
      <AddSheet />
      <WeighSheet />
      <ToastHost />
      <Confetti />
      <AchievementCard />
    </>
  );
}
