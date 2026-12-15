"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Headset,
  LoaderCircle,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { BrandLockup } from "../../components/brand-lockup.js";
import styles from "./page.module.css";

type TestProfile = {
  id: string;
  fullName: string;
  role: "CLIENT" | "MANAGER";
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export default function LoginPage() {
  const router = useRouter();
  const [profiles, setProfiles] = useState<TestProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingProfile, setPendingProfile] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const response = await fetch(apiUrl + "/auth/test-profiles", {
          credentials: "include",
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Не удалось загрузить тестовые профили.");
        const result = await response.json() as TestProfile[];
        if (active) setProfiles(result);
      } catch {
        if (active) setError("Сервер пока недоступен. Убедитесь, что API запущен.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => { active = false; };
  }, []);

  async function signIn(profile: TestProfile) {
    setPendingProfile(profile.id);
    setError("");

    try {
      const response = await fetch(apiUrl + "/auth/fake-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ profileId: profile.id }),
      });
      if (!response.ok) throw new Error("Не удалось войти под этим профилем.");
      const result = await response.json() as {
        user: { role: "CLIENT" | "MANAGER" };
      };
      router.replace(result.user.role === "MANAGER" ? "/manager" : "/chat");
    } catch (reason) {
      setError(reason instanceof Error
        ? reason.message
        : "Не удалось выполнить вход. Попробуйте ещё раз.");
    } finally {
      setPendingProfile(null);
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <header className={styles.topbar}>
          <BrandLockup descriptor="Кабинет поддержки" />
          <span className={styles.environment}>ТЕСТОВЫЙ СТЕНД</span>
        </header>

        <div className={styles.content}>
          <section className={styles.intro} aria-labelledby="intro-title">
            <p className={styles.kicker}>LOZA365 · ТАМАНЬ</p>
            <h1 id="intro-title">Твоя лоза. Твоя история. Твой год.</h1>
            <p className={styles.introText}>
              Выберите демонстрационный профиль, чтобы проверить клиентский чат,
              работу ассистента и очередь менеджера.
            </p>
            <div className={styles.assurance}>
              <ShieldCheck size={18} strokeWidth={1.7} aria-hidden="true" />
              <span>Профили и данные используются только для проверки сценариев.</span>
            </div>
          </section>

          <section className={styles.selector} aria-labelledby="login-title">
            <div className={styles.selectorHeading}>
              <p className={styles.selectorEyebrow}>ВХОД В СИСТЕМУ</p>
              <h2 id="login-title">Выберите профиль</h2>
              <p>Доступные роли и тестовые аккаунты.</p>
            </div>

            {error && (
              <p className={styles.error} role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{error}</span>
              </p>
            )}

            {loading ? (
              <div className={styles.loading} role="status">
                <LoaderCircle size={18} className={styles.spinner} aria-hidden="true" />
                Загружаем профили…
              </div>
            ) : profiles.length > 0 ? (
              <div className={styles.profileList}>
                {profiles.map((profile) => {
                  const isManager = profile.role === "MANAGER";
                  const pending = pendingProfile === profile.id;
                  return (
                    <button
                      className={styles.profile}
                      key={profile.id}
                      type="button"
                      disabled={pendingProfile !== null}
                      onClick={() => void signIn(profile)}
                    >
                      <span className={styles.avatar} aria-hidden="true">
                        {isManager
                          ? <Headset size={19} strokeWidth={1.7} />
                          : <UserRound size={19} strokeWidth={1.7} />}
                      </span>
                      <span className={styles.profileInfo}>
                        <strong>{profile.fullName}</strong>
                        <span>{isManager ? "Менеджер поддержки" : "Клиент"}</span>
                      </span>
                      <span className={styles.profileAction}>
                        {pending
                          ? <LoaderCircle size={18} className={styles.spinner} aria-label="Выполняется вход" />
                          : <ArrowRight size={18} strokeWidth={1.7} aria-hidden="true" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              !error && (
                <p className={styles.empty}>
                  Тестовых профилей пока нет. Выполните сидирование базы данных.
                </p>
              )
            )}

            <div className={styles.selectorFooter}>
              <ShieldCheck size={15} strokeWidth={1.7} aria-hidden="true" />
              <span>Тестовая среда · реальные действия недоступны</span>
            </div>
          </section>
        </div>

        <footer className={styles.footer}>
          <span>Loza365</span>
          <span>Именная лоза на Тамани</span>
        </footer>
      </div>
    </main>
  );
}
