CREATE TYPE "CertificateStatus" AS ENUM ('NOT_ACTIVATED', 'ACTIVE', 'CANCELLED');
CREATE TYPE "PlateStatus" AS ENUM ('NOT_MADE', 'MADE');

CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "number" VARCHAR(50) NOT NULL,
    "order_id" UUID NOT NULL,
    "owner_id" UUID,
    "name_on_certificate" VARCHAR(100),
    "status" "CertificateStatus" NOT NULL DEFAULT 'NOT_ACTIVATED',
    "plate_status" "PlateStatus" NOT NULL DEFAULT 'NOT_MADE',
    "activated_at" TIMESTAMPTZ(3),
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "certificates_number_key" ON "certificates"("number");
CREATE INDEX "certificates_order_id_idx" ON "certificates"("order_id");
CREATE INDEX "certificates_owner_id_idx" ON "certificates"("owner_id");

ALTER TABLE "certificates" ADD CONSTRAINT "certificates_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "orders"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_owner_id_fkey"
    FOREIGN KEY ("owner_id") REFERENCES "profiles"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
