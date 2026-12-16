"use client";

import { Headset } from "lucide-react";
import { AccountControl } from "../../components/account-control";
import type { Conversation, SessionUser } from "./chat.types";
import styles from "./page.module.css";

type Props = {
  conversation: Conversation | null;
  currentUser: SessionUser | null;
  signingOut: boolean;
  requestingManager: boolean;
  loading: boolean;
  sending: boolean;
  connectionIssue: boolean;
  onSignOut: () => void;
  onRequestManager: () => void;
};

export function ChatHeader({
  conversation,
  currentUser,
  signingOut,
  requestingManager,
  loading,
  sending,
  connectionIssue,
  onSignOut,
  onRequestManager,
}: Props) {
  return (
        <header className={styles.header}>
          <div className={styles.heading}>
            <span className={styles.chatBrandMark} aria-hidden="true" />
            <div className={styles.chatHeadingText}>
              <h1 id="chat-title">Поддержка Loza365</h1>
              <p className={`${styles.chatStatus} ${connectionIssue ? styles.chatStatusOffline : ""}`}>
                {connectionIssue
                  ? "Нет соединения. Переподключаемся…"
                  : conversation?.status === "WAITING_FOR_MANAGER" || conversation?.status === "MANAGER_ACTIVE"
                    ? "Менеджер уведомлён"
                    : "Ассистент отвечает сразу"}
              </p>
            </div>
          </div>
          <div className={styles.headerActions}>
            {conversation?.status === "AI_ACTIVE" ? (
              <button
                type="button"
                className={styles.managerButton}
                onClick={() => void onRequestManager()}
                disabled={requestingManager || loading || sending}
              >
                <Headset size={16} strokeWidth={1.8} aria-hidden="true" />
                <span>{requestingManager ? "Передаём…" : "Связаться с менеджером"}</span>
              </button>
            ) : conversation?.status === "WAITING_FOR_MANAGER" || conversation?.status === "MANAGER_ACTIVE" ? (
              <span className={styles.managerNotified}>Менеджер уведомлён</span>
            ) : null}
            {currentUser && (
              <AccountControl
                fullName={currentUser.fullName}
                onSignOut={() => void onSignOut()}
                signingOut={signingOut}
              />
            )}
          </div>
        </header>
  );
}
