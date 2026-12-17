export type Source = { type: "kb" | "db"; ref: string; title: string };
export type TaskStatus = "QUEUED" | "PROCESSING" | "RETRYING" | "COMPLETED" | "FAILED";
export type AssistantTask = {
  id: string;
  status: TaskStatus;
  attempts: number;
  maxAttempts: number;
  availableAt: string;
  lastErrorCode: string | null;
};
export type Questionnaire = {
  id: string;
  question: string;
  selectionMode: "single" | "multiple";
  options: { id: string; label: string; description?: string }[];
  submitLabel?: string;
};
export type QuestionnaireAnswer = {
  questionnaireId: string;
  question: string;
  selections: { id: string; label: string }[];
};
export type ConfirmationCard = {
  actionId: string;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "EXPIRED" | "FAILED";
  label: string;
  oldValue: string | null;
  newValue: string;
  pdfReissue: boolean;
  expiresAt: string;
  result?: { changed: string[]; pending: string[]; jobId: string | null };
};
export type ChatMessage = {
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
    type?: string;
    ticketNumber?: number;
  } | null;
  assistantTask?: AssistantTask | null;
};
export type SessionUser = { profileId: string; fullName: string; role: "CLIENT" | "MANAGER" };
export type Conversation = {
  id: string;
  status: "AI_ACTIVE" | "WAITING_FOR_MANAGER" | "MANAGER_ACTIVE";
  messages: ChatMessage[];
};
export type SendResponse = {
  conversationId: string;
  messages: ChatMessage[];
  task: AssistantTask | null;
  duplicate: boolean;
  accepted: boolean;
};
