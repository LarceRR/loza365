"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Headset,
  LoaderCircle,
  UserRound,
} from "lucide-react";
import styles from "./page.module.css";

type TestProfile = {
  id: string;
  fullName: string;
  role: "CLIENT" | "MANAGER";
};

type ProfileSectionProps = {
  role: TestProfile["role"];
  profiles: TestProfile[];
  loading: boolean;
  pendingProfile: string | null;
  onSelect: (profile: TestProfile) => void;
};

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

function ProfileSection({
  role,
  profiles,
  loading,
  pendingProfile,
  onSelect,
}: ProfileSectionProps) {
  const isManager = role === "MANAGER";
  const title = isManager ? "Выберите профиль менеджера" : "Выберите профиль клиента";

  return (
    <section className={styles.selector} aria-labelledby={isManager ? "manager-title" : "client-title"}>
      <div className={styles.selectorHeading}>
        <p className={styles.selectorEyebrow}>{isManager ? "МЕНЕДЖЕРЫ" : "КЛИЕНТЫ"}</p>
        <h2 id={isManager ? "manager-title" : "client-title"}>{title}</h2>
        <p>
          {isManager
            ? "Откройте рабочее пространство службы поддержки."
            : "Откройте кабинет выбранного клиента."}
        </p>
      </div>

      {loading ? (
        <div className={styles.loading} role="status">
          <LoaderCircle size={18} className={styles.spinner} aria-hidden="true" />
          Загружаем профили…
        </div>
      ) : profiles.length > 0 ? (
        <div
          className={styles.profileList}
          data-testid={isManager ? "manager-profiles" : "client-profiles"}
        >
          {profiles.map((profile) => {
            const pending = pendingProfile === profile.id;
            return (
              <button
                className={styles.profile}
                key={profile.id}
                type="button"
                disabled={pendingProfile !== null}
                onClick={() => onSelect(profile)}
              >
                <span className={styles.avatar} aria-hidden="true">
                  {isManager
                    ? <Headset size={18} strokeWidth={1.7} />
                    : <UserRound size={18} strokeWidth={1.7} />}
                </span>
                <span className={styles.profileInfo}>
                  <strong>{profile.fullName}</strong>
                  <span>{isManager ? "Менеджер поддержки" : "Клиент"}</span>
                </span>
                <span className={styles.profileAction}>
                  {pending
                    ? <LoaderCircle size={17} className={styles.spinner} aria-label="Выполняется вход" />
                    : <ArrowRight size={17} strokeWidth={1.7} aria-hidden="true" />}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className={styles.empty}>
          {isManager
            ? "Тестовых профилей менеджеров пока нет."
            : "Тестовых профилей клиентов пока нет."}
        </p>
      )}
    </section>
  );
}

export default function LoginPage() {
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
      window.location.replace(result.user.role === "MANAGER" ? "/manager" : "/chat");
    } catch (reason) {
      setError(reason instanceof Error
        ? reason.message
        : "Не удалось выполнить вход. Попробуйте ещё раз.");
    } finally {
      setPendingProfile(null);
    }
  }

  const clients = profiles.filter((profile) => profile.role === "CLIENT");
  const managers = profiles.filter((profile) => profile.role === "MANAGER");

  return (
    <main className={styles.page}>
      <div className={styles.shell}>
        <h1 className={styles.visuallyHidden}>Выберите профиль</h1>

        {error && (
          <p className={styles.error} role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}

        <div className={styles.content}>
          <ProfileSection
            role="CLIENT"
            profiles={clients}
            loading={loading}
            pendingProfile={pendingProfile}
            onSelect={signIn}
          />
          <ProfileSection
            role="MANAGER"
            profiles={managers}
            loading={loading}
            pendingProfile={pendingProfile}
            onSelect={signIn}
          />
        </div>
      </div>
    </main>
  );
}
