CREATE TYPE "PaymentStatus" AS ENUM ('PAID', 'PENDING');
CREATE TYPE "OrderStatus" AS ENUM ('COMPLETED', 'ISSUED', 'AWAITING_PAYMENT');
CREATE TYPE "OrderItemType" AS ENUM ('SELF', 'GIFT');

CREATE TABLE "orders" (
    "id" VARCHAR(40) NOT NULL,
    "buyer_id" VARCHAR(40) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "payment_status" "PaymentStatus" NOT NULL,
    "delivery_email" VARCHAR(255) NOT NULL,
    "status" "OrderStatus" NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "orders_buyer_id_fkey" FOREIGN KEY ("buyer_id")
        REFERENCES "profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "orders_buyer_id_idx" ON "orders"("buyer_id");

CREATE TABLE "order_items" (
    "id" VARCHAR(40) NOT NULL,
    "order_id" VARCHAR(40) NOT NULL,
    "type" "OrderItemType" NOT NULL,
    "package" VARCHAR(200) NOT NULL,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id")
        REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");
