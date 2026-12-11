import type { CSSProperties } from 'react';
import type { Season } from './scene';
import styles from './season.module.css';

/** Fixed positions keep the scene steady as the clock and diary update. */
function particles(count: number, seed: number) {
  let state = seed;
  const random = () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
  return Array.from({ length: count }, (_, i) => {
    const size = 2 + random() * 4;
    return {
      left: `${6 + random() * 88}%`,
      '--rest-top': `${8 + random() * 78}%`,
      '--size': `${size}px`,
      '--drift': `${(random() - 0.5) * 64}px`,
      animationDuration: `${13 + random() * 13}s`,
      animationDelay: `${-i * 3.3}s`,
    } as CSSProperties;
  });
}
const stars = particles(14, 7);
const flakes = particles(9, 31);

export function Stars({ opacity }: { opacity: number }) {
  if (opacity <= 0) return null;
  return (
    <div className={styles.stars} style={{ opacity }} aria-hidden="true">
      {stars.map((style, i) => (
        <i key={i} style={style} />
      ))}
    </div>
  );
}

export function SeasonLayer({ season, night }: { season: Season; night: boolean }) {
  return (
    <div
      className={`${styles.season} ${styles[season]} ${season === 'summer' && night ? styles.fireflies : ''}`}
      aria-hidden="true"
      data-season={season}
    >
      {(season !== 'summer' || night) && flakes.map((style, i) => <i key={i} style={style} />)}
    </div>
  );
}
