CREATE TYPE "KnowledgeStatus" AS ENUM ('PUBLISHED', 'ARCHIVED');

CREATE TABLE "knowledge_base" (
    "id" VARCHAR(40) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "text" TEXT NOT NULL,
    "status" "KnowledgeStatus" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "knowledge_base_pkey" PRIMARY KEY ("id")
);
