ALTER TABLE "pending_actions"
  ADD COLUMN "source_task_id" UUID;

ALTER TABLE "pending_actions"
  ADD CONSTRAINT "pending_actions_source_task_id_fkey"
  FOREIGN KEY ("source_task_id")
  REFERENCES "assistant_tasks"("id")
  ON DELETE SET NULL
  ON UPDATE CASCADE;

CREATE UNIQUE INDEX "pending_actions_source_task_id_key"
  ON "pending_actions"("source_task_id");
