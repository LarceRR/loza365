"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCheck, CheckCircle2, ClipboardList, Hand, MessageCircle, Send, UserRound } from "lucide-react";
import { AccountControl } from "../../components/account-control";
import { BrandLockup } from "../../components/brand-lockup";
import styles from "./page.module.css";

type Source = { type: "kb" | "db"; ref: string; title: string };
type SessionUser = { profileId: string; fullName: string; role: "CLIENT" | "MANAGER" };

type TicketMessage = {
  id?: string;
  sequence?: string;
  role: "USER" | "ASSISTANT" | "MANAGER" | "SYSTEM";
  text: string;
  sentAt: string;
  sender?: { fullName: string } | null;
};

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
    messages: TicketMessage[];
  };
};

type TicketDetail = Omit<QueueTicket, "conversation"> & {
  facts: unknown;
  openQuestion: string;
  conversation: Omit<QueueTicket["conversation"], "messages"> & {
    status: string;
    messages: {
      id: string;
      sequence: string;
      role: "USER" | "ASSISTANT" | "MANAGER" | "SYSTEM";
      text: string;
      sentAt: string;
      sender: { fullName: string } | null;
      meta: { sources?: Source[]; questionnaire?: unknown; proactive?: boolean; deliveryStatus?: "FAILED" } | null;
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
  const [filter, setFilter] = useState<"MINE" | "NEW" | "ALL">("ALL");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const messageRequestRef = useRef<{ id: string; text: string; ticketId: string } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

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
    void Promise.resolve().then(() => loadTicket(selectedId)).catch((reason) => {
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

  const visibleTickets = tickets
    .filter((ticket) => filter === "ALL"
      || (filter === "MINE" && ticket.assignedTo === managerId)
      || (filter === "NEW" && ticket.status === "OPEN" && ticket.assignedTo === null))
    .filter((ticket) => {
      const query = search.trim().toLocaleLowerCase("ru-RU");
      if (!query) return true;
      const preview = ticket.conversation.messages[0]?.text ?? "";
      return [ticket.conversation.profile.fullName, ticket.summary, preview, String(ticket.number)]
        .some((value) => value.toLocaleLowerCase("ru-RU").includes(query));
    })
    .sort((left, right) => {
      if (left.priority !== right.priority) return left.priority === "URGENT" ? -1 : 1;
      return new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
    });

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [detail?.conversation.messages.length, selectedId]);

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
      if (composerRef.current) composerRef.current.style.height = "52px";
      messageRequestRef.current = null;
      await Promise.all([loadQueue(), loadTicket(detail.id)]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось отправить сообщение.");
    } finally {
      setSending(false);
    }
  }

  async function resolveTicket() {
    if (!detail || !window.confirm("Закрыть это обращение?")) return;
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

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.managerHeaderIdentity}>
          <BrandLockup descriptor="" />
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
          <div className={styles.queueControls}>
            <div className={styles.queueTabs} role="tablist" aria-label="Фильтр обращений">
              {([
                ["MINE", "Мои"],
                ["NEW", "Новые"],
                ["ALL", "Все"],
              ] as const).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  role="tab"
                  aria-selected={filter === value}
                  className={filter === value ? styles.queueTabActive : styles.queueTab}
                  onClick={() => setFilter(value)}
                >{label}</button>
              ))}
            </div>
            <input
              className={styles.queueSearch}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Поиск обращений"
              aria-label="Поиск обращений"
            />
          </div>
          {loading ? (
            <p className={styles.empty}>Загружаем очередь…</p>
          ) : visibleTickets.length === 0 ? (
            <p className={styles.empty}>{tickets.length === 0 ? "Новых обращений нет." : "В этой группе нет обращений."}</p>
          ) : (
            <div className={styles.ticketList}>
              {visibleTickets.map((ticket) => {
                const latest = ticket.conversation.messages[0];
                const normalizedSummary = ticket.summary.toLocaleLowerCase("ru-RU");
                const title = normalizedSummary.includes("попросил связать его с менеджером")
                  || normalizedSummary.includes("запрос клиента на разговор с менеджером")
                  ? "Просит менеджера"
                  : ticket.summary;
                return (
                <button
                  type="button"
                  key={ticket.id}
                  className={selectedId === ticket.id ? styles.ticketActive : styles.ticket}
                  onClick={() => setSelectedId(ticket.id)}
                >
                  <span className={styles.ticketTop}>
                    <strong>{ticket.conversation.profile.fullName}</strong>
                    <time>{formatRelative(latest?.sentAt ?? ticket.createdAt)}</time>
                  </span>
                  <span className={styles.ticketTitle}>{title}</span>
                  <span className={styles.ticketPreview}>{latest?.text ?? "Нет сообщений"}</span>
                  <span className={`${styles.ticketBottom} ${ticket.priority === "URGENT" ? styles.ticketBottomUrgent : ""}`}>
                    <span className={styles.ticketStatus} data-status={ticket.status} aria-label={ticket.status === "OPEN" ? "Новое" : "В работе"} />
                    <span>#{ticket.number}</span>
                    {ticket.assignedTo === null && <span className={styles.unassigned}>Не назначено</span>}
                    {ticket.priority === "URGENT" && <span className={styles.urgentTag}><AlertCircle size={11} aria-hidden="true" /> Срочно</span>}
                  </span>
                </button>
                );
              })}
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
                <div className={styles.detailIdentity}>
                  <h2>{detail.conversation.profile.fullName}</h2>
                  <p className={styles.clientLine}>
                    #{detail.number} · {formatTicketTitle(detail.summary)} · с {formatClockTime(detail.createdAt)}
                  </p>
                </div>
                <div className={styles.detailActions}>
                  <select
                    className={styles.statusSelect}
                    value={detail.status}
                    aria-label="Статус обращения"
                    disabled={detail.status === "RESOLVED" || (detail.status === "IN_PROGRESS" && detail.assignedTo !== managerId)}
                    onChange={(event) => {
                      if (event.target.value === "IN_PROGRESS" && detail.status === "OPEN") {
                        void claimTicket();
                      } else if (event.target.value === "RESOLVED" && detail.status === "IN_PROGRESS" && detail.assignedTo === managerId) {
                        void resolveTicket();
                      }
                    }}
                  >
                    <option value="OPEN">Новое</option>
                    <option value="IN_PROGRESS">В работе</option>
                    <option value="RESOLVED">Закрыто</option>
                  </select>
                  {detail.status === "IN_PROGRESS" && detail.assignedTo === managerId && (
                    <button type="button" className={styles.closeTicket} onClick={() => void resolveTicket()}>
                      <CheckCircle2 size={15} aria-hidden="true" /> Закрыть
                    </button>
                  )}
                </div>
              </div>

              {hasUsefulSummary(detail.facts, detail.openQuestion) && (
                <details className={styles.summaryDetails}>
                  <summary>Резюме обращения</summary>
                  {toFacts(detail.facts).filter(isUsefulText).length > 0 && <ul>{toFacts(detail.facts).filter(isUsefulText).map((fact, index) => <li key={index}>{fact}</li>)}</ul>}
                  {isUsefulText(detail.openQuestion) && <p>{detail.openQuestion}</p>}
                </details>
              )}

              <div className={styles.messages} aria-live="polite">
                {detail.conversation.messages.map((message, index) => {
                  const previous = detail.conversation.messages[index - 1];
                  const showDate = !previous || !isSameDay(previous.sentAt, message.sentAt);
                  const showSender = message.role !== "USER" && message.role !== "SYSTEM"
                    && (!previous || previous.role !== message.role);
                  const isSystemNotice = message.role === "SYSTEM"
                    && message.meta?.deliveryStatus !== "FAILED";
                  return (
                  <Fragment key={message.id}>
                    {showDate && <div className={styles.dayDivider}>{formatDayLabel(message.sentAt)}</div>}

                    {isSystemNotice ? (
                      <div className={styles.systemNotice} role="note">
                        {renderMessageText(message.text)}
                      </div>
                    ) : (
                      <article
                        className={[
                          styles.message,
                          message.role === "USER" ? styles.clientMessage : "",
                          message.role === "MANAGER" ? styles.managerMessage : "",
                          message.role === "ASSISTANT" ? styles.assistantMessage : "",
                          message.meta?.proactive ? styles.welcomeMessage : "",
                        ].filter(Boolean).join(" ")}
                      >
                        {showSender && !message.meta?.proactive && (
                          <div className={styles.messageMeta}>
                            <strong>{message.role === "MANAGER" ? message.sender?.fullName ?? "Менеджер" : "Ассистент"}</strong>
                          </div>
                        )}
                        <p>{renderMessageText(message.text)}</p>
                        <div className={styles.messageFooter}>
                          <time className={styles.messageTime} dateTime={message.sentAt}>
                            {formatClockTime(message.sentAt)}
                          </time>
                          {message.role === "MANAGER" && (
                            <span className={styles.deliveryState} aria-label="Отправлено" title="Отправлено">
                              <CheckCheck size={11} strokeWidth={2.1} aria-hidden="true" />
                            </span>
                          )}
                        </div>
                        {message.meta?.sources && message.meta.sources.length > 0 && (
                          <div className={styles.sources}>
                            <span>Проверенные данные</span>
                            <ul>{message.meta.sources.map((source) => (
                              <li key={`${source.type}:${source.ref}`}>{source.title}</li>
                            ))}</ul>
                          </div>
                        )}
                      </article>
                    )}
                  </Fragment>
                  );
                })}
                <div ref={messagesEndRef} />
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
                  <div className={styles.quickReplies} role="group" aria-label="Быстрые ответы">
                    <span className={styles.quickRepliesLabel}>Быстрые ответы</span>
                    {["Проверяю информацию.", "Спасибо за ожидание. Уточняю детали.", "Вопрос решён. Подскажите, нужна ли ещё помощь?"].map((reply) => (
                      <button type="button" key={reply} onClick={() => setDraft(reply)}>{reply}</button>
                    ))}
                  </div>
                  <form className={styles.composer} onSubmit={sendMessage}>
                    <textarea
                      ref={composerRef}
                      value={draft}
                      onChange={(event) => {
                        const target = event.currentTarget;
                        setDraft(target.value);
                        target.style.height = "52px";
                        target.style.height = `${Math.min(Math.max(target.scrollHeight, 52), 180)}px`;
                      }}
                      placeholder="Ответить клиенту…"
                      aria-label="Ответить клиенту"
                      maxLength={2_000}
                      rows={1}
                      onKeyDown={handleComposerKeyDown}
                    />
                    <button
                      className={`${styles.primary} ${styles.composerSendButton}`}
                      type="submit"
                      disabled={!draft.trim() || sending}
                      aria-label={sending ? "Отправляем сообщение" : "Отправить сообщение"}
                      title={sending ? "Отправляем сообщение" : "Отправить сообщение"}
                    >
                      {sending
                        ? <span className={styles.composerSpinner} aria-hidden="true" />
                        : <Send size={19} strokeWidth={1.9} aria-hidden="true" />}
                    </button>
                  </form>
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

function renderInlineMarkdown(value: string): ReactNode {
  const pattern = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|`[^`\n]+`|\*[^*\n]+?\*|_[^_\n]+?_)/g;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let index = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(value)) !== null) {
    if (match.index > cursor) nodes.push(value.slice(cursor, match.index));
    const token = match[0];
    const key = `inline-${index++}`;

    if (token.startsWith("**") || token.startsWith("__")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(<code key={key} className={styles.inlineCode}>{token.slice(1, -1)}</code>);
    } else {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    }
    cursor = match.index + token.length;
  }

  if (cursor < value.length) nodes.push(value.slice(cursor));
  return <>{nodes}</>;
}

function renderMessageText(value: string): ReactNode {
  return value.split("\n").map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {renderInlineMarkdown(line)}
    </Fragment>
  ));
}

function isSameDay(left: string, right: string) {
  const a = new Date(left);
  const b = new Date(right);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatDayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (isSameDay(value, today.toISOString())) return "Сегодня";
  if (isSameDay(value, yesterday.toISOString())) return "Вчера";
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

function formatClockTime(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function formatRelative(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "вчера";
  if (days < 7) return `${days} дн назад`;
  return formatDayLabel(value);
}

function formatTicketTitle(summary: string) {
  const normalized = summary.toLocaleLowerCase("ru-RU");
  return normalized.includes("попросил связать его с менеджером")
    || normalized.includes("запрос клиента на разговор с менеджером")
    ? "Просит менеджера"
    : summary;
}

function isUsefulText(value: string) {
  const normalized = value.trim().toLocaleLowerCase("ru-RU");
  return normalized.length > 0 && ![
    "уточнить вопрос клиента и помочь в этом диалоге.",
    "изучить вопрос клиента и помочь в этом диалоге.",
    "уточнить вопрос клиента и помочь.",
    "клиент запросил связь с менеджером через чат.",
    "клиент самостоятельно запросил разговор с менеджером.",
    "изучить переписку и продолжить решение исходного вопроса клиента.",
  ].includes(normalized);
}

function hasUsefulSummary(facts: unknown, openQuestion: string) {
  return toFacts(facts).some(isUsefulText) || isUsefulText(openQuestion);
}


function toFacts(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") return [value];
  return [];
}
