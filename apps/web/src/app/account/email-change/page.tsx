"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import styles from "./page.module.css";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export default function EmailChangePage() {
  const router = useRouter();
  const [requestId, setRequestId] = useState("");
  const [step, setStep] = useState<"loading" | "error" | "verify" | "email" | "sent">("loading");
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
      const response = await fetch(`${apiUrl}/account/email-change/requests/${encodeURIComponent(id)}`, { credentials: "include", cache: "no-store" });
      if (response.status === 401) { router.replace("/login"); return; }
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
      if (response.status === 401) { router.replace("/login"); return; }
      if (!response.ok) throw new Error(result?.message ?? "Не удалось выполнить действие.");
      if (step === "verify") { setPassword(""); setStep("email"); }
      else { setEmail(""); setStep("sent"); }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось выполнить действие.");
    } finally { setBusy(false); }
  }

  return (
    <main className={styles.page}>
      <section className={styles.panel}>
        <p className={styles.eyebrow}>LOZA365 · БЕЗОПАСНОСТЬ АККАУНТА</p>
        <h1>Смена почты для входа</h1>
        {step === "loading" ? <p>Проверяем ссылку…</p> : null}
        {step === "error" ? <div className={styles.success}><p>{error}</p><a href="/chat">Вернуться в чат</a></div> : null}
        {step === "verify" ? (
          <form onSubmit={submit}>
            <p>Сначала подтвердите, что это ваш аккаунт. Введите текущий пароль.</p>
            <label htmlFor="current-password">Текущий пароль</label>
            <input id="current-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required maxLength={200} />
            <button disabled={busy || !password}>{busy ? "Проверяем…" : "Продолжить"}</button>
          </form>
        ) : null}
        {step === "email" ? (
          <form onSubmit={submit}>
            <p>Укажите новый адрес. Он начнёт использоваться для входа только после подтверждения по ссылке.</p>
            <label htmlFor="new-email">Новая почта</label>
            <input id="new-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={255} />
            <button disabled={busy || !email}>{busy ? "Отправляем…" : "Отправить ссылку"}</button>
          </form>
        ) : null}
        {step === "sent" ? (
          <div className={styles.success}>
            <strong>Проверьте почту</strong>
            <p>Мы отправили одноразовую ссылку. Старый адрес продолжает работать, пока вы не подтвердите новый. Ссылка действует один час.</p>
            <a href="/chat">Вернуться в чат</a>
          </div>
        ) : null}
        {error ? <p className={styles.error} role="alert">{error}</p> : null}
        <p className={styles.note}>Пароль и коды подтверждения не отправляются в чат.</p>
      </section>
    </main>
  );
}
