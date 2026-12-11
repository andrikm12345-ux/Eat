import { useSky } from './useSky';
import type { ReactNode } from 'react';
import styles from './sky.module.css';

export function SkyHeader({
  children,
  label,
  labelledBy,
  className,
}: {
  children: ReactNode;
  label?: string;
  labelledBy?: string;
  className?: string;
}) {
  const { style, tone } = useSky();
  return (
    <section
      className={`${styles.sky} ${className ?? ''}`}
      data-sky={tone}
      style={style}
      aria-label={label}
      aria-labelledby={labelledBy}
    >
      <div className={styles.content}>{children}</div>
    </section>
  );
}
