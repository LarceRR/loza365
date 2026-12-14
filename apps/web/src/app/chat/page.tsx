"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "./page.module.css";

type Source = { type: "kb" | "db"; ref: string; title: string };
type ChatMessage = {
  id: string;
  role: "USER" | "ASSISTANT" | "MANAGER" | "SYSTEM";
  text: string;
  sentAt: string;
  meta: { sources?: Source[] } | null;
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
