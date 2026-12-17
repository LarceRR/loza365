"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, RefObject } from "react";
import { CheckCheck, CheckCircle2, ChevronDown, ChevronUp, Hand, MessageCircle, Search, Send, UserRound, X } from "lucide-react";
import type { TicketDetail } from "./manager.types";
import { renderMessageText } from "../../components/message-text";
import {
  formatClockTime, formatDayLabel, formatTicketTitle, hasUsefulSummary, isSameDay, isUsefulText,
  toFacts,
} from "./manager-presentation";
import styles from "./page.module.css";

type Props = {
  detail: TicketDetail | null;
  managerId: string | null;
  messagesEndRef: RefObject<HTMLDivElement | null>;
  draft: string;
  sending: boolean;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onDraftChange: (value: string) => void;
  onClaimTicket: () => void;
  onResolveTicket: () => void;
  onSendMessage: (event: FormEvent<HTMLFormElement>) => void;
  onComposerKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
};

export function ManagerTicketDetail({
  detail, managerId, messagesEndRef, draft, sending, composerRef, onDraftChange,
  onClaimTicket, onResolveTicket, onSendMessage, onComposerKeyDown,
}: Props) {
  const [messageQuery, setMessageQuery] = useState("");
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const messageElementsRef = useRef(new Map<string, HTMLElement>());
  const messages = detail?.conversation.messages ?? [];
  const normalizedQuery = messageQuery.trim().toLocaleLowerCase("ru-RU");
  const matchedMessages = normalizedQuery
    ? messages.filter((message) => message.text.toLocaleLowerCase("ru-RU").includes(normalizedQuery))
    : [];
  const matchedMessageIds = new Set(matchedMessages.map((message) => message.id));
  const selectedMatchIndex = Math.min(activeMatchIndex, Math.max(0, matchedMessages.length - 1));
  const activeMessageId = matchedMessages[selectedMatchIndex]?.id ?? null;

  useEffect(() => {
    setMessageQuery("");
    setActiveMatchIndex(0);
    messageElementsRef.current.clear();
  }, [detail?.id]);

  useEffect(() => {
    if (!activeMessageId) return;
    messageElementsRef.current.get(activeMessageId)?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [activeMessageId]);

  function moveMatch(direction: -1 | 1) {
    if (matchedMessages.length === 0) return;
    setActiveMatchIndex((current) =>
      (Math.min(current, matchedMessages.length - 1) + direction + matchedMessages.length) %
      matchedMessages.length,
    );
  }

  return (
        <section className={styles.detail} aria-label="Диалог с клиентом">
          {!detail ? (
            <div className={styles.detailEmpty}>
              <strong><MessageCircle size={20} aria-hidden="true" /> Выберите обращение</strong>
              <p>История диалога и данные обращения появятся здесь.</p>
            </div>
          ) : (
            <>
              <div className={styles.detailHeader} data-testid="manager-detail-header">
                <div className={styles.detailIdentity}>
                  <h2>{detail.conversation.profile.fullName}</h2>
                  <p className={styles.clientLine}>
                    #{detail.number} · {formatTicketTitle(detail.summary)} · с {formatClockTime(detail.createdAt)}
                  </p>
                </div>
                <div className={styles.detailActions}>
                  {detail.status === "OPEN" && (
                    <button type="button" className={styles.primary} onClick={() => void onClaimTicket()}>
                      <Hand size={16} aria-hidden="true" /> Взять в работу
                    </button>
                  )}
                  <select
                    className={styles.statusSelect}
                    value={detail.status}
                    aria-label="Статус обращения"
                    disabled={detail.status === "RESOLVED" || (detail.status === "IN_PROGRESS" && detail.assignedTo !== managerId)}
                    onChange={(event) => {
                      if (event.target.value === "IN_PROGRESS" && detail.status === "OPEN") {
                        void onClaimTicket();
                      } else if (event.target.value === "RESOLVED" && detail.status === "IN_PROGRESS" && detail.assignedTo === managerId) {
                        void onResolveTicket();
                      }
                    }}
                  >
                    <option value="OPEN">Новое</option>
                    <option value="IN_PROGRESS">В работе</option>
                    <option value="RESOLVED">Закрыто</option>
                  </select>
                  {detail.status === "IN_PROGRESS" && detail.assignedTo === managerId && (
                    <button type="button" className={styles.closeTicket} onClick={() => void onResolveTicket()}>
                      <CheckCircle2 size={15} aria-hidden="true" /> Закрыть
                    </button>
                  )}
                </div>
              </div>

              <div className={styles.messageSearch} role="search" aria-label="Поиск по сообщениям">
                <Search size={16} aria-hidden="true" />
                <input
                  className={styles.messageSearchInput}
                  type="search"
                  value={messageQuery}
                  onChange={(event) => {
                    setMessageQuery(event.target.value);
                    setActiveMatchIndex(0);
                  }}
                  placeholder="Поиск по сообщениям"
                  aria-label="Поиск по сообщениям"
                />
                {normalizedQuery && (
                  <span className={styles.searchResultCount} role="status" aria-live="polite">
                    {matchedMessages.length === 0
                      ? "Нет совпадений"
                      : `${selectedMatchIndex + 1} из ${matchedMessages.length}`}
                  </span>
                )}
                {normalizedQuery && (
                  <>
                    <button
                      type="button"
                      className={styles.messageSearchButton}
                      aria-label="Предыдущее совпадение"
                      title="Предыдущее совпадение"
                      disabled={matchedMessages.length === 0}
                      onClick={() => moveMatch(-1)}
                    >
                      <ChevronUp size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.messageSearchButton}
                      aria-label="Следующее совпадение"
                      title="Следующее совпадение"
                      disabled={matchedMessages.length === 0}
                      onClick={() => moveMatch(1)}
                    >
                      <ChevronDown size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={styles.messageSearchButton}
                      aria-label="Очистить поиск"
                      title="Очистить поиск"
                      onClick={() => {
                        setMessageQuery("");
                        setActiveMatchIndex(0);
                      }}
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  </>
                )}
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
                  const isMessageMatch = matchedMessageIds.has(message.id);
                  const isActiveMatch = activeMessageId === message.id;
                  return (
                  <Fragment key={message.id}>
                    {showDate && <div className={styles.dayDivider}>{formatDayLabel(message.sentAt)}</div>}

                    {isSystemNotice ? (
                      <div
                        ref={(element) => {
                          if (element) messageElementsRef.current.set(message.id, element);
                          else messageElementsRef.current.delete(message.id);
                        }}
                        className={[
                          styles.systemNotice,
                          isMessageMatch ? styles.messageMatch : "",
                          isActiveMatch ? styles.activeMessageMatch : "",
                        ].filter(Boolean).join(" ")}
                        data-search-match={isActiveMatch ? "active" : isMessageMatch ? "match" : undefined}
                        role="note"
                      >
                        {renderMessageText(message.text, styles.inlineCode)}
                      </div>
                    ) : (
                      <article
                        ref={(element) => {
                          if (element) messageElementsRef.current.set(message.id, element);
                          else messageElementsRef.current.delete(message.id);
                        }}
                        data-search-match={isActiveMatch ? "active" : isMessageMatch ? "match" : undefined}
                        className={[
                          styles.message,
                          isMessageMatch ? styles.messageMatch : "",
                          isActiveMatch ? styles.activeMessageMatch : "",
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
                        <p>{renderMessageText(message.text, styles.inlineCode)}</p>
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

              {detail.status === "IN_PROGRESS" && detail.assignedTo === managerId && (
                <>
                  <div className={styles.quickReplies} role="group" aria-label="Быстрые ответы">
                    <span className={styles.quickRepliesLabel}>Быстрые ответы</span>
                    {["Проверяю информацию.", "Спасибо за ожидание. Уточняю детали.", "Вопрос решён. Подскажите, нужна ли ещё помощь?"].map((reply) => (
                      <button type="button" key={reply} onClick={() => onDraftChange(reply)}>{reply}</button>
                    ))}
                  </div>
                  <form className={styles.composer} onSubmit={onSendMessage}>
                    <textarea
                      ref={composerRef}
                      value={draft}
                      onChange={(event) => {
                        const target = event.currentTarget;
                        onDraftChange(target.value);
                        target.style.height = "52px";
                        target.style.height = `${Math.min(Math.max(target.scrollHeight, 52), 180)}px`;
                      }}
                      placeholder="Ответить клиенту…"
                      aria-label="Ответить клиенту"
                      maxLength={2_000}
                      rows={1}
                      onKeyDown={onComposerKeyDown}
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
  );
}