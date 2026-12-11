import type { CSSProperties } from 'react';
import { lightness, seasonOf, skyAt } from '../../features/today/scene';
import { useEffect, useState } from 'react';

/** The clock, refreshed every minute: the "now" mark follows it. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const id = setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return now;
}

export function useSky() {
  const now = useNow();
  const sky = skyAt(now.getHours() + now.getMinutes() / 60);
  const style = {
    '--sky-top': sky.top,
    '--sky-mid': sky.mid,
    '--sky-bottom': sky.bottom,
    // Keep the darker edge of sunrise readable while the midday palette stays saturated.
    '--sky-day-mix': `${Math.max(30, Math.min(50, 85 - 80 * lightness(sky.top)))}%`,
  } as CSSProperties;
  return {
    sky,
    style,
    season: seasonOf(now.getMonth()),
    tone: sky.dark ? 'dark' : 'light',
  } as const;
}

export function useTopColor(color: string) {
  useEffect(() => {
    const root = document.documentElement;
    const metas = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')];
    const previous = metas.map((meta) => meta.content);
    root.style.setProperty('--top-color', color);
    for (const meta of metas) meta.content = color;
    return () => {
      root.style.removeProperty('--top-color');
      metas.forEach((meta, i) => {
        meta.content = previous[i] ?? meta.content;
      });
    };
  }, [color]);
}
