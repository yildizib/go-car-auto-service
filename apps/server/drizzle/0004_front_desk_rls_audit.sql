ALTER TABLE customer ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE customer FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON customer TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON customer TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE customer_contact ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE customer_contact FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON customer_contact TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON customer_contact TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE vehicle ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE vehicle FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON vehicle TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON vehicle TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE vehicle_customer ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE vehicle_customer FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON vehicle_customer TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON vehicle_customer TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE appointment ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE appointment FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON appointment TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON appointment TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE service_visit ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE service_visit FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON service_visit TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON service_visit TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE visit_handover ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE visit_handover FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON visit_handover TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON visit_handover TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE record_history ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE record_history FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON record_history TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON record_history TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
REVOKE UPDATE, DELETE ON visit_handover, record_history FROM ge_app, ge_platform;
--> statement-breakpoint
-- Generic technical audit: one audit_event per row change, inside the caller's transaction.
-- Runs as the invoking role; the national id never reaches the audit trail.
CREATE FUNCTION audit_row_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rec jsonb;
  old_rec jsonb;
  new_rec jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN old_rec := to_jsonb(OLD) - 'national_id'; END IF;
  IF TG_OP <> 'DELETE' THEN new_rec := to_jsonb(NEW) - 'national_id'; END IF;
  rec := COALESCE(new_rec, old_rec);
  INSERT INTO audit_event (tenant_id, location_id, actor_user_id, action, subject_type, subject_id, before_data, after_data, request_id)
  VALUES (
    (rec->>'tenant_id')::uuid,
    nullif(rec->>'location_id', '')::uuid,
    nullif(current_setting('app.user_id', true), '')::uuid,
    TG_TABLE_NAME || '.' || lower(TG_OP),
    TG_TABLE_NAME,
    (rec->>'id')::uuid,
    old_rec,
    new_rec,
    nullif(current_setting('app.request_id', true), '')::uuid
  );
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER customer_audit AFTER INSERT OR UPDATE OR DELETE ON customer FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER customer_contact_audit AFTER INSERT OR UPDATE OR DELETE ON customer_contact FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER vehicle_audit AFTER INSERT OR UPDATE OR DELETE ON vehicle FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER vehicle_customer_audit AFTER INSERT OR UPDATE OR DELETE ON vehicle_customer FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER appointment_audit AFTER INSERT OR UPDATE OR DELETE ON appointment FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER service_visit_audit AFTER INSERT OR UPDATE OR DELETE ON service_visit FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER visit_handover_audit AFTER INSERT OR UPDATE OR DELETE ON visit_handover FOR EACH ROW EXECUTE FUNCTION audit_row_change();
