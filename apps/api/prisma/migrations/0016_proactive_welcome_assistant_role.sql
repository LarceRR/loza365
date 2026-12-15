-- A proactive greeting is displayed as an assistant utterance even though
-- the backend creates it deterministically without calling the LLM.
UPDATE "messages"
SET
  "role" = 'ASSISTANT'::"MessageRole",
  "meta" = COALESCE("meta", '{}'::jsonb) || '{"proactive": true}'::jsonb
WHERE
  "role" = 'SYSTEM'::"MessageRole"
  AND "meta" IS NOT NULL
  AND "meta" ? 'questionnaire';
