-- Active-session lookups filter by platform_user_id and are bounded by the 3-session limit,
-- so no partial index on (ended_at is null) is added; revisit if EXPLAIN shows a need.
CREATE INDEX "support_session_platform_user_idx" ON "support_session" USING btree ("platform_user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "support_session" ADD CONSTRAINT "support_session_end_after_start" CHECK ("support_session"."ended_at" is null or "support_session"."ended_at" >= "support_session"."created_at");