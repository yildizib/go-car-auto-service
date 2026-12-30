-- Template RLS, audit triggers and the published-revision freeze. Runs as ge_owner.
ALTER TABLE checklist_template ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE checklist_template FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON checklist_template TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON checklist_template TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE template_revision ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE template_revision FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON template_revision TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON template_revision TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
ALTER TABLE template_item ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE template_item FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY platform_all ON template_item TO ge_platform USING (true) WITH CHECK (true);
--> statement-breakpoint
CREATE POLICY tenant_isolation ON template_item TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());
--> statement-breakpoint
CREATE TRIGGER checklist_template_audit AFTER INSERT OR UPDATE OR DELETE ON checklist_template FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER template_revision_audit AFTER INSERT OR UPDATE OR DELETE ON template_revision FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
CREATE TRIGGER template_item_audit AFTER INSERT OR UPDATE OR DELETE ON template_item FOR EACH ROW EXECUTE FUNCTION audit_row_change();
--> statement-breakpoint
-- A published revision is frozen: no update or delete (publishing itself updates a draft).
CREATE FUNCTION template_revision_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.published_at IS NOT NULL THEN
    RAISE EXCEPTION 'template revision % is published and cannot change', OLD.id USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER template_revision_freeze BEFORE UPDATE OR DELETE ON template_revision FOR EACH ROW EXECUTE FUNCTION template_revision_freeze();
--> statement-breakpoint
-- Items follow their revision: no insert, update or delete once it is published.
CREATE FUNCTION template_item_freeze() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rev uuid;
BEGIN
  FOR rev IN SELECT DISTINCT r FROM unnest(ARRAY[
    CASE WHEN TG_OP <> 'INSERT' THEN OLD.revision_id END,
    CASE WHEN TG_OP <> 'DELETE' THEN NEW.revision_id END
  ]) AS r WHERE r IS NOT NULL LOOP
    IF EXISTS (SELECT 1 FROM template_revision WHERE id = rev AND published_at IS NOT NULL) THEN
      RAISE EXCEPTION 'template revision % is published and its items cannot change', rev USING ERRCODE = 'integrity_constraint_violation';
    END IF;
  END LOOP;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER template_item_freeze BEFORE INSERT OR UPDATE OR DELETE ON template_item FOR EACH ROW EXECUTE FUNCTION template_item_freeze();
