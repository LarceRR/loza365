"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export default function ConfirmEmailChangePage() {
  const [state, setState] = useState<"loading" | "success" | "error">("loading");
  const [message, setMessage] = useState("Подтверждаем новый адрес…");

  useEffect(() => {
    void Promise.resolve().then(() => {
      const token = new URLSearchParams(window.location.search).get("token");
      window.history.replaceState(null, "", "/account/email-change/confirm");
      if (!token) {
        setState("error");
        setMessage("Ссылка недействительна.");
        return;
      }
      return fetch(`${apiUrl}/account/email-change/confirm?token=${encodeURIComponent(token)}`, { cache: "no-store" })
        .then(async (response) => {
          const result = await response.json().catch(() => null) as { message?: string } | null;
          if (!response.ok) throw new Error(result?.message ?? "Ссылка недействительна или уже использована.");
          setState("success");
          setMessage("Новый адрес подтверждён. Теперь он используется для входа.");
        });
    }).catch((reason: unknown) => {
      setState("error");
      setMessage(reason instanceof Error ? reason.message : "Не удалось подтвердить адрес.");
    });
  }, []);

  return <main><meta name="referrer" content="no-referrer" /><div style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:24,background:"#0b0c0d",color:"#f4f4f2"}}><section style={{width:"min(100%,480px)",padding:32,border:"1px solid #292b2d",background:"#111314"}}><p style={{fontSize:11,letterSpacing:".12em",color:"#9a9d9e"}}>LOZA365 · ПОДТВЕРЖДЕНИЕ ПОЧТЫ</p><h1 style={{fontSize:28,margin:"18px 0"}}>{state==="success"?"Почта обновлена":state==="error"?"Не удалось подтвердить":"Подождите"}</h1><p style={{lineHeight:1.6,color:"#c5c8c7"}}>{message}</p><Link href="/chat" style={{display:"inline-block",marginTop:20,color:"#fff"}}>Вернуться в чат</Link></section></div></main>;
}
