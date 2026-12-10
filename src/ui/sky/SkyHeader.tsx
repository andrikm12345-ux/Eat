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
  return (
    <section
      className={`${styles.sky} ${className ?? ''}`}
      aria-label={label}
      aria-labelledby={labelledBy}
    >
      <div className={styles.content}>{children}</div>
    </section>
  );
}
