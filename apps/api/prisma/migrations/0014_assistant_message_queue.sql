CREATE TYPE "AssistantTaskStatus" AS ENUM (
  'QUEUED',
  'PROCESSING',
  'RETRYING',
  'COMPLETED',
  'FAILED'
);

ALTER TABLE "messages"
  ADD COLUMN "sequence" BIGSERIAL;

WITH ordered_messages AS (
  SELECT "id", ROW_NUMBER() OVER (ORDER BY "sent_at" ASC, "id" ASC) AS "position"
  FROM "messages"
)
UPDATE "messages" AS message
SET "sequence" = ordered_messages."position"
FROM ordered_messages
WHERE message."id" = ordered_messages."id";

SELECT setval(
  pg_get_serial_sequence('messages', 'sequence'),
  COALESCE((SELECT MAX("sequence") FROM "messages"), 1),
  EXISTS(SELECT 1 FROM "messages")
);

CREATE UNIQUE INDEX "messages_sequence_key"
  ON "messages"("sequence");

ALTER TABLE "messages"
  ADD COLUMN "client_message_id" UUID;

CREATE UNIQUE INDEX "messages_client_message_id_key"
  ON "messages"("client_message_id");

CREATE TABLE "assistant_tasks" (
  "id" UUID NOT NULL,
  "conversation_id" VARCHAR(40) NOT NULL,
  "message_id" VARCHAR(40) NOT NULL,
  "status" "AssistantTaskStatus" NOT NULL DEFAULT 'QUEUED',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 3,
  "available_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "locked_at" TIMESTAMPTZ(3),
  "lock_token" UUID,
  "last_error_code" VARCHAR(80),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "assistant_tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assistant_tasks_conversation_id_fkey"
    FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "assistant_tasks_message_id_fkey"
    FOREIGN KEY ("message_id") REFERENCES "messages"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "assistant_tasks_attempts_check" CHECK ("attempts" >= 0),
  CONSTRAINT "assistant_tasks_max_attempts_check" CHECK ("max_attempts" > 0)
);

CREATE UNIQUE INDEX "assistant_tasks_message_id_key"
  ON "assistant_tasks"("message_id");
CREATE INDEX "assistant_tasks_status_available_created_idx"
  ON "assistant_tasks"("status", "available_at", "created_at");
CREATE UNIQUE INDEX "assistant_tasks_one_processing_per_conversation"
  ON "assistant_tasks"("conversation_id")
  WHERE "status" = 'PROCESSING';
