"use client";

import { Fragment } from "react";
import type { ReactNode, RefObject } from "react";
import { ArrowRight, CheckCheck } from "lucide-react";
import type { Conversation, Questionnaire, TaskStatus } from "./chat.types";
import styles from "./page.module.css";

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

type Props = {
  conversation: Conversation | null;
  loading: boolean;
  sending: boolean;
  questionnaireSelections: Record<string, string[]>;
  actingOnChange: string | null;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  onChangeAction: (actionId: string, operation: "confirm" | "cancel") => Promise<void>;
  onQuestionnaireOption: (questionnaire: Questionnaire, optionId: string) => void;
  onSubmitQuestionnaire: (questionnaire: Questionnaire) => void;
  onSendText: (rawText: string, clearComposer: boolean) => Promise<void>;
};

export function ChatMessages({
  conversation,
  loading,
  sending,
  questionnaireSelections,
  actingOnChange,
  messagesEndRef,
  onChangeAction,
  onQuestionnaireOption,
  onSubmitQuestionnaire,
  onSendText,
}: Props) {
  return (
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
                            onClick={() => onQuestionnaireOption(message.meta!.questionnaire!, option.id)}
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
                        onClick={() => onSubmitQuestionnaire(message.meta!.questionnaire!)}
                      >
                        {sending ? "Отправляем…" : message.meta.questionnaire.submitLabel ?? "Продолжить"}
                      </button>
                    )}
                  </section>
                )}
                {message.meta?.deliveryStatus === "FAILED" && previousUserMessage && (
                  <button type="button" className={styles.retryButton} disabled={sending} onClick={() => void onSendText(previousUserMessage.text, false)}>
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
                          <button type="button" onClick={() => onChangeAction(message.meta!.confirmationCard!.actionId, "confirm")} disabled={actingOnChange !== null}>
                            {actingOnChange === message.meta.confirmationCard.actionId ? "Обрабатываем…" : "Подтвердить"}
                          </button>
                          <button type="button" className={styles.cancelAction} onClick={() => onChangeAction(message.meta!.confirmationCard!.actionId, "cancel")} disabled={actingOnChange !== null}>Отменить</button>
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
                        onClick={() => void onSendText(action.label, false)}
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
  );
}
