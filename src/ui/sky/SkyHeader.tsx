import { useSky } from './useSky';
import { useEffect, useState, type ReactNode } from 'react';
import { SeasonLayer, Stars } from '../../features/today/SeasonLayer';
import type { Season } from '../../features/today/scene';
import styles from './sky.module.css';

export function SkyHeader({
  children,
  label,
  labelledBy,
  className,
  atmosphere = false,
}: {
  children: ReactNode;
  label?: string;
  labelledBy?: string;
  className?: string;
  atmosphere?: boolean;
}) {
  const { style, tone, season, sky } = useSky();
  return (
    <section
      className={`${styles.sky} ${className ?? ''}`}
      data-sky={tone}
      style={style}
      aria-label={label}
      aria-labelledby={labelledBy}
    >
      {atmosphere && <Atmosphere season={season} stars={sky.stars} />}
      <div className={styles.content}>{children}</div>
    </section>
  );
}

function Atmosphere({ season, stars }: { season: Season; stars: number }) {
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  return visible ? (
    <>
      <Stars opacity={stars} />
      <SeasonLayer season={season} night={stars > 0.5} />
    </>
  ) : null;
}
