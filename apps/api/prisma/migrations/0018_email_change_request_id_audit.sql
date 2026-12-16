CREATE TYPE "EmailChangeStatus" AS ENUM ('STARTED', 'PENDING', 'CONFIRMED', 'EXPIRED', 'FAILED');

ALTER TABLE "audit_log" ADD COLUMN "request_id" VARCHAR(64);
CREATE INDEX "audit_log_request_id_idx" ON "audit_log"("request_id");

ALTER TABLE "assistant_tasks" ADD COLUMN "request_id" VARCHAR(64);
CREATE INDEX "assistant_tasks_request_id_idx" ON "assistant_tasks"("request_id");

CREATE TABLE "email_change_requests" (
  "id" UUID NOT NULL,
  "profile_id" VARCHAR(40) NOT NULL,
  "new_email" VARCHAR(255),
  "token_hash" VARCHAR(64),
  "status" "EmailChangeStatus" NOT NULL DEFAULT 'STARTED',
  "password_verified_at" TIMESTAMPTZ(3),
  "expires_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "confirmed_at" TIMESTAMPTZ(3),
  CONSTRAINT "email_change_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "email_change_requests_profile_id_fkey" FOREIGN KEY ("profile_id")
    REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "email_change_requests_token_hash_key" ON "email_change_requests"("token_hash");
CREATE INDEX "email_change_requests_profile_id_created_at_idx" ON "email_change_requests"("profile_id", "created_at");
CREATE INDEX "email_change_requests_expires_at_idx" ON "email_change_requests"("expires_at");

CREATE TABLE "dev_mail" (
  "id" UUID NOT NULL,
  "request_id" UUID NOT NULL,
  "recipient" VARCHAR(255) NOT NULL,
  "subject" VARCHAR(255) NOT NULL,
  "confirmation_url" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "dev_mail_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "dev_mail_request_id_fkey" FOREIGN KEY ("request_id")
    REFERENCES "email_change_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "dev_mail_request_id_key" ON "dev_mail"("request_id");
CREATE INDEX "dev_mail_created_at_idx" ON "dev_mail"("created_at");
