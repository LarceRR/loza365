"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { io } from "socket.io-client";
import { ArrowRight, CheckCheck, Headset, Send } from "lucide-react";
import { AccountControl } from "../../components/account-control";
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
type Questionnaire = {
  id: string;
  question: string;
  selectionMode: "single" | "multiple";
  options: { id: string; label: string; description?: string }[];
  submitLabel?: string;
};
type QuestionnaireAnswer = {
  questionnaireId: string;
  question: string;
  selections: { id: string; label: string }[];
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
  meta: {
    sources?: Source[];
    actionLink?: { label: string; url: string };
    confirmationCard?: ConfirmationCard;
    questionnaire?: Questionnaire;
    questionnaireAnswer?: QuestionnaireAnswer;
    proactive?: boolean;
    deliveryStatus?: "FAILED";
  } | null;
  assistantTask?: AssistantTask | null;
};
type SessionUser = { profileId: string; fullName: string; role: "CLIENT" | "MANAGER" };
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
const welcomeMessageText = "Здравствуйте! Помогу разобраться с сертификатом, заказом или фотографиями.";
const welcomeActions = [
  { id: "photos", label: "Проверить фото", description: "Разобраться, почему фотографии не отображаются." },
  { id: "order", label: "Статус заказа", description: "Узнать текущий статус и этап выполнения заказа." },
  { id: "certificate", label: "Сертификат", description: "Посмотреть сведения о вашем сертификате." },
  { id: "manager", label: "Связаться с менеджером", description: "Передать вопрос сотруднику службы поддержки." },
] as const;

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

function preferTaskUpdate(current: AssistantTask | null | undefined, incoming: AssistantTask | null | undefined) {
  if (!current) return incoming ?? null;
  if (!incoming) return current;

  const terminal = new Set<TaskStatus>(["COMPLETED", "FAILED"]);
  if (terminal.has(current.status)) return current;
  if (terminal.has(incoming.status)) return incoming;
  if (incoming.attempts !== current.attempts) {
    return incoming.attempts > current.attempts ? incoming : current;
  }

  const priority: Record<TaskStatus, number> = {
    QUEUED: 0,
    PROCESSING: 1,
    RETRYING: 2,
    COMPLETED: 3,
    FAILED: 3,
  };
  return priority[incoming.status] > priority[current.status] ? incoming : current;
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const merged = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) {
    const existing = merged.get(message.id);
    if (!existing) {
      merged.set(message.id, message);
      continue;
    }
    const assistantTask = preferTaskUpdate(existing.assistantTask, message.assistantTask);
    merged.set(message.id, {
      ...existing,
      ...message,
      ...(assistantTask ? { assistantTask } : {}),
    });
  }
  return [...merged.values()].sort((a, b) => {
    const left = BigInt(a.sequence);
    const right = BigInt(b.sequence);
    return left < right ? -1 : left > right ? 1 : 0;
  });
}

export default function ChatPage() {
  const router = useRouter();
  const [conversation, setConversation] = useState<Conversation | null>(null);
  const [currentUser, setCurrentUser] = useState<SessionUser | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [requestingManager, setRequestingManager] = useState(false);
  const [error, setError] = useState("");
  const [actingOnChange, setActingOnChange] = useState<string | null>(null);
  const [connectionIssue, setConnectionIssue] = useState(false);
  const [questionnaireSelections, setQuestionnaireSelections] = useState<Record<string, string[]>>({});
  const messagesRef = useRef<ChatMessage[]>([]);
  const conversationIdRef = useRef<string | null>(null);
  const profileIdRef = useRef<string | null>(null);
  const loadRequestRef = useRef(0);
  const requestRef = useRef<{ id: string; text: string } | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  function clearSessionView() {
    loadRequestRef.current += 1;
    messagesRef.current = [];
    conversationIdRef.current = null;
    profileIdRef.current = null;
    requestRef.current = null;
    setConversation(null);
    setCurrentUser(null);
    setDraft("");
    setQuestionnaireSelections({});
    setConnectionIssue(false);
    setError("");
  }

  const applyMessages = useCallback((incoming: ChatMessage[]) => {
    const next = mergeMessages(messagesRef.current, incoming);
    messagesRef.current = next;
    setConversation((current) => current ? { ...current, messages: next } : current);
  }, []);

  const loadConversation = useCallback(async () => {
    const requestId = ++loadRequestRef.current;
    const auth = await fetch(`${apiUrl}/auth/me`, {
      credentials: "include",
      cache: "no-store",
    });
    if (auth.status === 401) {
      clearSessionView();
      router.replace("/login");
      return;
    }
    if (!auth.ok) throw new Error("Не удалось проверить сессию.");
    const authResult = await auth.json() as { user?: SessionUser };
    if (!authResult.user) {
      clearSessionView();
      router.replace("/login");
      return;
    }
    if (requestId !== loadRequestRef.current) return;

    const nextProfileId = authResult.user.profileId;
    if (profileIdRef.current !== nextProfileId) {
      messagesRef.current = [];
      conversationIdRef.current = null;
      requestRef.current = null;
      setConversation(null);
      setDraft("");
      setQuestionnaireSelections({});
      setError("");
    }
    profileIdRef.current = nextProfileId;
    setCurrentUser(authResult.user);

    const response = await fetch(`${apiUrl}/chat/conversation`, {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Не удалось загрузить диалог.");
    const result = await response.json() as Conversation;
    if (requestId !== loadRequestRef.current) return;
    // Message cache is scoped to one conversation only. Never merge across
    // profile/account switches, even when requests finish out of order.
    const sameConversation = conversationIdRef.current === result.id;
    if (!sameConversation) {
      // The conversation endpoint intentionally omits its internal profile ID.
      // Recheck the session before accepting a new conversation after the first
      // /auth/me request, so an account switch between requests fails closed.
      const currentAuth = await fetch(`${apiUrl}/auth/me`, {
        credentials: "include",
        cache: "no-store",
      });
      if (requestId !== loadRequestRef.current) return;
      if (currentAuth.status === 401) {
        clearSessionView();
        router.replace("/login");
        return;
      }
      if (!currentAuth.ok) throw new Error("Не удалось проверить сессию.");
      const currentUserResult = await currentAuth.json() as { user?: SessionUser };
      if (!currentUserResult.user || currentUserResult.user.profileId !== nextProfileId) {
        messagesRef.current = [];
        conversationIdRef.current = null;
        requestRef.current = null;
        setConversation(null);
        setError("Профиль изменился во время загрузки. Войдите в нужный аккаунт ещё раз.");
        return;
      }
    }
    const nextMessages = sameConversation
      ? mergeMessages(messagesRef.current, result.messages)
      : result.messages;
    conversationIdRef.current = result.id;
    messagesRef.current = nextMessages;
    setConversation({ ...result, messages: nextMessages });
  }, [router]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(loadConversation)
      .catch(() => {
        if (active) setError("Не удалось загрузить чат. Обновите страницу.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [loadConversation]);

  useEffect(() => {
    if (!conversation?.id) return;
    const interval = window.setInterval(() => {
      void loadConversation().catch(() => {
        // Keep the last known conversation visible during a temporary network issue.
      });
    }, 3_000);
    return () => window.clearInterval(interval);
  }, [conversation?.id, loadConversation]);

  const applyTaskUpdate = useCallback((task: AssistantTask) => {
    let changed = false;
    const next = messagesRef.current.map((message) => {
      if (message.assistantTask?.id !== task.id) return message;
      const currentTask = message.assistantTask;
      const preferredTask = preferTaskUpdate(currentTask, task);
      if (preferredTask === currentTask) return message;
      changed = true;
      return { ...message, assistantTask: preferredTask };
    });
    if (changed) {
      messagesRef.current = next;
      setConversation((current) => current ? { ...current, messages: next } : current);
    }
  }, []);

  // Socket.IO delivers messages and AI task transitions in real time.
  // REST stays authoritative and repairs any missed events after reconnect.
  useEffect(() => {
    if (!conversation?.id) return;
    const socket = io(`${apiUrl}/chat`, {
      withCredentials: true,
      transports: ["websocket", "polling"],
      tryAllTransports: true,
      reconnection: true,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 5_000,
      timeout: 10_000,
    });

    const onMessage = (event: { conversationId: string; message: ChatMessage }) => {
      if (event.conversationId === conversationIdRef.current) applyMessages([event.message]);
    };
    const onTask = (event: { conversationId: string; task: AssistantTask }) => {
      if (event.conversationId === conversationIdRef.current) applyTaskUpdate(event.task);
    };
    const onConnect = () => {
      setConnectionIssue(false);
      void loadConversation().catch(() => {
        // A later reconnect performs another authoritative REST synchronization.
      });
    };
    const onDisconnect = () => {
      setConnectionIssue(true);
    };
    const onConnectError = () => {
      setConnectionIssue(true);
    };

    socket.on("chat:message", onMessage);
    socket.on("chat:task", onTask);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);

    return () => {
      socket.off("chat:message", onMessage);
      socket.off("chat:task", onTask);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.disconnect();
    };
  }, [conversation?.id, applyMessages, applyTaskUpdate, loadConversation]);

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
        clearSessionView();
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
      clearSessionView();
      window.location.replace("/login");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось завершить сеанс.");
    } finally {
      setSigningOut(false);
    }
  }

  async function requestManager() {
    if (requestingManager || conversation?.status !== 'AI_ACTIVE') return;
    setRequestingManager(true);
    setError('');
    try {
      const response = await fetch(`${apiUrl}/chat/handoff`, {
        method: 'POST',
        credentials: 'include',
      });
      if (response.status === 401) {
        clearSessionView();
        router.replace('/login');
        return;
      }
      if (!response.ok) throw new Error('Не удалось передать диалог менеджеру. Попробуйте ещё раз.');
      await loadConversation();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось передать диалог менеджеру.');
    } finally {
      setRequestingManager(false);
    }
  }

  async function sendText(
    rawText: string,
    clearComposer: boolean,
    questionnaireAnswer?: QuestionnaireAnswer,
  ) {
    const text = rawText.trim();
    if (!text || sending) return;

    const sendingProfileId = profileIdRef.current;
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
        body: JSON.stringify({
          text,
          clientMessageId: requestId,
          ...(questionnaireAnswer ? { questionnaireAnswer } : {}),
        }),
      });
      if (response.status === 401) {
        clearSessionView();
        router.replace("/login");
        return;
      }
      const result = await response.json().catch(() => null) as SendResponse | null;
      if (!response.ok || !result?.accepted) {
        throw new Error(response.status === 429
          ? "Слишком много сообщений подряд. Подождите немного и повторите."
          : "Не удалось подтвердить приём сообщения. Текст остался в поле.");
      }

      if (sendingProfileId && sendingProfileId !== profileIdRef.current) {
        requestRef.current = null;
        return;
      }

      if (conversationIdRef.current && result.conversationId !== conversationIdRef.current) {
        messagesRef.current = [];
        conversationIdRef.current = null;
        setConversation(null);
        await loadConversation();
        throw new Error("Профиль или диалог изменился. История обновлена, отправьте ответ ещё раз.");
      }

      applyMessages(result.messages);
      requestRef.current = null;
      setQuestionnaireSelections({});
      if (clearComposer) {
        setDraft("");
        requestAnimationFrame(() => {
          if (composerRef.current) composerRef.current.style.height = "auto";
        });
      }
    } catch (sendError) {
      setError(sendError instanceof Error
        ? sendError.message
        : "Не удалось отправить сообщение. Текст остался в поле.");
    } finally {
      setSending(false);
      if (clearComposer) composerRef.current?.focus();
    }
  }

  function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendText(draft, true);
  }

  function handleQuestionnaireOption(questionnaire: Questionnaire, optionId: string) {
    if (sending) return;
    if (questionnaire.selectionMode === "single") {
      const option = questionnaire.options.find((item) => item.id === optionId);
      if (option) {
        void sendText(option.label, false, {
          questionnaireId: questionnaire.id,
          question: questionnaire.question,
          selections: [{ id: option.id, label: option.label }],
        });
      }
      return;
    }
    setQuestionnaireSelections((current) => {
      const selected = current[questionnaire.id] ?? [];
      return {
        ...current,
        [questionnaire.id]: selected.includes(optionId)
          ? selected.filter((item) => item !== optionId)
          : [...selected, optionId],
      };
    });
  }

  function submitQuestionnaire(questionnaire: Questionnaire) {
    const selected = new Set(questionnaireSelections[questionnaire.id] ?? []);
    const selections = questionnaire.options
      .filter((option) => selected.has(option.id))
      .map((option) => ({ id: option.id, label: option.label }));
    const answer = selections.map((option) => option.label).join("; ");
    if (answer) {
      void sendText(answer, false, {
        questionnaireId: questionnaire.id,
        question: questionnaire.question,
        selections,
      });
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
                onClick={() => void requestManager()}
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
                onSignOut={() => void signOut()}
                signingOut={signingOut}
              />
            )}
          </div>
        </header>

        {error && <p className={styles.error} role="alert">{error}</p>}

        <div className={styles.messages} aria-live="polite" aria-busy={loading}>
          {loading ? (
            <p className={styles.placeholder}>Загружаем историю диалога…</p>
          ) : conversation?.messages.length ? (
            conversation.messages.map((message, index) => {
              const previous = conversation.messages[index - 1];
              const showDate = !previous || !isSameDay(previous.sentAt, message.sentAt);
              const showSender = message.role !== "USER" && message.role !== "SYSTEM" && (!previous || previous.role !== message.role);
              const isSystemNotice = message.role === "SYSTEM" && message.meta?.deliveryStatus !== "FAILED";
              const questionnaireResolved = message.meta?.questionnaire
                ? conversation.messages.some((item) =>
                    (item.role === "USER" && item.meta?.questionnaireAnswer?.questionnaireId === message.meta!.questionnaire!.id)
                    || (item.role === "ASSISTANT" && item.meta?.questionnaire && BigInt(item.sequence) > BigInt(message.sequence))
                  )
                : false;
              const previousUserMessage = conversation.messages.slice(0, index).reverse().find((item) => item.role === "USER");
              return (
              <Fragment key={message.id}>
                {showDate && <div className={styles.dayDivider}><span>{formatDayLabel(message.sentAt)}</span></div>}

                {isSystemNotice ? (
                  <div className={styles.dayDivider} role="note">
                    <span>{renderMessageText(message.text)}</span>
                  </div>
                ) : (
              <article
                className={[
                  styles.message,
                  message.role === "USER" ? styles.userMessage : "",
                  message.role === "ASSISTANT" ? styles.assistantMessage : "",
                  message.role === "MANAGER" ? styles.managerReply : "",
                  message.meta?.proactive ? styles.welcomeMessage : "",
                ].filter(Boolean).join(" ")}
              >
                {showSender && !message.meta?.proactive && (
                  <div className={styles.messageMeta}>
                    <span className={styles.role}>{message.role === "MANAGER" ? "Менеджер" : "Ассистент"}</span>
                  </div>
                )}
                <p className={styles.text}>{renderMessageText(message.text)}</p>
                <div className={styles.messageFooter}>
                  <time className={styles.messageTime} dateTime={message.sentAt}>
                    {new Date(message.sentAt).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}
                  </time>
                  {message.role === "USER" && (
                    <span
                      className={styles.deliveryState}
                      aria-label="Отправлено"
                      title="Отправлено"
                    >
                      <CheckCheck size={12} strokeWidth={2.1} aria-hidden="true" />
                    </span>
                  )}
                </div>

                {message.meta?.actionLink && (
                  <section className={styles.actionPanel} aria-label="Действие">
                    <a className={styles.actionLink} href={message.meta.actionLink.url}>
                      <span>{message.meta.actionLink.label}</span>
                      <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
                    </a>
                  </section>
                )}

                {message.meta?.questionnaire && !questionnaireResolved && (
                  <section className={styles.questionnaire} aria-label="Варианты ответа">
                    <strong className={styles.questionnaireQuestion}>{message.meta.questionnaire.question}</strong>
                    <div className={styles.questionnaireOptions}>
                      {message.meta.questionnaire.options.map((option, index) => {
                        const selected = (questionnaireSelections[message.meta!.questionnaire!.id] ?? []).includes(option.id);
                        return (
                          <button
                            type="button"
                            key={option.id}
                            className={selected ? styles.questionnaireOptionSelected : styles.questionnaireOption}
                            aria-pressed={selected}
                            disabled={sending}
                            onClick={() => handleQuestionnaireOption(message.meta!.questionnaire!, option.id)}
                          >
                            <span className={styles.questionnaireOptionNumber} aria-hidden="true">{index + 1}.</span>
                            <span className={styles.questionnaireOptionContent}>
                              <span>{option.label}</span>
                              {option.description && <small>{option.description}</small>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {message.meta.questionnaire.selectionMode === "multiple" && (
                      <button
                        type="button"
                        className={styles.questionnaireSubmit}
                        disabled={sending || !(questionnaireSelections[message.meta.questionnaire.id] ?? []).length}
                        onClick={() => submitQuestionnaire(message.meta!.questionnaire!)}
                      >
                        {sending ? "Отправляем…" : message.meta.questionnaire.submitLabel ?? "Продолжить"}
                      </button>
                    )}
                  </section>
                )}
                {message.meta?.deliveryStatus === "FAILED" && previousUserMessage && (
                  <button type="button" className={styles.retryButton} disabled={sending} onClick={() => void sendText(previousUserMessage.text, false)}>
                    Повторить отправку
                  </button>
                )}

                {message.meta?.sources && message.meta.sources.length > 0 && (
                  <div className={styles.sources}>
                    <span>Проверенные данные</span>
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
                )}
            </Fragment>
              );
            })
          ) : conversation ? (
            <article className={`${styles.message} ${styles.assistantMessage} ${styles.welcomeMessage}`}>
              <p className={styles.text}>{welcomeMessageText}</p>
              {conversation.status === "AI_ACTIVE" && (
                <section className={styles.questionnaire} aria-label="Быстрые действия">
                  <strong className={styles.questionnaireQuestion}>С чего начнём?</strong>
                  <div className={styles.questionnaireOptions}>
                    {welcomeActions.map((action, index) => (
                      <button
                        type="button"
                        key={action.id}
                        className={styles.questionnaireOption}
                        disabled={sending}
                        onClick={() => void sendText(action.label, false)}
                      >
                        <span className={styles.questionnaireOptionNumber} aria-hidden="true">{index + 1}.</span>
                        <span className={styles.questionnaireOptionContent}>
                          <span>{action.label}</span>
                          <small>{action.description}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </article>
          ) : (
            <p className={styles.placeholder}>Не удалось открыть переписку. Обновите страницу.</p>
          )}
          {conversation?.status === "AI_ACTIVE" && conversation.messages.some(
            (message) =>
              message.role === "USER" &&
              message.assistantTask &&
              activeTaskStatuses.has(message.assistantTask.status),
          ) && (
            <article className={`${styles.message} ${styles.assistantTyping}`} aria-label="Ассистент печатает">
              <div className={styles.messageMeta}>
                <span className={styles.role}>Ассистент печатает…</span>
              </div>
              <div className={styles.typingDots} role="status" aria-label="Ассистент печатает">
                <span />
                <span />
                <span />
              </div>
            </article>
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
              placeholder={conversation?.status === "AI_ACTIVE" ? "Напишите, чем помочь…" : "Напишите сообщение менеджеру…"}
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
      </section>
    </main>
  );
}
