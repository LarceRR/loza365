import { useEffect } from "react";
import { io } from "socket.io-client";
import type { AssistantTask, ChatMessage } from "./chat.types";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

type Params = {
  conversationId: string | null;
  loadConversation: () => Promise<void>;
  applyMessages: (messages: ChatMessage[]) => void;
  applyTaskUpdate: (task: AssistantTask) => void;
  setConnectionIssue: (hasIssue: boolean) => void;
};

export function useChatRealtime({
  conversationId,
  loadConversation,
  applyMessages,
  applyTaskUpdate,
  setConnectionIssue,
}: Params) {
  useEffect(() => {
    if (!conversationId) return;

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
      if (event.conversationId !== conversationId) return;
      applyMessages([event.message]);
      if (
        event.message.role === "SYSTEM" &&
        (event.message.meta?.type === "HANDOFF_CREATED" ||
          event.message.meta?.type === "HANDOFF_REUSED")
      ) {
        void loadConversation().catch(() => undefined);
      }
    };
    const onTask = (event: { conversationId: string; task: AssistantTask }) => {
      if (event.conversationId === conversationId) applyTaskUpdate(event.task);
    };
    const onConnect = () => {
      setConnectionIssue(false);
      void loadConversation().catch(() => {
        // A later reconnect performs another authoritative REST synchronization.
      });
    };
    const onDisconnect = () => setConnectionIssue(true);
    const onConnectError = () => setConnectionIssue(true);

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
  }, [conversationId, applyMessages, applyTaskUpdate, loadConversation, setConnectionIssue]);
}
