import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { io } from "socket.io-client";
import type {
  AssistantTask,
  ChatMessage,
  ConfirmationCard,
  Conversation,
  Questionnaire,
  QuestionnaireAnswer,
  SendResponse,
  SessionUser,
  TaskStatus,
} from "./chat.types";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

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

export function useChatWorkspace() {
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

  return {
    conversation,
    currentUser,
    signingOut,
    draft,
    loading,
    sending,
    requestingManager,
    error,
    actingOnChange,
    connectionIssue,
    questionnaireSelections,
    composerRef,
    messagesEndRef,
    handleChangeAction,
    signOut,
    requestManager,
    sendText,
    sendMessage,
    handleQuestionnaireOption,
    submitQuestionnaire,
    handleComposerKeyDown,
    handleDraftChange,
  };
}
