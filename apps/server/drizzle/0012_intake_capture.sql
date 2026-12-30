CREATE TABLE "intake_capture" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"visit_id" uuid NOT NULL,
	"asset_id" uuid,
	"field_name" text NOT NULL,
	"ocr_candidate" text,
	"confirmed_value" text NOT NULL,
	"decision" text NOT NULL,
	"confirmed_by_membership_id" uuid NOT NULL,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "intake_capture_visit_field_uq" UNIQUE("visit_id","field_name"),
	CONSTRAINT "intake_capture_field_ck" CHECK ("intake_capture"."field_name" in ('plate','vin','odometer')),
	CONSTRAINT "intake_capture_decision_ck" CHECK ("intake_capture"."decision" in ('manual','confirmed','corrected')),
	CONSTRAINT "intake_capture_value_ck" CHECK (btrim("intake_capture"."confirmed_value") <> ''),
	CONSTRAINT "intake_capture_candidate_ck" CHECK (("intake_capture"."decision" = 'manual' and "intake_capture"."ocr_candidate" is null)
        or ("intake_capture"."decision" = 'confirmed' and "intake_capture"."ocr_candidate" is not null and "intake_capture"."ocr_candidate" = "intake_capture"."confirmed_value")
        or ("intake_capture"."decision" = 'corrected' and "intake_capture"."ocr_candidate" is not null and "intake_capture"."ocr_candidate" <> "intake_capture"."confirmed_value"))
);
--> statement-breakpoint
ALTER TABLE "intake_capture" ADD CONSTRAINT "intake_capture_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_capture" ADD CONSTRAINT "intake_capture_tenant_id_visit_id_service_visit_tenant_id_id_fk" FOREIGN KEY ("tenant_id","visit_id") REFERENCES "public"."service_visit"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_capture" ADD CONSTRAINT "intake_capture_tenant_id_asset_id_media_asset_tenant_id_id_fk" FOREIGN KEY ("tenant_id","asset_id") REFERENCES "public"."media_asset"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intake_capture" ADD CONSTRAINT "intake_capture_tenant_id_confirmed_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","confirmed_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;

-- RLS, audit, insert-only rows and the open-visit lock. Runs as ge_owner.
--> statement-breakpoint
ALTER TABLE intake_capture ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE intake_capture FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON intake_capture TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON intake_capture TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE TRIGGER intake_capture_audit AFTER INSERT OR UPDATE OR DELETE ON intake_capture FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
REVOKE UPDATE, DELETE ON intake_capture FROM ge_app, ge_platform;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reject_when_visit_not_open() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  op uuid;
  vid uuid;
  st visit_status;
BEGIN
  IF TG_TABLE_NAME IN ('service_operation', 'visit_media', 'intake_capture') THEN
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
CREATE TRIGGER intake_capture_visit_lock BEFORE INSERT ON intake_capture FOR EACH ROW EXECUTE FUNCTION reject_when_visit_not_open();
