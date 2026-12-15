import styles from "./brand-lockup.module.css";

type BrandLockupProps = {
  descriptor?: string;
  compact?: boolean;
};

export function BrandLockup({
  descriptor = "Поддержка",
  compact = false,
}: BrandLockupProps) {
  return (
    <div className={compact ? styles.lockupCompact : styles.lockup}>
      <span
        className={styles.mark}
        role="img"
        aria-label="Знак Loza365"
      />
      <span className={styles.wordmark}>
        <strong>Loza365</strong>
        {descriptor && <span>{descriptor}</span>}
      </span>
    </div>
  );
}
