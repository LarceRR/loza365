CREATE TYPE "ProfileRole" AS ENUM ('CLIENT', 'MANAGER');

CREATE TABLE "profiles" (
    "id" VARCHAR(40) NOT NULL,
    "role" "ProfileRole" NOT NULL,
    "full_name" VARCHAR(200) NOT NULL,
    "login_email" VARCHAR(255) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "profiles_login_email_key" ON "profiles"("login_email");

CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "profile_id" VARCHAR(40) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sessions_profile_id_fkey" FOREIGN KEY ("profile_id")
        REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "sessions_profile_id_idx" ON "sessions"("profile_id");
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

CREATE TABLE "telegram_connections" (
    "id" VARCHAR(40) NOT NULL,
    "profile_id" VARCHAR(40) NOT NULL,
    "connected_at" TIMESTAMPTZ(3) NOT NULL,
    "disconnected_at" TIMESTAMPTZ(3),

    CONSTRAINT "telegram_connections_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "telegram_connections_profile_id_fkey" FOREIGN KEY ("profile_id")
        REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "telegram_connections_profile_id_idx" ON "telegram_connections"("profile_id");
CREATE UNIQUE INDEX "telegram_connections_one_active_per_profile"
    ON "telegram_connections"("profile_id") WHERE "disconnected_at" IS NULL;
