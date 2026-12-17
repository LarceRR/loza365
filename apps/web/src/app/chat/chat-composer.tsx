"use client";

import type { FormEvent, KeyboardEvent, RefObject } from "react";
import { Send } from "lucide-react";
import type { Conversation } from "./chat.types";
import styles from "./page.module.css";

type Props = {
  conversation: Conversation | null;
  draft: string;
  loading: boolean;
  sending: boolean;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onDraftChange: (value: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
};

export function ChatComposer({
  conversation,
  draft,
  loading,
  sending,
  composerRef,
  onSubmit,
  onDraftChange,
  onKeyDown,
}: Props) {
  return (
        <form className={styles.composer} onSubmit={onSubmit}>
          <div className={styles.composerField}>
            <label className={styles.srOnly} htmlFor="chat-message">Сообщение</label>
            <textarea
              ref={composerRef}
              id="chat-message"
              value={draft}
              maxLength={2_000}
              onChange={(event) => onDraftChange(event.target.value)}
              onKeyDown={onKeyDown}
              placeholder={conversation?.status === "AI_ACTIVE" ? "Расскажите о вашей проблеме" : "Напишите сообщение менеджеру"}
              disabled={loading || sending}
              rows={1}
            />
            <div className={styles.composerMeta}>
              {2_000 - draft.length <= 200 && <span>Осталось {2_000 - draft.length} символов</span>}
            </div>
          </div>
          <button
            type="submit"
            className={styles.sendButton}
            disabled={loading || sending || !draft.trim()}
            aria-label={sending ? "Отправляем сообщение" : "Отправить сообщение"}
            title={sending ? "Отправляем сообщение" : "Отправить сообщение"}
          >
            {sending
              ? <span className={styles.buttonSpinner} aria-hidden="true" />
              : <Send size={21} strokeWidth={1.9} aria-hidden="true" />}
          </button>
        </form>
  );
}
