-- Operation RLS, audit triggers and the open-visit lock. Runs as ge_owner.
--> statement-breakpoint
ALTER TABLE service_operation ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE service_operation FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON service_operation TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON service_operation TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE operation_checklist_item ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE operation_checklist_item FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON operation_checklist_item TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON operation_checklist_item TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE operation_part ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE operation_part FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON operation_part TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON operation_part TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE TRIGGER service_operation_audit AFTER INSERT OR UPDATE OR DELETE ON service_operation FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER operation_checklist_item_audit AFTER INSERT OR UPDATE OR DELETE ON operation_checklist_item FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER operation_part_audit AFTER INSERT OR UPDATE OR DELETE ON operation_part FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
-- Operations, items and parts are locked once their visit is not open (closed or canceled).
CREATE FUNCTION reject_when_visit_not_open() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  op uuid;
  vid uuid;
  st visit_status;
BEGIN
  IF TG_TABLE_NAME = 'service_operation' THEN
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
CREATE TRIGGER service_operation_visit_lock BEFORE INSERT OR UPDATE OR DELETE ON service_operation FOR EACH ROW EXECUTE FUNCTION reject_when_visit_not_open();
--> statement-breakpoint
CREATE TRIGGER operation_checklist_item_visit_lock BEFORE INSERT OR UPDATE OR DELETE ON operation_checklist_item FOR EACH ROW EXECUTE FUNCTION reject_when_visit_not_open();
--> statement-breakpoint
CREATE TRIGGER operation_part_visit_lock BEFORE INSERT OR UPDATE OR DELETE ON operation_part FOR EACH ROW EXECUTE FUNCTION reject_when_visit_not_open();
