"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  LoaderCircle,
  Mail,
  ShieldCheck,
} from "lucide-react";
import styles from "./page.module.css";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const showDevMailbox = process.env.NODE_ENV !== "production";

type Step = "loading" | "error" | "verify" | "email" | "sent";

export default function EmailChangePage() {
  const router = useRouter();
  const [requestId, setRequestId] = useState("");
  const [step, setStep] = useState<Step>("loading");
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void Promise.resolve().then(async () => {
      const id = new URLSearchParams(window.location.search).get("req") ?? "";
      if (!/^[0-9a-f-]{36}$/i.test(id)) {
        setError("Ссылка на форму недействительна. Вернитесь в чат и запросите новую.");
        setStep("error");
        return;
      }
      setRequestId(id);
      const response = await fetch(`${apiUrl}/account/email-change/requests/${encodeURIComponent(id)}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error("Не удалось открыть запрос на смену почты.");
      setStep("verify");
    }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : "Ошибка загрузки.");
      setStep("error");
    });
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !requestId) return;
    setBusy(true);
    setError("");
    try {
      const endpoint = step === "verify" ? "verify" : "new-email";
      const body = step === "verify" ? { password } : { email };
      const response = await fetch(`${apiUrl}/account/email-change/requests/${encodeURIComponent(requestId)}/${endpoint}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => null) as { message?: string } | null;
      if (response.status === 401) {
        router.replace("/login");
        return;
      }
      if (!response.ok) throw new Error(result?.message ?? "Не удалось выполнить действие.");
      if (step === "verify") {
        setPassword("");
        setStep("email");
      } else {
        setEmail("");
        setStep("sent");
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось выполнить действие.");
    } finally {
      setBusy(false);
    }
  }

  const activeStep = step === "verify" ? 1 : step === "email" ? 2 : step === "sent" ? 3 : 0;

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <div className={styles.content}>
          <section className={styles.card} aria-labelledby="form-title">
            <div className={styles.cardHeader}>
              <div className={styles.cardIcon}><Mail size={21} strokeWidth={1.7} aria-hidden="true" /></div>
              <div>
                <p className={styles.cardEyebrow}>НАСТРОЙКИ ПРОФИЛЯ</p>
                <h2 id="form-title">Смена почты</h2>
              </div>
            </div>

            <ol className={styles.progress} aria-label="Этапы смены почты">
              {["Проверка", "Новый адрес", "Подтверждение"].map((label, index) => {
                const number = index + 1;
                const complete = activeStep > number;
                const active = activeStep === number;
                return (
                  <li className={active ? styles.progressActive : complete ? styles.progressComplete : ""} key={label} aria-current={active ? "step" : undefined}>
                    <span className={styles.progressMarker}>{complete ? <Check size={13} aria-hidden="true" /> : number}</span>
                    <span>{label}</span>
                  </li>
                );
              })}
            </ol>

            {step === "loading" && (
              <div className={styles.status} role="status"><LoaderCircle size={18} className={styles.spinner} aria-hidden="true" /> Проверяем защищённую ссылку…</div>
            )}

            {step === "error" && (
              <div className={styles.resultError} role="alert">
                <AlertCircle size={19} aria-hidden="true" />
                <div><strong>Не удалось открыть форму</strong><p>{error}</p><Link href="/chat">Вернуться в чат <ArrowRight size={14} aria-hidden="true" /></Link></div>
              </div>
            )}

            {step === "verify" && (
              <form className={styles.form} onSubmit={submit}>
                <div className={styles.formCopy}><h3>Подтвердите аккаунт</h3><p>Введите пароль, с которым вы обычно входите в Loza365.</p></div>
                <div className={styles.field}>
                  <label htmlFor="current-password">Текущий пароль</label>
                  <input id="current-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required maxLength={200} autoFocus />
                </div>
                {error && <p className={styles.inlineError} role="alert"><AlertCircle size={15} aria-hidden="true" />{error}</p>}
                <button className={styles.primaryButton} disabled={busy || !password}>
                  {busy ? <><LoaderCircle size={17} className={styles.spinner} aria-hidden="true" /> Проверяем…</> : <>Подтвердить аккаунт <ArrowRight size={17} aria-hidden="true" /></>}
                </button>
              </form>
            )}

            {step === "email" && (
              <form className={styles.form} onSubmit={submit}>
                <div className={styles.formCopy}><h3>Укажите новый адрес</h3><p>На него придёт одноразовая ссылка подтверждения. Адрес изменится после перехода по ней.</p></div>
                <div className={styles.field}>
                  <label htmlFor="new-email">Новая почта</label>
                  <input id="new-email" type="email" autoComplete="email" inputMode="email" placeholder="name@example.com" value={email} onChange={(event) => setEmail(event.target.value)} required maxLength={255} autoFocus />
                </div>
                {error && <p className={styles.inlineError} role="alert"><AlertCircle size={15} aria-hidden="true" />{error}</p>}
                <button className={styles.primaryButton} disabled={busy || !email}>
                  {busy ? <><LoaderCircle size={17} className={styles.spinner} aria-hidden="true" /> Отправляем…</> : <>Отправить ссылку <ArrowRight size={17} aria-hidden="true" /></>}
                </button>
                <button className={styles.textButton} type="button" onClick={() => { setError(""); setStep("verify"); }}>Назад к проверке пароля</button>
              </form>
            )}

            {step === "sent" && (
              <div className={styles.resultSuccess} role="status">
                <span className={styles.successIcon}><CheckCircle2 size={22} aria-hidden="true" /></span>
                <div className={styles.formCopy}><h3>Письмо отправлено</h3><p>Перейдите по ссылке из письма в течение часа. Старая почта продолжит работать, пока вы не подтвердите новый адрес.</p></div>
                {showDevMailbox && <Link className={styles.mailboxButton} href="/dev/mailbox"><Mail size={16} aria-hidden="true" /> Открыть тестовое письмо <ArrowRight size={15} aria-hidden="true" /></Link>}
                <Link className={styles.secondaryButton} href="/chat">Вернуться в чат</Link>
              </div>
            )}

            <div className={styles.cardFooter}><ShieldCheck size={15} aria-hidden="true" /><span>Защищённое соединение · Ссылка действует один час</span></div>
          </section>
        </div>
      </div>
    </main>
  );
}
