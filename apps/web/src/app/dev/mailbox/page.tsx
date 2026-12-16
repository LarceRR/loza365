"use client";

import { useEffect, useState } from "react";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
type Mail = { id: string; recipient: string; subject: string; confirmationUrl: string; createdAt: string };

export default function DevMailboxPage() {
  const [messages, setMessages] = useState<Mail[]>([]);
  const [error, setError] = useState("");
  async function load() {
    try {
      const response = await fetch(`${apiUrl}/dev/mailbox`, { cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 404 ? "Почтовый ящик доступен только в тестовой среде." : "Не удалось загрузить письма.");
      setMessages(await response.json() as Mail[]);
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Ошибка загрузки."); }
  }
  useEffect(() => { void Promise.resolve().then(load); }, []);
  return <main style={{minHeight:"100vh",padding:"32px 20px",background:"#0b0c0d",color:"#f4f4f2"}}><section style={{maxWidth:900,margin:"0 auto"}}><p style={{fontSize:11,letterSpacing:".12em",color:"#9a9d9e"}}>LOZA365 · DEV TOOLS</p><h1 style={{fontSize:30}}>Тестовый почтовый ящик</h1><p style={{color:"#aeb2b1"}}>Локальная имитация писем подтверждения. Не используется в production.</p>{error&&<p role="alert">{error}</p>}{messages.length===0&&!error&&<p>Писем пока нет.</p>}<div style={{display:"grid",gap:12,marginTop:24}}>{messages.map((mail)=><article key={mail.id} style={{padding:18,border:"1px solid #303334",background:"#121516"}}><strong>{mail.subject}</strong><p style={{color:"#aeb2b1"}}>{mail.recipient} · {new Date(mail.createdAt).toLocaleString("ru-RU")}</p><a style={{color:"#fff"}} href={mail.confirmationUrl.startsWith("http")?mail.confirmationUrl:`/account/email-change/confirm?${mail.confirmationUrl.split("?")[1]}`}>Подтвердить новую почту</a></article>)}</div></section></main>;
}
