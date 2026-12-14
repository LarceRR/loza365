CREATE TYPE "PendingActionEntity" AS ENUM ('PROFILE', 'CERTIFICATE');
CREATE TYPE "PendingActionField" AS ENUM (
    'PROFILE_FULL_NAME',
    'CERTIFICATE_RECIPIENT_NAME',
    'GIFT_RECIPIENT_NAME'
);
CREATE TYPE "PendingActionStatus" AS ENUM (
    'PENDING', 'CONFIRMED', 'CANCELLED', 'EXPIRED', 'FAILED'
);
CREATE TYPE "JobType" AS ENUM ('REGENERATE_CERTIFICATE_PDF');
CREATE TYPE "JobStatus" AS ENUM ('QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED');

CREATE TABLE "pending_actions" (
    "id" UUID NOT NULL,
    "profile_id" VARCHAR(40) NOT NULL,
    "conversation_id" VARCHAR(40) NOT NULL,
    "entity" "PendingActionEntity" NOT NULL,
    "entity_id" VARCHAR(40) NOT NULL,
    "field" "PendingActionField" NOT NULL,
    "old_value" TEXT,
    "new_value" TEXT NOT NULL,
    "expected_version" INTEGER NOT NULL,
    "status" "PendingActionStatus" NOT NULL DEFAULT 'PENDING',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(3),
    "result" JSONB,

    CONSTRAINT "pending_actions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pending_actions_profile_id_fkey" FOREIGN KEY ("profile_id")
        REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "pending_actions_conversation_id_fkey" FOREIGN KEY ("conversation_id")
        REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "pending_actions_profile_id_conversation_id_idx"
    ON "pending_actions"("profile_id", "conversation_id");
CREATE INDEX "pending_actions_expires_at_idx" ON "pending_actions"("expires_at");
CREATE UNIQUE INDEX "pending_actions_one_pending_per_target"
    ON "pending_actions"("conversation_id", "entity", "entity_id", "field")
    WHERE "status" = 'PENDING';

CREATE TABLE "jobs" (
    "id" UUID NOT NULL,
    "pending_action_id" UUID NOT NULL,
    "type" "JobType" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'QUEUED',
    "payload" JSONB NOT NULL,
    "error_code" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "jobs_pending_action_id_fkey" FOREIGN KEY ("pending_action_id")
        REFERENCES "pending_actions"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "jobs_pending_action_id_key" ON "jobs"("pending_action_id");
CREATE INDEX "jobs_status_created_at_idx" ON "jobs"("status", "created_at");

CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "actor_id" VARCHAR(40) NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "entity" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(80) NOT NULL,
    "outcome" VARCHAR(20) NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "audit_log_actor_id_created_at_idx"
    ON "audit_log"("actor_id", "created_at");
CREATE INDEX "audit_log_entity_entity_id_idx"
    ON "audit_log"("entity", "entity_id");
