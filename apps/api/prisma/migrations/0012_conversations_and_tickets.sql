CREATE TYPE "ConversationStatus" AS ENUM (
    'AI_ACTIVE', 'WAITING_FOR_MANAGER', 'MANAGER_ACTIVE', 'CLOSED'
);
CREATE TYPE "MessageRole" AS ENUM ('USER', 'ASSISTANT', 'MANAGER', 'SYSTEM');
CREATE TYPE "TicketPriority" AS ENUM ('NORMAL', 'URGENT');
CREATE TYPE "TicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED');

CREATE TABLE "conversations" (
    "id" VARCHAR(40) NOT NULL,
    "profile_id" VARCHAR(40) NOT NULL,
    "status" "ConversationStatus" NOT NULL,
    "assigned_manager_id" VARCHAR(40),

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "conversations_profile_id_fkey" FOREIGN KEY ("profile_id")
        REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "conversations_assigned_manager_id_fkey" FOREIGN KEY ("assigned_manager_id")
        REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "conversations_profile_id_idx" ON "conversations"("profile_id");
CREATE INDEX "conversations_assigned_manager_id_idx" ON "conversations"("assigned_manager_id");

CREATE TABLE "messages" (
    "id" VARCHAR(40) NOT NULL,
    "conversation_id" VARCHAR(40) NOT NULL,
    "sender_id" VARCHAR(40),
    "role" "MessageRole" NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL,
    "text" TEXT NOT NULL,
    "meta" JSONB,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id")
        REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id")
        REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "messages_conversation_id_sent_at_idx" ON "messages"("conversation_id", "sent_at");

CREATE TABLE "tickets" (
    "id" VARCHAR(40) NOT NULL,
    "number" SERIAL NOT NULL,
    "conversation_id" VARCHAR(40) NOT NULL,
    "priority" "TicketPriority" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "TicketStatus" NOT NULL,
    "assigned_to" VARCHAR(40),
    "summary" VARCHAR(500) NOT NULL,
    "facts" JSONB NOT NULL,
    "open_question" VARCHAR(500) NOT NULL,
    "dedup_key" VARCHAR(64) NOT NULL,

    CONSTRAINT "tickets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tickets_conversation_id_fkey" FOREIGN KEY ("conversation_id")
        REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "tickets_assigned_to_fkey" FOREIGN KEY ("assigned_to")
        REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "tickets_number_key" ON "tickets"("number");
CREATE INDEX "tickets_conversation_id_idx" ON "tickets"("conversation_id");
CREATE INDEX "tickets_assigned_to_idx" ON "tickets"("assigned_to");
CREATE UNIQUE INDEX "tickets_active_dedup_key"
    ON "tickets"("dedup_key") WHERE "status" <> 'RESOLVED';
