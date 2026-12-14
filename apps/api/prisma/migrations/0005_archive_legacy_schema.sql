ALTER TABLE "kb_articles" RENAME TO "legacy_v1_kb_articles";
ALTER TABLE "certificates" RENAME TO "legacy_v1_certificates";
ALTER TABLE "orders" RENAME TO "legacy_v1_orders";
ALTER TABLE "sessions" RENAME TO "legacy_v1_sessions";
ALTER TABLE "profiles" RENAME TO "legacy_v1_profiles";

ALTER INDEX "kb_articles_pkey" RENAME TO "legacy_v1_kb_articles_pkey";
ALTER INDEX "kb_articles_slug_key" RENAME TO "legacy_v1_kb_articles_slug_key";
ALTER INDEX "certificates_pkey" RENAME TO "legacy_v1_certificates_pkey";
ALTER INDEX "certificates_number_key" RENAME TO "legacy_v1_certificates_number_key";
ALTER INDEX "certificates_order_id_idx" RENAME TO "legacy_v1_certificates_order_id_idx";
ALTER INDEX "certificates_owner_id_idx" RENAME TO "legacy_v1_certificates_owner_id_idx";
ALTER INDEX "orders_pkey" RENAME TO "legacy_v1_orders_pkey";
ALTER INDEX "orders_number_key" RENAME TO "legacy_v1_orders_number_key";
ALTER INDEX "orders_buyer_id_idx" RENAME TO "legacy_v1_orders_buyer_id_idx";
ALTER INDEX "sessions_pkey" RENAME TO "legacy_v1_sessions_pkey";
ALTER INDEX "sessions_profile_id_idx" RENAME TO "legacy_v1_sessions_profile_id_idx";
ALTER INDEX "sessions_expires_at_idx" RENAME TO "legacy_v1_sessions_expires_at_idx";
ALTER INDEX "profiles_pkey" RENAME TO "legacy_v1_profiles_pkey";
ALTER INDEX "profiles_email_key" RENAME TO "legacy_v1_profiles_email_key";

ALTER TYPE "PlateStatus" RENAME TO "LegacyV1PlateStatus";
ALTER TYPE "CertificateStatus" RENAME TO "LegacyV1CertificateStatus";
ALTER TYPE "OrderStatus" RENAME TO "LegacyV1OrderStatus";
ALTER TYPE "PaymentStatus" RENAME TO "LegacyV1PaymentStatus";
ALTER TYPE "OrderKind" RENAME TO "LegacyV1OrderKind";
ALTER TYPE "ProfileRole" RENAME TO "LegacyV1ProfileRole";
