CREATE TABLE "kb_articles" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(100) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" TEXT NOT NULL,
    "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "kb_articles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "kb_articles_slug_key" ON "kb_articles"("slug");
