import { Fragment } from "react";
import type { ReactNode } from "react";
import styles from "./page.module.css";

export function renderInlineMarkdown(value: string): ReactNode {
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

export function renderMessageText(value: string): ReactNode {
  return value.split("\n").map((line, index) => (
    <Fragment key={index}>
      {index > 0 && <br />}
      {renderInlineMarkdown(line)}
    </Fragment>
  ));
}

export function isSameDay(left: string, right: string) {
  const a = new Date(left);
  const b = new Date(right);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function formatDayLabel(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (isSameDay(value, today.toISOString())) return "Сегодня";
  if (isSameDay(value, yesterday.toISOString())) return "Вчера";
  return date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

export function formatClockTime(value: string) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

export function formatRelative(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 1) return "только что";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "вчера";
  if (days < 7) return `${days} дн назад`;
  return formatDayLabel(value);
}

export function formatTicketTitle(summary: string) {
  const normalized = summary.toLocaleLowerCase("ru-RU");
  return normalized.includes("попросил связать его с менеджером")
    || normalized.includes("запрос клиента на разговор с менеджером")
    ? "Просит менеджера"
    : summary;
}

export function isUsefulText(value: string) {
  const normalized = value.trim().toLocaleLowerCase("ru-RU");
  return normalized.length > 0 && ![
    "уточнить вопрос клиента и помочь в этом диалоге.",
    "изучить вопрос клиента и помочь в этом диалоге.",
    "уточнить вопрос клиента и помочь.",
    "клиент запросил связь с менеджером через чат.",
    "клиент самостоятельно запросил разговор с менеджером.",
    "изучить переписку и продолжить решение исходного вопроса клиента.",
  ].includes(normalized);
}

export function hasUsefulSummary(facts: unknown, openQuestion: string) {
  return toFacts(facts).some(isUsefulText) || isUsefulText(openQuestion);
}


export function toFacts(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string") return [value];
  return [];
}