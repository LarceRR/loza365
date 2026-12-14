CREATE TYPE "PhotoStage" AS ENUM ('VINEYARD', 'NAMEPLATE_READY', 'INSTALLATION');
CREATE TYPE "PhotoReviewStatus" AS ENUM ('APPROVED', 'PENDING', 'REJECTED');
CREATE TYPE "DeliveryChannel" AS ENUM ('CABINET', 'TELEGRAM');
CREATE TYPE "DeliveryStatus" AS ENUM (
    'VISIBLE', 'NOT_PUBLISHED', 'PENDING', 'SCHEDULED', 'SENT',
    'SKIPPED', 'FAILED', 'REVOKED', 'UNKNOWN'
);
CREATE TYPE "DeliveryAttemptResult" AS ENUM ('SUCCESS', 'FAILED', 'UNKNOWN');

CREATE TABLE "photos" (
    "id" VARCHAR(40) NOT NULL,
    "assignment_id" VARCHAR(40) NOT NULL,
    "stage" "PhotoStage" NOT NULL,
    "captured_at" TIMESTAMPTZ(3) NOT NULL,
    "review_status" "PhotoReviewStatus" NOT NULL,
    "scheduled_publication_at" TIMESTAMPTZ(3),

    CONSTRAINT "photos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "photos_assignment_id_fkey" FOREIGN KEY ("assignment_id")
        REFERENCES "vine_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "photos_assignment_id_idx" ON "photos"("assignment_id");

CREATE TABLE "deliveries" (
    "id" VARCHAR(40) NOT NULL,
    "photo_id" VARCHAR(40) NOT NULL,
    "recipient_id" VARCHAR(40) NOT NULL,
    "channel" "DeliveryChannel" NOT NULL,
    "status" "DeliveryStatus" NOT NULL,
    "reason" VARCHAR(100),
    "next_attempt_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "deliveries_photo_id_fkey" FOREIGN KEY ("photo_id")
        REFERENCES "photos"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "deliveries_recipient_id_fkey" FOREIGN KEY ("recipient_id")
        REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "deliveries_photo_id_channel_idx" ON "deliveries"("photo_id", "channel");
CREATE INDEX "deliveries_recipient_id_idx" ON "deliveries"("recipient_id");

CREATE TABLE "delivery_attempts" (
    "id" VARCHAR(40) NOT NULL,
    "delivery_id" VARCHAR(40) NOT NULL,
    "attempt" INTEGER NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "result" "DeliveryAttemptResult" NOT NULL,
    "error_code" VARCHAR(100),

    CONSTRAINT "delivery_attempts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "delivery_attempts_delivery_id_fkey" FOREIGN KEY ("delivery_id")
        REFERENCES "deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "delivery_attempts_delivery_id_idx" ON "delivery_attempts"("delivery_id");
