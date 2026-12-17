import type { AssistantQuestionnaire } from '../assistant/assistant.types.js';

export type ClaimedAssistantTask = {
  id: string;
  conversationId: string;
  messageId: string;
  profileId: string;
  attempts: number;
  maxAttempts: number;
  lockToken: string;
  requestId?: string | null;
};

export type AssistantReply = {
  text: string;
  sources: unknown[];
  confirmationCard?: unknown;
  questionnaire?: AssistantQuestionnaire;
  actionLink?: { label: string; url: string };
  handoffNotice?: unknown;
};

export const assistantTaskStatusSelect = {
  id: true,
  status: true,
  attempts: true,
  maxAttempts: true,
  availableAt: true,
  lastErrorCode: true,
} as const;
