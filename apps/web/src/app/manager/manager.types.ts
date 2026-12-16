export type Source = { type: "kb" | "db"; ref: string; title: string };
export type SessionUser = { profileId: string; fullName: string; role: "CLIENT" | "MANAGER" };

export type TicketMessage = {
  id?: string;
  sequence?: string;
  role: "USER" | "ASSISTANT" | "MANAGER" | "SYSTEM";
  text: string;
  sentAt: string;
  sender?: { fullName: string } | null;
};

export type QueueTicket = {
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

export type TicketDetail = Omit<QueueTicket, "conversation"> & {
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
