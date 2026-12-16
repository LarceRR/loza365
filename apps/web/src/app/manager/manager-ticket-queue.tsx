"use client";

import { AlertCircle, ClipboardList } from "lucide-react";
import type { QueueTicket } from "./manager.types";
import { formatRelative, formatTicketTitle } from "./manager-presentation";
import styles from "./page.module.css";

type TicketFilter = "MINE" | "NEW" | "ALL";

type Props = {
  tickets: QueueTicket[];
  visibleTickets: QueueTicket[];
  loading: boolean;
  filter: TicketFilter;
  onFilterChange: (filter: TicketFilter) => void;
  search: string;
  onSearchChange: (value: string) => void;
  selectedId: string | null;
  onSelectTicket: (ticketId: string) => void;
};

export function ManagerTicketQueue({
  tickets, visibleTickets, loading, filter, onFilterChange, search,
  onSearchChange, selectedId, onSelectTicket,
}: Props) {
  return (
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
                  onClick={() => onFilterChange(value)}
                >{label}</button>
              ))}
            </div>
            <input
              className={styles.queueSearch}
              type="search"
              value={search}
              onChange={(event) => onSearchChange(event.target.value)}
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
                const title = formatTicketTitle(ticket.summary);
                return (
                <button
                  type="button"
                  key={ticket.id}
                  className={selectedId === ticket.id ? styles.ticketActive : styles.ticket}
                  onClick={() => onSelectTicket(ticket.id)}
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
  );
}