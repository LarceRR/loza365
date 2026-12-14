CREATE TYPE "OrderKind" AS ENUM ('SELF', 'GIFT');
CREATE TYPE "PaymentStatus" AS ENUM ('UNPAID', 'PAID', 'REFUNDED');
CREATE TYPE "OrderStatus" AS ENUM ('NEW', 'PROCESSING', 'COMPLETED', 'CANCELLED');

CREATE TABLE "orders" (
    "id" UUID NOT NULL,
    "number" VARCHAR(50) NOT NULL,
    "buyer_id" UUID NOT NULL,
    "kind" "OrderKind" NOT NULL,
    "payment_status" "PaymentStatus" NOT NULL,
    "status" "OrderStatus" NOT NULL,
    "gift_recipient_name" VARCHAR(100),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "orders_number_key" ON "orders"("number");
CREATE INDEX "orders_buyer_id_idx" ON "orders"("buyer_id");

ALTER TABLE "orders" ADD CONSTRAINT "orders_buyer_id_fkey"
    FOREIGN KEY ("buyer_id") REFERENCES "profiles"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;
