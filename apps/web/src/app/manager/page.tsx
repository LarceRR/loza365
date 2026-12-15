"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, ClipboardList, Hand, MessageCircle, Send, UserRound } from "lucide-react";
import { AccountControl } from "../../components/account-control.js";
import { BrandLockup } from "../../components/brand-lockup.js";
import styles from "./page.module.css";

type SessionUser = { profileId: string; fullName: string; role: "CLIENT" | "MANAGER" };

type QueueTicket = {
  id: string;
  number: number;
  priority: "NORMAL" | "URGENT";
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED";
  createdAt: string;
  summary: string;
  assignedTo: string | null;
  assignee: { fullName: string } | null;
  conversation: {
    id: string;
    profileId: string;
    profile: { fullName: string };
    messages: { role: string; text: string; sentAt: string }[];
  };
};

type TicketDetail = QueueTicket & {
  facts: unknown;
  openQuestion: string;
  conversation: QueueTicket["conversation"] & {
    status: string;
    messages: {
      id: string;
      sequence: string;
      role: "USER" | "ASSISTANT" | "MANAGER" | "SYSTEM";
      text: string;
      sentAt: string;
      sender: { fullName: string } | null;
    }[];
  };
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export default function ManagerPage() {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [managerId, setManagerId] = useState<string | null>(null);
  const [tickets, setTickets] = useState<QueueTicket[]>([]);
  const [filter, setFilter] = useState<"ALL" | "OPEN" | "IN_PROGRESS">("ALL");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const messageRequestRef = useRef<{ id: string; text: string; ticketId: string } | null>(null);

  const loadQueue = useCallback(async () => {
    const response = await fetch(apiUrl + "/manager/tickets", {
      credentials: "include",
      cache: "no-store",
    });
    if (response.status === 401) {
      router.replace("/login");
      return;
    }
    if (response.status === 403) {
      router.replace("/chat");
      return;
    }
    if (!response.ok) throw new Error("Не удалось загрузить очередь обращений.");
    const result = (await response.json()) as QueueTicket[];
    setTickets(result);
    if (result.length === 0) setDetail(null);
    setSelectedId((current) => current && result.some((ticket) => ticket.id === current)
      ? current
      : result[0]?.id ?? null);
  }, [router]);

  const loadTicket = useCallback(async (ticketId: string) => {
    const response = await fetch(apiUrl + "/manager/tickets/" + encodeURIComponent(ticketId), {
      credentials: "include",
      cache: "no-store",
    });
    if (response.status === 401) {
      router.replace("/login");
      return;
    }
    if (!response.ok) throw new Error("Не удалось загрузить обращение.");
    setDetail((await response.json()) as TicketDetail);
  }, [router]);

  useEffect(() => {
    let active = true;
    async function initialize() {
      try {
        const response = await fetch(apiUrl + "/auth/me", { credentials: "include" });
        if (response.status === 401) {
          router.replace("/login");
          return;
        }
        if (!response.ok) throw new Error("Не удалось проверить сессию.");
        const result = await response.json() as { user?: SessionUser };
        if (result.user?.role !== "MANAGER") {
          router.replace("/chat");
          return;
        }
        if (active) {
          setManagerId(result.user.profileId);
          setCurrentUser(result.user);
          setAuthorized(true);
          await loadQueue();
        }
      } catch {
        if (active) setError("Не удалось открыть менеджерскую очередь.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => { active = false; };
  }, [router, loadQueue]);

  useEffect(() => {
    if (!authorized) return;
    const interval = window.setInterval(() => {
      void loadQueue().catch(() => undefined);
      if (selectedId) void loadTicket(selectedId).catch(() => undefined);
    }, 3_000);
    return () => window.clearInterval(interval);
  }, [authorized, selectedId, loadQueue, loadTicket]);

  useEffect(() => {
    if (!authorized || !selectedId) return;
    void loadTicket(selectedId).catch((reason) => {
      setError(reason instanceof Error ? reason.message : "Не удалось загрузить обращение.");
    });
  }, [authorized, selectedId, loadTicket]);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setError("");
    try {
      const response = await fetch(apiUrl + "/auth/logout", {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Не удалось завершить сеанс.");
      router.replace("/login");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось завершить сеанс.");
    } finally {
      setSigningOut(false);
    }
  }

  const visibleTickets = filter === "ALL"
    ? tickets
    : tickets.filter((ticket) => ticket.status === filter);

  async function claimTicket() {
    if (!detail) return;
    setError("");
    try {
      const response = await fetch(apiUrl + "/manager/tickets/" + encodeURIComponent(detail.id) + "/take", {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error(response.status === 409
        ? "Обращение уже взял другой менеджер."
        : "Не удалось взять обращение.");
      await Promise.all([loadQueue(), loadTicket(detail.id)]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось взять обращение.");
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || !draft.trim() || sending) return;
    setSending(true);
    setError("");
    const text = draft.trim();
    const clientMessageId = messageRequestRef.current?.text === text && messageRequestRef.current.ticketId === detail.id
      ? messageRequestRef.current.id
      : crypto.randomUUID();
    messageRequestRef.current = { id: clientMessageId, text, ticketId: detail.id };
    try {
      const response = await fetch(apiUrl + "/manager/tickets/" + encodeURIComponent(detail.id) + "/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          text,
          clientMessageId,
        }),
      });
      if (!response.ok) throw new Error(response.status === 409
        ? "Сначала возьмите обращение в работу."
        : "Не удалось отправить сообщение.");
      setDraft("");
      messageRequestRef.current = null;
      await Promise.all([loadQueue(), loadTicket(detail.id)]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось отправить сообщение.");
    } finally {
      setSending(false);
    }
  }

  async function resolveTicket() {
    if (!detail) return;
    setError("");
    try {
      const response = await fetch(apiUrl + "/manager/tickets/" + encodeURIComponent(detail.id) + "/resolve", {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error(response.status === 409
        ? "Закрыть обращение может только назначенный менеджер."
        : "Не удалось закрыть обращение.");
      setSelectedId(null);
      setDetail(null);
      await loadQueue();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось закрыть обращение.");
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.managerHeaderIdentity}>
          <BrandLockup descriptor="Поддержка" />
          <div className={styles.managerTitle}>
            <h1>Очередь менеджера</h1>
            <p className={styles.subtitle}>Открытые обращения и диалоги клиентов</p>
          </div>
        </div>
        {currentUser && (
          <AccountControl
            fullName={currentUser.fullName}
            role={currentUser.role}
            onSignOut={() => void signOut()}
            signingOut={signingOut}
          />
        )}
      </header>

      {error && <p className={styles.error} role="alert">{error}</p>}

      <div className={styles.workspace}>
        <aside className={styles.queue} aria-label="Очередь обращений">
          <div className={styles.queueHeader}>
            <h2 className={styles.managerQueueTitle}><ClipboardList size={17} strokeWidth={1.8} aria-hidden="true" />Обращения</h2>
            <span>{tickets.length}</span>
          </div>
          <div className={styles.queueFilter}>
            <label htmlFor="ticket-filter">Статус</label>
            <select
              id="ticket-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value as "ALL" | "OPEN" | "IN_PROGRESS")}
            >
              <option value="ALL">Все активные</option>
              <option value="OPEN">Ожидают</option>
              <option value="IN_PROGRESS">В работе</option>
            </select>
          </div>
          {loading ? (
            <p className={styles.empty}>Загружаем очередь…</p>
          ) : visibleTickets.length === 0 ? (
            <p className={styles.empty}>{tickets.length === 0 ? "Новых обращений нет." : "В этой группе нет обращений."}</p>
          ) : (
            <div className={styles.ticketList}>
              {visibleTickets.map((ticket) => (
                <button
                  type="button"
                  key={ticket.id}
                  className={selectedId === ticket.id ? styles.ticketActive : styles.ticket}
                  onClick={() => setSelectedId(ticket.id)}
                >
                  <span className={styles.ticketTop}>
                    <strong>#{ticket.number}</strong>
                    <span data-priority={ticket.priority}>{ticket.priority === "URGENT" ? <><AlertCircle size={12} aria-hidden="true" /> Срочно</> : "Обычное"}</span>
                  </span>
                  <span className={styles.ticketTitle}>{ticket.summary}</span>
                  <span className={styles.ticketClient}>{ticket.conversation.profile.fullName}</span>
                  <span className={styles.ticketBottom}>
                    <span>{ticket.status === "OPEN" ? "Ожидает" : "В работе"}</span>
                    <time>{formatTime(ticket.createdAt)}</time>
                  </span>
                </button>
              ))}
            </div>
          )}
        </aside>

        <section className={styles.detail} aria-label="Диалог с клиентом">
          {!detail ? (
            <div className={styles.detailEmpty}>
              <strong><MessageCircle size={20} aria-hidden="true" /> Выберите обращение</strong>
              <p>История диалога и данные обращения появятся здесь.</p>
            </div>
          ) : (
            <>
              <div className={styles.detailHeader}>
                <div>
                  <p className={styles.eyebrow}>ОБРАЩЕНИЕ #{detail.number}</p>
                  <h2>{detail.summary}</h2>
                  <p className={styles.clientLine}>
                    {detail.conversation.profile.fullName}
                  </p>
                </div>
                <span className={styles.status} data-status={detail.status}>
                  {detail.status === "OPEN" ? "Ожидает менеджера" : detail.status === "IN_PROGRESS" ? "В работе" : "Закрыто"}
                </span>
              </div>

              <div className={styles.facts}>
                <div>
                  <span className={styles.factLabel}>Что известно</span>
                  <ul>{toFacts(detail.facts).map((fact, index) => <li key={index}>{fact}</li>)}</ul>
                </div>
                <div>
                  <span className={styles.factLabel}>Нужно уточнить</span>
                  <p>{detail.openQuestion}</p>
                </div>
              </div>

              <div className={styles.messages} aria-live="polite">
                {detail.conversation.messages.map((message) => (
                  <article
                    key={message.id}
                    className={[
                      styles.message,
                      message.role === "USER" ? styles.clientMessage : "",
                      message.role === "MANAGER" ? styles.managerMessage : "",
                      message.role === "SYSTEM" ? styles.systemMessage : "",
                    ].filter(Boolean).join(" ")}
                  >
                    <div className={styles.messageMeta}>
                      <strong>{message.role === "USER" ? detail.conversation.profile.fullName
                        : message.role === "MANAGER" ? message.sender?.fullName ?? "Менеджер"
                        : message.role === "SYSTEM" ? "Поддержка" : "Ассистент"}</strong>
                      <time>{formatTime(message.sentAt)}</time>
                    </div>
                    <p>{message.text}</p>
                  </article>
                ))}
              </div>

              {detail.status === "OPEN" && (
                <div className={styles.actions}>
                  <button type="button" className={styles.primary} onClick={() => void claimTicket()}>
                    <Hand size={16} aria-hidden="true" /> Взять в работу
                  </button>
                </div>
              )}
              {detail.status === "IN_PROGRESS" && detail.assignedTo === managerId && (
                <>
                  <form className={styles.composer} onSubmit={sendMessage}>
                    <textarea
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      placeholder="Сообщение клиенту…"
                      maxLength={2_000}
                      rows={3}
                    />
                    <button className={styles.primary} type="submit" disabled={!draft.trim() || sending}>
                      {sending ? "Отправляем…" : <><Send size={15} aria-hidden="true" /> Отправить</>}
                    </button>
                  </form>
                  <div className={styles.actions}>
                    <button type="button" className={styles.secondary} onClick={() => void resolveTicket()}>
                      <CheckCircle2 size={16} aria-hidden="true" /> Закрыть обращение
                    </button>
                  </div>
                </>
              )}
              {detail.status === "IN_PROGRESS" && detail.assignedTo !== managerId && (
                <p className={styles.readOnlyNotice}>
                  <UserRound size={15} aria-hidden="true" />
                  Обращение уже взял в работу {detail.assignee?.fullName ?? "другой менеджер"}.
                  Просмотр доступен, отправка сообщений и закрытие недоступны.
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function toFacts(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") return [value];
  return [];
}
