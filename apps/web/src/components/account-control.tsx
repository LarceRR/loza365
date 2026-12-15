"use client";

import { ChevronDown, LogOut } from "lucide-react";
import styles from "./account-control.module.css";

type AccountControlProps = {
  fullName: string;
  role?: "CLIENT" | "MANAGER";
  onSignOut: () => void;
  signingOut?: boolean;
};

function initials(fullName: string): string {
  const parts = fullName.trim().split(/[ ]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 1).toLocaleUpperCase("ru-RU");
  return parts.slice(0, 2).map((part) => part.slice(0, 1).toLocaleUpperCase("ru-RU")).join("");
}

function displayName(fullName: string): string {
  const parts = fullName.trim().split(/[ ]+/).filter(Boolean);
  if (parts.length <= 1) return fullName;
  return parts[0] + " " + parts.slice(1, 3).map((part) => part.slice(0, 1) + ".").join(" ");
}

export function AccountControl({ fullName, onSignOut, signingOut = false }: AccountControlProps) {
  return (
    <details className={styles.control}>
      <summary className={styles.trigger} aria-label={`Профиль: ${fullName}`}>
        <span className={styles.avatar} aria-hidden="true">{initials(fullName)}</span>
        <span className={styles.identity}><strong title={fullName}>{displayName(fullName)}</strong></span>
        <ChevronDown size={15} aria-hidden="true" className={styles.chevron} />
      </summary>
      <div className={styles.menu}>
        <span className={styles.menuName}>{fullName}</span>
        <button type="button" className={styles.signOut} onClick={onSignOut} disabled={signingOut}>
          <LogOut size={15} aria-hidden="true" />
          {signingOut ? "Выходим…" : "Выйти"}
        </button>
      </div>
    </details>
  );
}
