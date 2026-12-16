import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import type {
  ManagerTicketDetail,
  QueueTicket,
  SessionUser,
} from "./manager.types";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export function useManagerWorkspace() {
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

  return {
    currentUser,
    signingOut,
    managerId,
    tickets,
    filter,
    setFilter,
    search,
    setSearch,
    selectedId,
    setSelectedId,
    detail,
    draft,
    setDraft,
    loading,
    sending,
    error,
    messageRequestRef,
    messagesEndRef,
    composerRef,
    signOut,
    visibleTickets,
    claimTicket,
    sendMessage,
    resolveTicket,
    handleComposerKeyDown,
  };
}
