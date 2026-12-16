CREATE TABLE "support_messages" (
  "id" TEXT NOT NULL,
  "request_id" TEXT NOT NULL,
  "author_id" TEXT,
  "is_admin" BOOLEAN NOT NULL,
  "body" TEXT NOT NULL,
  "client_id" TEXT NOT NULL,
  "legacy" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "support_messages_request_id_client_id_key" ON "support_messages"("request_id", "client_id");
CREATE INDEX "support_messages_request_id_created_at_id_idx" ON "support_messages"("request_id", "created_at", "id");
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "support_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "support_messages" ADD CONSTRAINT "support_messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Preserve the last response retained by the previous, single-response model.
-- Earlier overwritten responses are not recoverable from that model.
INSERT INTO "support_messages" ("id", "request_id", "author_id", "is_admin", "body", "client_id", "legacy", "created_at")
SELECT 'legacy-support-' || "id", "id", "handled_by_id", true, "admin_response", 'legacy', true, "updated_at"
FROM "support_requests" WHERE "admin_response" IS NOT NULL AND btrim("admin_response") <> '';
