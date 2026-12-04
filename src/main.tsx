import { liveQuery } from 'dexie';
import { toLocalDate } from './domain/dates';
import { SETTINGS } from './db/settingsKeys';
import { watchFriends } from './features/friends/live';
import { getSession } from './services/account';
import { android } from './services/android';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { ensureBaseFoods } from './db/baseFoods';
import { repos } from './db/repos';
import { routes } from './routes';
import { clearAiMealLabels } from './services/cleanup';
import { startDescribeResume } from './services/describeResume';
import { announceGoalFix } from './services/goalFixNotice';
import { startAccountSync } from './services/sync';
import { startTdeeSync } from './services/tdeeSync';
import { startGamificationSync } from './services/gamificationSync';
import { startTodayWatcher, toast } from './state/ui';
import { startKeyboardWatcher } from './ui/keyboard';
import { browserEnv, startResumeGuard } from './ui/resumeGuard';
import { startNoZoom } from './ui/noZoom';
import { initErrorReporting } from './services/errorReport';
import { ru } from './i18n/ru';
import './styles/fonts.css';
import './styles/tokens.css';
import './styles/global.css';

// Crash reports (off unless the build has a project key).
void initErrorReporting(import.meta.env.VITE_SENTRY_DSN as string | undefined);

const router = createBrowserRouter(routes);

// Load the bundled food catalog into IndexedDB (once per catalog version).
void ensureBaseFoods(repos).catch((e: unknown) => console.error('Base foods failed', e));
// Old AI entries lose the meal name the AI guessed from the food alone.
void clearAiMealLabels(repos).catch((e: unknown) => console.error('Label cleanup failed', e));
// A goal with an overstated protein (older formula) is corrected once, with a notice.
void announceGoalFix(repos).catch((e: unknown) => console.error('Goal fix failed', e));
// Adaptive TDEE + weekly check-in, recomputed on start and on data changes.
startTdeeSync(repos);
// Cloud sync while signed in to an account.
startAccountSync(repos);
// Achievements, streak celebrations and the app icon badge.
startGamificationSync(repos);

if (android) {
  const native = android;
  document.documentElement.classList.add('android-app');
  const blockClipboard = (event: Event) => event.preventDefault();
  document.addEventListener('copy', blockClipboard, true);
  document.addEventListener('cut', blockClipboard, true);
  document.addEventListener(
    'contextmenu',
    (event) => {
      const target = event.target;
      if (target instanceof Element && !target.closest('input, textarea, [contenteditable]'))
        event.preventDefault();
    },
    true,
  );

  let watchedToken: string | undefined;
  let stopWatching: (() => void) | undefined;
  liveQuery(async () => {
    const session = await getSession(repos);
    const remind = await repos.settings.get(SETTINGS.notifyWhileOpen.key, false);
    const weighTime = remind
      ? await repos.settings.get(SETTINGS.weighTime.key, SETTINGS.weighTime.def)
      : '';
    const latest = remind ? (await repos.weights.latest())?.date : undefined;
    return { session, weighTime, weighedToday: latest === toLocalDate(new Date()) ? latest : '' };
  }).subscribe({
    next: ({ session, weighTime, weighedToday }) => {
      native.syncNotifications(session?.login ?? '', session?.token ?? '', weighTime, weighedToday);
      if (watchedToken === session?.token) return;
      stopWatching?.();
      watchedToken = session?.token;
      stopWatching = watchedToken
        ? watchFriends(watchedToken, () => native.refreshFriendNotifications())
        : undefined;
    },
    error: (error: unknown) => console.error('Android notification settings failed', error),
  });
}

// A description left unfinished (the app was minimised or reloaded) is finished and announced.
startDescribeResume(repos, (path) => void router.navigate(path));

// "Сегодня" follows the calendar when the app stays open overnight.
startTodayWatcher();
// No empty strip between the tab bar and the phone keyboard.
startKeyboardWatcher();
// After the phone resumes the app, a broken layout (shifted sideways, blank strip) is repaired.
startResumeGuard(browserEnv());
// Pinching and double-tap do not zoom the screen.
startNoZoom();
// A forgotten error in the background must not pass unnoticed.
window.addEventListener('unhandledrejection', (e) => {
  console.error('Unhandled rejection', e.reason);
  // Cancelled requests and interrupted media are not failures.
  if ((e.reason as { name?: string } | undefined)?.name === 'AbortError') return;
  toast({ text: ru.common.somethingWrong });
});

const root = document.getElementById('root');
if (!root) throw new Error('Root element not found');

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
