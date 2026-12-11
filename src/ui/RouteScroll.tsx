import { useLayoutEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigationType } from 'react-router';

/** Restore history entries after their local data has made the page tall enough. */
export function RouteScroll() {
  const { key, pathname, hash } = useLocation();
  const navigation = useNavigationType();
  const positions = useRef(new Map<string, number>());
  const previousPath = useRef<string>(undefined);

  useLayoutEffect(() => {
    const original = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    return () => {
      history.scrollRestoration = original;
    };
  }, []);

  useLayoutEffect(() => {
    const pathChanged = previousPath.current !== pathname;
    previousPath.current = pathname;
    const target = navigation === 'POP' ? positions.current.get(key) : undefined;
    let pending = target !== undefined || !!hash;
    const remember = () => {
      if (!pending) {
        positions.current.set(key, window.scrollY);
        if (positions.current.size > 150) {
          const oldest = positions.current.keys().next().value;
          if (oldest !== undefined) positions.current.delete(oldest);
        }
      }
    };

    const stop = () => {
      pending = false;
      observer?.disconnect();
      window.clearTimeout(timeout);
      remember();
    };

    const restore = () => {
      if (target !== undefined) {
        window.scrollTo({ left: 0, top: target, behavior: 'instant' });
        if (Math.abs(window.scrollY - target) < 2) stop();
      } else {
        const anchor = document.getElementById(decodeAnchor(hash));
        if (anchor) {
          anchor.scrollIntoView();
          stop();
        }
      }
    };
    const observer =
      pending && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(restore) : undefined;
    // Bound the wait for offline pages and removed anchors. Input cancels it immediately.
    const timeout = pending ? window.setTimeout(stop, 2000) : 0;
    const inputEvents = ['pointerdown', 'wheel', 'touchstart', 'keydown'] as const;
    window.addEventListener('scroll', remember, { passive: true });
    // A link can be activated before Safari dispatches the queued scroll event.
    // Capture the current position before the navigation handler runs.
    window.addEventListener('click', stop, { capture: true, passive: true });
    if (pathChanged) window.scrollTo({ left: 0, top: 0, behavior: 'instant' });
    if (pending) {
      observer?.observe(document.getElementById('root') ?? document.body);
      for (const event of inputEvents) window.addEventListener(event, stop, { passive: true });
      restore();
    } else {
      remember();
    }

    return () => {
      observer?.disconnect();
      window.clearTimeout(timeout);
      window.removeEventListener('scroll', remember);
      window.removeEventListener('click', stop, true);
      for (const event of inputEvents) window.removeEventListener(event, stop);
    };
  }, [key, pathname, hash, navigation]);

  return <Outlet />;
}

function decodeAnchor(hash: string) {
  try {
    return decodeURIComponent(hash.slice(1));
  } catch {
    return hash.slice(1);
  }
}
