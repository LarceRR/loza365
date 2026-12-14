"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "./page.module.css";

type Source = { type: "kb" | "db"; ref: string; title: string };
type ConfirmationCard = {
  actionId: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "FAILED";
  label: string;
  oldValue: string | null;
  newValue: string;
  pdfReissue: boolean;
  expiresAt: string;
  result?: { changed: string[]; pending: string[]; jobId: string | null };
};
type ChatMessage = {
  id: string;
  role: "USER" | "ASSISTANT" | "MANAGER" | "SYSTEM";
  text: string;
  sentAt: string;
  meta: { sources?: Source[]; confirmationCard?: ConfirmationCard } | null;
};
type Conversation = {
  id: string;
  status: "AI_ACTIVE" | "WAITING_FOR_MANAGER" | "MANAGER_ACTIVE";
  messages: ChatMessage[];
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export default function ChatPage() {
  const router = useRouter();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [actingOnChange, setActingOnChange] = useState<string | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);

  const loadConversation = useCallback(async () => {
    const auth = await fetch(`${apiUrl}/auth/me`, { credentials: "include" });
    if (auth.status === 401) {
      router.replace("/login");
      return;
    }
    if (!auth.ok) throw new Error("Не удалось проверить сессию.");
    const response = await fetch(`${apiUrl}/chat/conversation`, {
      credentials: "include",
    });
    if (!response.ok) throw new Error("Не удалось загрузить диалог.");
    const result = (await response.json()) as Conversation;
    messagesRef.current = result.messages;
    setConversation(result);
  }, [router]);

  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(loadConversation)
      .catch(() => {
        if (active) setError("Не удалось загрузить чат. Обновите страницу.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadConversation]);

  useEffect(() => {
    const conversationId = conversation?.id;
    if (!conversationId) return;
    let active = true;
    const timer = window.setInterval(() => {
      const after = messagesRef.current.at(-1)?.id;
      const query = after ? `?after=${encodeURIComponent(after)}` : "";
      void fetch(`${apiUrl}/chat/messages${query}`, { credentials: "include" })
        .then(async (response) => {
          if (response.status === 401) {
            router.replace("/login");
            return [];
          }
          if (!response.ok) throw new Error("Не удалось обновить сообщения.");
          return (await response.json()) as ChatMessage[];
        })
        .then((messages) => {
          if (!active || messages.length === 0) return;
          const known = new Set(messagesRef.current.map(({ id }) => id));
          const next = messages.filter(({ id }) => !known.has(id));
          if (next.length === 0) return;
          messagesRef.current = [...messagesRef.current, ...next];
          setConversation((current) =>
            current ? { ...current, messages: messagesRef.current } : current,
          );
        })
        .catch(() => {
          if (active) setError("Не удалось обновить сообщения.");
        });
    }, 3_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [conversation?.id, router]);

  async function handleChangeAction(
    actionId: string,
    operation: "confirm" | "cancel",
  ) {
    if (actingOnChange) return;
    setActingOnChange(actionId);
    setError("");
    try {
      const response = await fetch(
        apiUrl + "/actions/" + encodeURIComponent(actionId) + "/" + operation,
        { method: "POST", credentials: "include" },
      );
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const result = (await response.json().catch(() => null)) as
        | { changed?: string[]; pending?: string[]; jobId?: string | null }
        | null;
      if (!response.ok) {
        await loadConversation().catch(() => undefined);
        throw new Error(
          response.status === 409
            ? "Данные или права изменились. Проверьте обновлённый статус карточки."
            : "Не удалось выполнить действие. Попробуйте ещё раз.",
        );
      }

      const status = operation === "confirm" ? "CONFIRMED" : "CANCELLED";
      const update = (messages: ChatMessage[]) =>
        messages.map((message) => {
          const card = message.meta?.confirmationCard;
          if (!card || card.actionId !== actionId) return message;
          return {
            ...message,
            meta: {
              ...(message.meta ?? {}),
              confirmationCard: {
                ...card,
                status,
                ...(operation === "confirm" && result
                  ? {
                      result: {
                        changed: result.changed ?? [],
                        pending: result.pending ?? [],
                        jobId: result.jobId ?? null,
                      },
                    }
                  : {}),
              },
            },
          };
        });
      messagesRef.current = update(messagesRef.current);
      setConversation((current) =>
        current ? { ...current, messages: update(current.messages) } : current,
      );
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "Не удалось выполнить действие.",
      );
    } finally {
      setActingOnChange(null);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    try {
      const response = await fetch(`${apiUrl}/chat/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text }),
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error("Не удалось отправить сообщение.");
      const result = (await response.json()) as {
        messages: ChatMessage[];
      };
      const known = new Set(messagesRef.current.map(({ id }) => id));
      const next = result.messages.filter(({ id }) => !known.has(id));
      messagesRef.current = [...messagesRef.current, ...next];
      setConversation((current) =>
        current ? { ...current, messages: messagesRef.current } : current,
      );
      setDraft("");
    } catch {
      setError("Не удалось отправить сообщение. Попробуйте ещё раз.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.panel} aria-labelledby="chat-title">
        <header className={styles.header}>
          <div>
            <p className={styles.brand}>Loza365 · Поддержка</p>
            <h1 id="chat-title">Диалог</h1>
          </div>
          <a href="/login" className={styles.back}>
            Сменить профиль
          </a>
        </header>
        {conversation && (
          <p className={styles.mode} role="status">
            {conversation.status === "AI_ACTIVE"
              ? "Вам отвечает помощник"
              : "Вам отвечает менеджер"}
          </p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.messages} aria-live="polite">
          {loading ? (
            <p className={styles.placeholder}>Загружаем диалог…</p>
          ) : conversation?.messages.length ? (
            conversation.messages.map((message) => (
              <article
                className={`${styles.message} ${
                  message.role === "USER" ? styles.userMessage : ""
                }`}
                key={message.id}
              >
                <p className={styles.role}>
                  {message.role === "USER"
                    ? "Вы"
                    : message.role === "MANAGER"
                      ? "Менеджер"
                      : "Помощник"}
                </p>
                <p className={styles.text}>{message.text}</p>
                {message.meta?.sources && message.meta.sources.length > 0 && (
                  <div className={styles.sources}>
                    <span>Источники</span>
                    <ul>
                      {message.meta.sources.map((source) => (
                        <li key={`${source.type}:${source.ref}`}>
                          {source.title}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {message.meta?.confirmationCard && (
                  <section className={styles.confirmation} aria-label="Подтверждение изменения">
                    <div className={styles.confirmationHeader}>
                      <strong>Подтвердите изменение</strong>
                      <span className={styles.confirmationStatus}>
                        {message.meta.confirmationCard.status === "PENDING"
                          ? "Ожидает подтверждения"
                          : message.meta.confirmationCard.status === "CONFIRMED"
                            ? "Подтверждено"
                            : message.meta.confirmationCard.status === "CANCELLED"
                              ? "Отменено"
                              : message.meta.confirmationCard.status === "EXPIRED"
                                ? "Срок истёк"
                                : "Не выполнено"}
                      </span>
                    </div>
                    <p className={styles.confirmationLabel}>
                      {message.meta.confirmationCard.label}
                    </p>
                    <dl className={styles.confirmationDiff}>
                      <div>
                        <dt>Было</dt>
                        <dd>{message.meta.confirmationCard.oldValue ?? "Не указано"}</dd>
                      </div>
                      <div>
                        <dt>Станет</dt>
                        <dd>{message.meta.confirmationCard.newValue}</dd>
                      </div>
                    </dl>
                    {message.meta.confirmationCard.pdfReissue && (
                      <p className={styles.confirmationNote}>
                        После подтверждения задача на обновление PDF будет поставлена в очередь.
                      </p>
                    )}
                    {message.meta.confirmationCard.status === "PENDING" ? (
                      <>
                        <p className={styles.confirmationExpiry}>
                          Действует до {new Date(message.meta.confirmationCard.expiresAt).toLocaleTimeString("ru-RU", {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone: "Europe/Moscow",
                          })} МСК.
                        </p>
                        <div className={styles.confirmationActions}>
                          <button
                            type="button"
                            onClick={() => handleChangeAction(message.meta!.confirmationCard!.actionId, "confirm")}
                            disabled={actingOnChange !== null}
                          >
                            {actingOnChange === message.meta.confirmationCard.actionId
                              ? "Обрабатываем…"
                              : "Подтвердить"}
                          </button>
                          <button
                            type="button"
                            className={styles.cancelAction}
                            onClick={() => handleChangeAction(message.meta!.confirmationCard!.actionId, "cancel")}
                            disabled={actingOnChange !== null}
                          >
                            Отменить
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className={styles.confirmationResult}>
                        {message.meta.confirmationCard.result?.changed?.map((line) => (
                          <p key={line}>{line}</p>
                        ))}
                        {message.meta.confirmationCard.result?.pending?.map((line) => (
                          <p key={line}>{line}</p>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </article>
            ))
          ) : (
            <p className={styles.placeholder}>Напишите, чем мы можем помочь.</p>
          )}
        </div>
        <form className={styles.composer} onSubmit={sendMessage}>
          <label className={styles.srOnly} htmlFor="chat-message">
            Сообщение
          </label>
          <textarea
            id="chat-message"
            value={draft}
            maxLength={2_000}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={
              conversation?.status === "AI_ACTIVE"
                ? "Напишите сообщение…"
                : "Вам отвечает менеджер"
            }
            disabled={loading || sending}
            rows={3}
          />
          <button type="submit" disabled={loading || sending || !draft.trim()}>
            {sending ? "Отправляем…" : "Отправить"}
          </button>
        </form>
      </section>
    </main>
  );
}
