CREATE TABLE "record_amendment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"visit_id" uuid,
	"vehicle_id" uuid,
	"before_data" jsonb NOT NULL,
	"after_data" jsonb NOT NULL,
	"reason" text NOT NULL,
	"actor_user_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "record_amendment_subject_ck" CHECK (("record_amendment"."visit_id" is not null and "record_amendment"."vehicle_id" is null) or ("record_amendment"."visit_id" is null and "record_amendment"."vehicle_id" is not null)),
	CONSTRAINT "record_amendment_reason_ck" CHECK (btrim("record_amendment"."reason") <> '')
);
--> statement-breakpoint
ALTER TABLE "record_amendment" ADD CONSTRAINT "record_amendment_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_amendment" ADD CONSTRAINT "record_amendment_actor_user_id_app_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."app_user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_amendment" ADD CONSTRAINT "record_amendment_tenant_id_visit_id_service_visit_tenant_id_id_fk" FOREIGN KEY ("tenant_id","visit_id") REFERENCES "public"."service_visit"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "record_amendment" ADD CONSTRAINT "record_amendment_tenant_id_vehicle_id_vehicle_tenant_id_id_fk" FOREIGN KEY ("tenant_id","vehicle_id") REFERENCES "public"."vehicle"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "record_amendment_visit_idx" ON "record_amendment" USING btree ("tenant_id","visit_id");--> statement-breakpoint
CREATE INDEX "record_amendment_vehicle_idx" ON "record_amendment" USING btree ("tenant_id","vehicle_id");--> statement-breakpoint
CREATE INDEX "audit_event_subject_idx" ON "audit_event" USING btree ("tenant_id","subject_type","subject_id","occurred_at");--> statement-breakpoint
-- RLS, audit and insert-only grants. Runs as ge_owner.
ALTER TABLE record_amendment ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE record_amendment FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON record_amendment TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON record_amendment TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
REVOKE UPDATE, DELETE ON record_amendment FROM ge_app, ge_platform;
--> statement-breakpoint
CREATE TRIGGER record_amendment_audit AFTER INSERT OR UPDATE OR DELETE ON record_amendment FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
-- A closed visit may change only its amendable columns, and only inside an amendment transaction
-- (`app.amendment = 'on'`). Open visits stay editable; canceled visits are never amendable.
CREATE OR REPLACE FUNCTION reject_update_when_visit_not_open() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  amendable constant text[] := '{result_summary,odometer_km,odometer_unavailable_reason,pending_items_reason,version,updated_at}';
BEGIN
  IF OLD.status = 'open' THEN
    RETURN NEW;
  END IF;
  IF OLD.status = 'closed'
     AND current_setting('app.amendment', true) = 'on'
     AND (to_jsonb(NEW) - amendable) = (to_jsonb(OLD) - amendable) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'visit_not_open: visit % is %', OLD.id, OLD.status USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
