CREATE TYPE "RecipientNameMode" AS ENUM ('NAMED', 'AT_ACTIVATION');

CREATE TABLE "certificates" (
    "id" VARCHAR(40) NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "order_item_id" VARCHAR(40) NOT NULL,
    "recipient_name" VARCHAR(200),
    "recipient_name_mode" "RecipientNameMode" NOT NULL,
    "recipient_email" VARCHAR(255),
    "activated_at" TIMESTAMPTZ(3),
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "certificates_order_item_id_fkey" FOREIGN KEY ("order_item_id")
        REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "certificates_code_key" ON "certificates"("code");
CREATE UNIQUE INDEX "certificates_order_item_id_key" ON "certificates"("order_item_id");

CREATE TABLE "ownerships" (
    "id" VARCHAR(40) NOT NULL,
    "certificate_id" VARCHAR(40) NOT NULL,
    "profile_id" VARCHAR(40) NOT NULL,
    "from_at" TIMESTAMPTZ(3) NOT NULL,
    "until_at" TIMESTAMPTZ(3),

    CONSTRAINT "ownerships_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ownerships_certificate_id_fkey" FOREIGN KEY ("certificate_id")
        REFERENCES "certificates"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ownerships_profile_id_fkey" FOREIGN KEY ("profile_id")
        REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "ownerships_certificate_id_idx" ON "ownerships"("certificate_id");
CREATE INDEX "ownerships_profile_id_idx" ON "ownerships"("profile_id");
CREATE UNIQUE INDEX "ownerships_one_active_per_certificate"
    ON "ownerships"("certificate_id") WHERE "until_at" IS NULL;
