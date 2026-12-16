"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, Inbox, LoaderCircle, MailCheck, RefreshCw, ShieldCheck } from "lucide-react";
import { BrandLockup } from "../../../components/brand-lockup";
import styles from "./page.module.css";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
type Mail = {
  id: string;
  recipient: string;
  subject: string;
  confirmationUrl: string | null;
  createdAt: string;
  status: "PENDING" | "CONFIRMED" | "EXPIRED" | "STARTED" | "FAILED";
};

export default function DevMailboxPage() {
  const [messages, setMessages] = useState<Mail[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${apiUrl}/dev/mailbox`, { cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 404 ? "Тестовый почтовый ящик недоступен в этой среде." : "Не удалось загрузить письма.");
      setMessages(await response.json() as Mail[]);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Ошибка загрузки.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  function confirmationHref(confirmationUrl: string) {
    if (confirmationUrl.startsWith("http")) return confirmationUrl;
    const query = confirmationUrl.split("?")[1] ?? "";
    return `/account/email-change/confirm?${query}`;
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <BrandLockup descriptor="Тестовая среда" />
        </header>

        <section className={styles.heading}>
          <Link className={styles.backLink} href="/account/email-change"><ArrowLeft size={14} aria-hidden="true" /> К форме смены почты</Link>
          <div className={styles.titleRow}>
            <div className={styles.titleIcon}><Inbox size={22} aria-hidden="true" /></div>
            <div><p className={styles.eyebrow}>ЛОКАЛЬНАЯ ИМИТАЦИЯ ПОЧТЫ</p><h1>Тестовый почтовый ящик</h1></div>
          </div>
          <p className={styles.description}>Здесь появляются ссылки подтверждения, отправленные в тестовом режиме. Выберите письмо, чтобы закончить смену адреса.</p>
        </section>

        {error && <div className={styles.error} role="alert"><AlertCircle size={16} aria-hidden="true" />{error}</div>}
        <div className={styles.listHeader}>
          <span>Входящие <strong>{messages.length}</strong></span>
          <button type="button" className={styles.refresh} onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} className={loading ? styles.spinner : ""} aria-hidden="true" /> Обновить
          </button>
        </div>

        {loading && messages.length === 0 ? (
          <div className={styles.empty}><LoaderCircle size={20} className={styles.spinner} aria-hidden="true" /><span>Загружаем письма…</span></div>
        ) : !error && messages.length === 0 ? (
          <div className={styles.empty}><Inbox size={23} aria-hidden="true" /><strong>Пока нет писем</strong><span>Отправьте ссылку на новый адрес — она появится здесь.</span></div>
        ) : (
          <div className={styles.mailList}>
            {messages.map((mail) => (
              <article className={styles.mail} key={mail.id}>
                <span className={styles.mailIcon}><MailCheck size={18} aria-hidden="true" /></span>
                <div className={styles.mailBody}>
                  <div className={styles.mailTop}>
                    <strong>{mail.subject}</strong>
                    <div className={styles.mailDetails}>
                      <span className={mail.status === "PENDING" ? styles.statusActive : styles.statusInactive}>
                        {mail.status === "PENDING" ? "Ожидает подтверждения" : mail.status === "CONFIRMED" ? "Почта подтверждена" : mail.status === "EXPIRED" ? "Срок ссылки истёк" : "Недоступно"}
                      </span>
                      <time dateTime={mail.createdAt}>{new Date(mail.createdAt).toLocaleString("ru-RU")}</time>
                    </div>
                  </div>
                  <p>Получатель: <span>{mail.recipient}</span></p>
                  {mail.status === "PENDING" && mail.confirmationUrl && (
                    <Link className={styles.openButton} href={confirmationHref(mail.confirmationUrl)}>Подтвердить новую почту <ArrowRight size={15} aria-hidden="true" /></Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}

        <div className={styles.notice}><ShieldCheck size={16} aria-hidden="true" /><p>Этот ящик предназначен только для локального тестирования и не используется в production.</p></div>
      </div>
    </main>
  );
}
