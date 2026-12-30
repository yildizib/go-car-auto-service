CREATE TABLE "media_asset" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"status" text DEFAULT 'stored' NOT NULL,
	"uploaded_by_membership_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_asset_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "media_asset_key_uq" UNIQUE("tenant_id","storage_key"),
	CONSTRAINT "media_asset_mime_ck" CHECK ("media_asset"."mime_type" in ('image/jpeg','image/png','image/webp','image/heic','image/heif')),
	CONSTRAINT "media_asset_size_ck" CHECK ("media_asset"."size_bytes" > 0),
	CONSTRAINT "media_asset_sha_ck" CHECK ("media_asset"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "media_asset_status_ck" CHECK ("media_asset"."status" = 'stored')
);
--> statement-breakpoint
CREATE TABLE "visit_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"visit_id" uuid NOT NULL,
	"operation_id" uuid,
	"asset_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"linked_by_membership_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_membership_id" uuid,
	"void_reason" text,
	CONSTRAINT "visit_media_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "visit_media_purpose_ck" CHECK (("visit_media"."purpose" = 'intake' and "visit_media"."operation_id" is null) or ("visit_media"."purpose" = 'operation' and "visit_media"."operation_id" is not null)),
	CONSTRAINT "visit_media_void_ck" CHECK (("visit_media"."voided_at" is null and "visit_media"."voided_by_membership_id" is null and "visit_media"."void_reason" is null) or ("visit_media"."voided_at" is not null and "visit_media"."voided_by_membership_id" is not null and length(btrim("visit_media"."void_reason")) > 0))
);
--> statement-breakpoint
ALTER TABLE "service_visit" DROP CONSTRAINT "service_visit_closure_fields";--> statement-breakpoint
ALTER TABLE "service_operation" ADD CONSTRAINT "service_operation_tenant_visit_id_uq" UNIQUE("tenant_id","visit_id","id");--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_asset" ADD CONSTRAINT "media_asset_tenant_id_uploaded_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","uploaded_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_media" ADD CONSTRAINT "visit_media_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_media" ADD CONSTRAINT "visit_media_tenant_id_visit_id_service_visit_tenant_id_id_fk" FOREIGN KEY ("tenant_id","visit_id") REFERENCES "public"."service_visit"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_media" ADD CONSTRAINT "visit_media_operation_visit_fk" FOREIGN KEY ("tenant_id","visit_id","operation_id") REFERENCES "public"."service_operation"("tenant_id","visit_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_media" ADD CONSTRAINT "visit_media_tenant_id_asset_id_media_asset_tenant_id_id_fk" FOREIGN KEY ("tenant_id","asset_id") REFERENCES "public"."media_asset"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_media" ADD CONSTRAINT "visit_media_tenant_id_linked_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","linked_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_media" ADD CONSTRAINT "visit_media_tenant_id_voided_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","voided_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "visit_media_visit_idx" ON "visit_media" USING btree ("tenant_id","visit_id");--> statement-breakpoint
ALTER TABLE "service_visit" ADD CONSTRAINT "service_visit_closure_fields" CHECK (("service_visit"."status" = 'open' and "service_visit"."closed_at" is null and "service_visit"."result_summary" is null and "service_visit"."pending_items_reason" is null and "service_visit"."cancellation_reason" is null)
        or ("service_visit"."status" = 'closed' and "service_visit"."closed_at" is not null and coalesce(btrim("service_visit"."result_summary"), '') <> '' and "service_visit"."cancellation_reason" is null)
        or ("service_visit"."status" = 'canceled' and coalesce(btrim("service_visit"."cancellation_reason"), '') <> '' and "service_visit"."closed_at" is null and "service_visit"."result_summary" is null and "service_visit"."pending_items_reason" is null));--> statement-breakpoint
-- RLS, audit, open-visit lock and insert-only assets. Runs as ge_owner.
ALTER TABLE media_asset ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE media_asset FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON media_asset TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON media_asset TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE visit_media ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE visit_media FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON visit_media TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON visit_media TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE TRIGGER media_asset_audit AFTER INSERT OR UPDATE OR DELETE ON media_asset FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER visit_media_audit AFTER INSERT OR UPDATE OR DELETE ON visit_media FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reject_when_visit_not_open() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  op uuid;
  vid uuid;
  st visit_status;
BEGIN
  IF TG_TABLE_NAME IN ('service_operation', 'visit_media') THEN
    vid := CASE WHEN TG_OP = 'DELETE' THEN OLD.visit_id ELSE NEW.visit_id END;
  ELSE
    op := CASE WHEN TG_OP = 'DELETE' THEN OLD.operation_id ELSE NEW.operation_id END;
    SELECT visit_id INTO vid FROM service_operation WHERE id = op;
  END IF;
  SELECT status INTO st FROM service_visit WHERE id = vid;
  IF st IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'visit_not_open: visit % is %', vid, coalesce(st::text, 'missing') USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER visit_media_visit_lock BEFORE INSERT OR UPDATE OR DELETE ON visit_media FOR EACH ROW EXECUTE FUNCTION reject_when_visit_not_open();
--> statement-breakpoint
CREATE FUNCTION reject_media_asset_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'media_asset_immutable: assets are insert-only' USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER media_asset_immutable BEFORE UPDATE OR DELETE ON media_asset FOR EACH ROW EXECUTE FUNCTION reject_media_asset_change();
