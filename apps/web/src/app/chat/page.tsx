"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "./page.module.css";

type Source = { type: "kb" | "db"; ref: string; title: string };
type TaskStatus = "QUEUED" | "PROCESSING" | "RETRYING" | "COMPLETED" | "FAILED";
type AssistantTask = {
  id: string;
  status: TaskStatus;
  attempts: number;
  maxAttempts: number;
  availableAt: string;
  lastErrorCode: string | null;
};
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
  sequence: string;
  role: "USER" | "ASSISTANT" | "MANAGER" | "SYSTEM";
  text: string;
  sentAt: string;
  meta: { sources?: Source[]; confirmationCard?: ConfirmationCard } | null;
  assistantTask?: AssistantTask | null;
};
type Conversation = {
  id: string;
  status: "AI_ACTIVE" | "WAITING_FOR_MANAGER" | "MANAGER_ACTIVE";
  messages: ChatMessage[];
};
type SendResponse = {
  conversationId: string;
  messages: ChatMessage[];
  task: AssistantTask | null;
  duplicate: boolean;
  accepted: boolean;
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const activeTaskStatuses = new Set<TaskStatus>(["QUEUED", "PROCESSING", "RETRYING"]);

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const merged = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) merged.set(message.id, message);
  return [...merged.values()].sort((a, b) => {
    const left = BigInt(a.sequence);
    const right = BigInt(b.sequence);
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

function taskLabel(task: AssistantTask) {
  switch (task.status) {
    case "QUEUED":
      return "В очереди на ответ";
    case "PROCESSING":
      return "Помощник готовит ответ";
    case "RETRYING":
      return `Повторная попытка ${task.attempts} из ${task.maxAttempts}`;
    case "COMPLETED":
      return "Ответ подготовлен";
    case "FAILED":
      return "Не удалось получить ответ";
  }
}

export default function ChatPage() {
  const router = useRouter();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [actingOnChange, setActingOnChange] = useState<string | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  const requestRef = useRef<{ id: string; text: string } | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const applyMessages = useCallback((incoming: ChatMessage[]) => {
    const next = mergeMessages(messagesRef.current, incoming);
    messagesRef.current = next;
    setConversation((current) => current ? { ...current, messages: next } : current);
  }, []);

  const loadConversation = useCallback(async () => {
    const auth = await fetch(`${apiUrl}/auth/me`, { credentials: "include" });
    if (auth.status === 401) {
      router.replace("/login");
      return;
    }
    if (!auth.ok) throw new Error("Не удалось проверить сессию.");

    const response = await fetch(`${apiUrl}/chat/conversation`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Не удалось загрузить диалог.");
    const result = (await response.json()) as Conversation;
    messagesRef.current = result.messages;
    setConversation(result);
  }, [router]);

  useEffect(() => {
    let active = true;
    void loadConversation()
      .catch(() => {
        if (active) setError("Не удалось загрузить чат. Обновите страницу.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [loadConversation]);

  // Poll for newly created assistant/system messages.
  useEffect(() => {
    if (!conversation?.id) return;
    let active = true;
    let busy = false;

    const refresh = async () => {
      if (busy) return;
      busy = true;
      try {
        const after = messagesRef.current.at(-1)?.id;
        const query = after ? `?after=${encodeURIComponent(after)}` : "";
        const response = await fetch(`${apiUrl}/chat/messages${query}`, {
          credentials: "include",
          cache: "no-store",
        });
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) return;
        const incoming = (await response.json()) as ChatMessage[];
        if (active && incoming.length) applyMessages(incoming);
      } catch {
        // Polling is best-effort; do not turn a transient refresh issue into
        // a send failure or interrupt the customer's draft.
      } finally {
        busy = false;
      }
    };

    const timer = window.setInterval(() => void refresh(), 2_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [conversation?.id, applyMessages, router]);

  // Poll all outstanding assistant task states in one authenticated request.
  useEffect(() => {
    if (!conversation?.messages.length) return;
    const pending = conversation.messages
      .map((message) => message.assistantTask)
      .filter((task): task is AssistantTask =>
        Boolean(task && activeTaskStatuses.has(task.status)),
      );
    if (!pending.length) return;

    let active = true;
    let busy = false;
    const refreshTasks = async () => {
      if (busy) return;
      busy = true;
      try {
        const ids = [...new Set(pending.map((task) => task.id))];
        const response = await fetch(
          `${apiUrl}/chat/tasks?ids=${encodeURIComponent(ids.join(","))}`,
          { credentials: "include", cache: "no-store" },
        );
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) return;
        const updates = (await response.json()) as AssistantTask[];
        if (!active) return;

        const updatesById = new Map(updates.map((task) => [task.id, task] as const));
        let changed = false;
        const next = messagesRef.current.map((message) => {
          const currentTask = message.assistantTask;
          if (!currentTask) return message;
          const updated = updatesById.get(currentTask.id);
          if (!updated) return message;
          const same =
            currentTask.status === updated.status &&
            currentTask.attempts === updated.attempts &&
            currentTask.maxAttempts === updated.maxAttempts &&
            currentTask.availableAt === updated.availableAt &&
            currentTask.lastErrorCode === updated.lastErrorCode;
          if (same) return message;
          changed = true;
          return { ...message, assistantTask: updated };
        });
        if (changed) {
          messagesRef.current = next;
          setConversation((current) =>
            current ? { ...current, messages: next } : current,
          );
        }
      } catch {
        // Task state will be checked again on the next poll.
      } finally {
        busy = false;
      }
    };

    const timer = window.setInterval(() => void refreshTasks(), 1_000);
    void refreshTasks();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [conversation?.messages, router]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [conversation?.messages.length]);

  async function handleChangeAction(actionId: string, operation: "confirm" | "cancel") {
    if (actingOnChange) return;
    setActingOnChange(actionId);
    setError("");
    try {
      const response = await fetch(
        `${apiUrl}/actions/${encodeURIComponent(actionId)}/${operation}`,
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
        throw new Error(response.status === 409
          ? "Данные или права изменились. Проверьте обновлённый статус карточки."
          : "Не удалось выполнить действие. Попробуйте ещё раз.");
      }

      const status: ConfirmationCard["status"] =
        operation === "confirm" ? "CONFIRMED" : "CANCELLED";
      const update = (messages: ChatMessage[]): ChatMessage[] =>
        messages.map((message): ChatMessage => {
          const card = message.meta?.confirmationCard;
          if (!card || card.actionId !== actionId) return message;

          const confirmationCard: ConfirmationCard = {
            ...card,
            status,
            ...(operation === "confirm" && result ? {
              result: {
                changed: result.changed ?? [],
                pending: result.pending ?? [],
                jobId: result.jobId ?? null,
              },
            } : {}),
          };

          return {
            ...message,
            meta: {
              ...(message.meta ?? {}),
              confirmationCard,
            },
          };
        });
      messagesRef.current = update(messagesRef.current);
      setConversation((current) => current ? { ...current, messages: update(current.messages) } : current);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Не удалось выполнить действие.");
    } finally {
      setActingOnChange(null);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;

    const requestId = requestRef.current?.text === text
      ? requestRef.current.id
      : crypto.randomUUID();
    requestRef.current = { id: requestId, text };
    setSending(true);
    setError("");

    try {
      const response = await fetch(`${apiUrl}/chat/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text, clientMessageId: requestId }),
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      const result = (await response.json().catch(() => null)) as SendResponse | null;
      if (!response.ok || !result?.accepted) {
        throw new Error(response.status === 429
          ? "Слишком много сообщений подряд. Подождите немного и повторите."
          : "Не удалось подтвердить приём сообщения. Текст остался в поле.");
      }

      applyMessages(result.messages);
      setDraft("");
      requestRef.current = null;
      requestAnimationFrame(() => {
        if (composerRef.current) composerRef.current.style.height = "auto";
      });
    } catch (sendError) {
      setError(sendError instanceof Error
        ? sendError.message
        : "Не удалось отправить сообщение. Текст остался в поле.");
    } finally {
      setSending(false);
      composerRef.current?.focus();
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    setError("");
    const input = composerRef.current;
    if (input) {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.panel} aria-labelledby="chat-title">
        <header className={styles.header}>
          <div className={styles.heading}>
            <p className={styles.brand}>Loza365 <span>·</span> Поддержка</p>
            <h1 id="chat-title">Диалог</h1>
          </div>
          <div className={styles.headerActions}>
            <span className={styles.secureLabel}>Защищённый чат</span>
            <a href="/login" className={styles.back}>Сменить профиль</a>
          </div>
        </header>

        {conversation && (
          <div className={styles.conversationBar}>
            <span className={styles.statusDot} />
            <span>{conversation.status === "AI_ACTIVE" ? "Виртуальный помощник" : "Поддержка менеджера"}</span>
            <span className={styles.conversationHint}>Обычно отвечаем быстро</span>
          </div>
        )}

        {error && <p className={styles.error} role="alert">{error}</p>}

        <div className={styles.messages} aria-live="polite" aria-busy={loading}>
          {loading ? (
            <p className={styles.placeholder}>Загружаем историю диалога…</p>
          ) : conversation?.messages.length ? (
            conversation.messages.map((message) => (
              <article
                className={[
                  styles.message,
                  message.role === "USER" ? styles.userMessage : "",
                  message.role === "SYSTEM" ? styles.systemMessage : "",
                ].filter(Boolean).join(" ")}
                key={message.id}
              >
                <div className={styles.messageMeta}>
                  <span className={styles.role}>
                    {message.role === "USER" ? "Вы" : message.role === "MANAGER" ? "Менеджер" : message.role === "SYSTEM" ? "Система" : "Помощник"}
                  </span>
                  <time dateTime={message.sentAt}>
                    {new Date(message.sentAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
                  </time>
                </div>
                <p className={styles.text}>{message.text}</p>

                {message.assistantTask && (
                  <div className={styles.taskStatus} data-state={message.assistantTask.status.toLowerCase()}>
                    {activeTaskStatuses.has(message.assistantTask.status) && <span className={styles.spinner} />}
                    {taskLabel(message.assistantTask)}
                    {message.assistantTask.status === "RETRYING" && (
                      <span className={styles.taskHint}>Не нужно отправлять сообщение повторно</span>
                    )}
                  </div>
                )}

                {message.meta?.sources && message.meta.sources.length > 0 && (
                  <div className={styles.sources}>
                    <span>Источники</span>
                    <ul>{message.meta.sources.map((source) => (
                      <li key={`${source.type}:${source.ref}`}>{source.title}</li>
                    ))}</ul>
                  </div>
                )}

                {message.meta?.confirmationCard && (
                  <section className={styles.confirmation} aria-label="Подтверждение изменения">
                    <div className={styles.confirmationHeader}>
                      <strong>Подтвердите изменение</strong>
                      <span className={styles.confirmationStatus}>
                        {message.meta.confirmationCard.status === "PENDING" ? "Ожидает подтверждения"
                          : message.meta.confirmationCard.status === "CONFIRMED" ? "Подтверждено"
                          : message.meta.confirmationCard.status === "CANCELLED" ? "Отменено"
                          : message.meta.confirmationCard.status === "EXPIRED" ? "Срок истёк" : "Не выполнено"}
                      </span>
                    </div>
                    <p className={styles.confirmationLabel}>{message.meta.confirmationCard.label}</p>
                    <dl className={styles.confirmationDiff}>
                      <div><dt>Было</dt><dd>{message.meta.confirmationCard.oldValue ?? "Не указано"}</dd></div>
                      <div><dt>Станет</dt><dd>{message.meta.confirmationCard.newValue}</dd></div>
                    </dl>
                    {message.meta.confirmationCard.pdfReissue && (
                      <p className={styles.confirmationNote}>После подтверждения задача на обновление PDF будет поставлена в очередь.</p>
                    )}
                    {message.meta.confirmationCard.status === "PENDING" ? (
                      <>
                        <p className={styles.confirmationExpiry}>
                          Действует до {new Date(message.meta.confirmationCard.expiresAt).toLocaleTimeString("ru-RU", {
                            hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow",
                          })} МСК.
                        </p>
                        <div className={styles.confirmationActions}>
                          <button type="button" onClick={() => handleChangeAction(message.meta!.confirmationCard!.actionId, "confirm")} disabled={actingOnChange !== null}>
                            {actingOnChange === message.meta.confirmationCard.actionId ? "Обрабатываем…" : "Подтвердить"}
                          </button>
                          <button type="button" className={styles.cancelAction} onClick={() => handleChangeAction(message.meta!.confirmationCard!.actionId, "cancel")} disabled={actingOnChange !== null}>Отменить</button>
                        </div>
                      </>
                    ) : (
                      <div className={styles.confirmationResult}>
                        {message.meta.confirmationCard.result?.changed?.map((line) => <p key={line}>{line}</p>)}
                        {message.meta.confirmationCard.result?.pending?.map((line) => <p key={line}>{line}</p>)}
                      </div>
                    )}
                  </section>
                )}
              </article>
            ))
          ) : (
            <div className={styles.emptyState}>
              <span className={styles.emptyMark}>L</span>
              <strong>Чем можем помочь?</strong>
              <p>Напишите вопрос о заказе, сертификате или услуге.</p>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <form className={styles.composer} onSubmit={sendMessage}>
          <div className={styles.composerField}>
            <label className={styles.srOnly} htmlFor="chat-message">Сообщение</label>
            <textarea
              ref={composerRef}
              id="chat-message"
              value={draft}
              maxLength={2_000}
              onChange={(event) => handleDraftChange(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder={conversation?.status === "AI_ACTIVE" ? "Напишите сообщение…" : "Напишите сообщение менеджеру…"}
              disabled={loading || sending}
              rows={1}
            />
            <div className={styles.composerMeta}>
              <span>Enter — отправить · Shift + Enter — новая строка</span>
              <span>{draft.length.toLocaleString("ru-RU")} / 2 000</span>
            </div>
          </div>
          <button type="submit" className={styles.sendButton} disabled={loading || sending || !draft.trim()}>
            {sending ? <><span className={styles.buttonSpinner} /> Отправляем</> : "Отправить"}
            {!sending && <span aria-hidden="true">↗</span>}
          </button>
        </form>
      </section>
    </main>
  );
}
