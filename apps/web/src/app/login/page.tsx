"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./page.module.css";

type TestProfile = {
  id: string;
  fullName: string;
  role: "CLIENT" | "MANAGER";
};

type CurrentUser = Omit<TestProfile, "id"> & { profileId: string };

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export default function LoginPage() {
  const router = useRouter();
  const [profiles, setProfiles] = useState<TestProfile[]>([]);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingProfile, setPendingProfile] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const response = await fetch(`${apiUrl}/auth/test-profiles`, {
          credentials: "include",
        });
        if (!response.ok)
          throw new Error("Не удалось загрузить тестовые профили.");
        const result = (await response.json()) as TestProfile[];
        if (active) setProfiles(result);
      } catch {
        if (active) {
          setError("Сервер пока недоступен. Убедитесь, что API запущен.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, []);

  async function signIn(profile: TestProfile) {
    setPendingProfile(profile.id);
    setError("");

    try {
      const response = await fetch(`${apiUrl}/auth/fake-login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ profileId: profile.id }),
      });
      if (!response.ok) throw new Error("Не удалось войти под этим профилем.");
      const result = (await response.json()) as { user: CurrentUser };
      setUser(result.user);
      router.replace(result.user.role === "MANAGER" ? "/manager" : "/chat");
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Не удалось выполнить вход. Попробуйте ещё раз.",
      );
    } finally {
      setPendingProfile(null);
    }
  }

  async function signOut() {
    try {
      const response = await fetch(`${apiUrl}/auth/logout`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Не удалось завершить сеанс.");
      setError("");
    } catch {
      setError(
        "Не удалось завершить сеанс. Обновите страницу и попробуйте ещё раз.",
      );
    } finally {
      setUser(null);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="login-title">
        <div className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true">
            L
          </span>
          <span>Loza365</span>
        </div>

        <p className={styles.eyebrow}>КАБИНЕТ ПОДДЕРЖКИ</p>
        <h1 id="login-title">{user ? "Вы вошли" : "Добро пожаловать"}</h1>
        <p className={styles.description}>
          {user
            ? "Выберите тестовый профиль, чтобы проверить сценарии поддержки."
            : "Выберите тестовый профиль для входа в демонстрационный стенд."}
        </p>

        {user && (
          <div className={styles.session} role="status">
            <span className={styles.sessionDot} />
            <span>
              Сейчас вы вошли как <strong>{user.fullName}</strong>
            </span>
            <button className={styles.signOut} onClick={() => void signOut()}>
              Выйти
            </button>
            <a className={styles.signOut} href="/chat">
              Открыть чат
            </a>
          </div>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        {loading ? (
          <p className={styles.loading}>Загружаем профили…</p>
        ) : profiles.length > 0 ? (
          <div className={styles.profileList}>
            {profiles.map((profile) => (
              <button
                className={styles.profile}
                key={profile.id}
                type="button"
                disabled={pendingProfile !== null}
                onClick={() => void signIn(profile)}
              >
                <span className={styles.avatar} aria-hidden="true">
                  {profile.fullName.trim().charAt(0)}
                </span>
                <span className={styles.profileInfo}>
                  <span className={styles.profileName}>{profile.fullName}</span>
                  <span className={styles.profileRole}>
                    {profile.role === "MANAGER" ? "Менеджер" : "Клиент"}
                  </span>
                </span>
                <span className={styles.arrow} aria-hidden="true">
                  {pendingProfile === profile.id ? "…" : "→"}
                </span>
              </button>
            ))}
          </div>
        ) : (
          !error && (
            <p className={styles.loading}>
              Тестовых профилей пока нет. Выполните сидирование базы данных.
            </p>
          )
        )}

        <div className={styles.footer}>
          <span className={styles.lock} aria-hidden="true">
            ◈
          </span>
          Тестовый стенд · данные профилей демонстрационные
        </div>
      </section>
      <div className={styles.backgroundNote} aria-hidden="true">
        LOZA365
      </div>
    </main>
  );
}
