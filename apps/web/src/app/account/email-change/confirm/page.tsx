"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, CheckCircle2, LoaderCircle, MailCheck, ShieldCheck } from "lucide-react";
import { BrandLockup } from "../../../../components/brand-lockup";
import styles from "./page.module.css";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export default function ConfirmEmailChangePage() {
  const [state, setState] = useState<"ready" | "loading" | "success" | "error">("loading");
  const [token, setToken] = useState<string | null>(null);
  const [message, setMessage] = useState("Подтвердите новый адрес, чтобы завершить смену почты.");
  const confirmationInFlight = useRef(false);
  const tokenProcessed = useRef(false);

  useEffect(() => {
    if (tokenProcessed.current) return;
    tokenProcessed.current = true;
    void Promise.resolve().then(() => {
      const confirmationToken = new URLSearchParams(window.location.search).get("token");
      window.history.replaceState(null, "", "/account/email-change/confirm");
      if (!confirmationToken) {
        setState("error");
        setMessage("Ссылка недействительна или уже использована.");
        return;
      }
      setToken(confirmationToken);
      setState("ready");
    });
  }, []);

  async function confirmAddress() {
    if (!token || confirmationInFlight.current) return;
    confirmationInFlight.current = true;
    setState("loading");
    try {
      const response = await fetch(`${apiUrl}/account/email-change/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      const result = await response.json().catch(() => null) as { message?: string } | null;
      if (!response.ok) throw new Error(result?.message ?? "Ссылка недействительна или уже использована.");
      setState("success");
      setMessage("Новый адрес подтверждён и теперь используется для входа.");
    } catch (reason: unknown) {
      setState("error");
      setMessage(reason instanceof Error ? reason.message : "Не удалось подтвердить адрес.");
    }
  }

  const title = state === "success" ? "Почта обновлена" : state === "error" ? "Ссылка не сработала" : state === "loading" ? token ? "Подтверждаем адрес" : "Подготавливаем ссылку" : "Подтверждение почты";

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.topbar}><BrandLockup descriptor="Безопасность аккаунта" /><span className={styles.secure}><ShieldCheck size={14} aria-hidden="true" /> ЗАЩИЩЁННОЕ ИЗМЕНЕНИЕ</span></header>
        <section className={styles.card} aria-live="polite" aria-busy={state === "loading"}>
          <div className={state === "error" ? styles.errorIcon : state === "success" ? styles.successIcon : styles.loadingIcon}>
            {state === "loading" ? <LoaderCircle size={25} className={styles.spinner} aria-hidden="true" /> : state === "error" ? <AlertCircle size={25} aria-hidden="true" /> : <CheckCircle2 size={25} aria-hidden="true" />}
          </div>
          <p className={styles.eyebrow}>ПОДТВЕРЖДЕНИЕ ПОЧТЫ</p>
          <h1>{title}</h1>
          <p className={styles.message}>{message}</p>
          {state === "success" && <div className={styles.info}><MailCheck size={17} aria-hidden="true" /><span>Теперь вы можете пользоваться новым адресом при входе в Loza365.</span></div>}
          {state === "ready" && <button className={styles.button} onClick={() => void confirmAddress()}>Подтвердить новый адрес <ArrowRight size={16} aria-hidden="true" /></button>}
          {state !== "ready" && state !== "loading" && <Link className={styles.button} href="/chat">Вернуться в Loza365 <ArrowRight size={16} aria-hidden="true" /></Link>}
          <p className={styles.footerNote}>Если вы не запрашивали смену почты, обратитесь в поддержку.</p>
        </section>
        <footer className={styles.footer}><span>Loza365</span><span>Именная лоза на Тамани</span></footer>
      </div>
    </main>
  );
}
