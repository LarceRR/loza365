CREATE TABLE "vines" (
    "id" VARCHAR(40) NOT NULL,
    "variety" VARCHAR(100) NOT NULL,
    "plot" VARCHAR(100) NOT NULL,
    "row" INTEGER NOT NULL,
    "bush" INTEGER NOT NULL,

    CONSTRAINT "vines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "vine_assignments" (
    "id" VARCHAR(40) NOT NULL,
    "certificate_id" VARCHAR(40) NOT NULL,
    "vine_id" VARCHAR(40) NOT NULL,
    "from_at" TIMESTAMPTZ(3) NOT NULL,
    "until_at" TIMESTAMPTZ(3),

    CONSTRAINT "vine_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vine_assignments_certificate_id_fkey" FOREIGN KEY ("certificate_id")
        REFERENCES "certificates"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "vine_assignments_vine_id_fkey" FOREIGN KEY ("vine_id")
        REFERENCES "vines"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "vine_assignments_certificate_id_idx" ON "vine_assignments"("certificate_id");
CREATE INDEX "vine_assignments_vine_id_idx" ON "vine_assignments"("vine_id");
CREATE UNIQUE INDEX "vine_assignments_one_active_per_certificate"
    ON "vine_assignments"("certificate_id") WHERE "until_at" IS NULL;

CREATE TABLE "nameplates" (
    "id" VARCHAR(40) NOT NULL,
    "certificate_id" VARCHAR(40) NOT NULL,
    "printed_name" VARCHAR(200) NOT NULL,
    "manufactured_at" TIMESTAMPTZ(3),
    "installed_at" TIMESTAMPTZ(3),

    CONSTRAINT "nameplates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "nameplates_certificate_id_fkey" FOREIGN KEY ("certificate_id")
        REFERENCES "certificates"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "nameplates_certificate_id_key" ON "nameplates"("certificate_id");
