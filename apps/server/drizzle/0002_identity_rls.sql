-- Identity RLS, grants and the permission catalog. Runs as ge_owner.
CREATE FUNCTION app_tenant_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;--> statement-breakpoint
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;--> statement-breakpoint
INSERT INTO permission_definition (permission_key, description) VALUES
  ('appointment.read', 'Appointment: read'),
  ('appointment.create', 'Appointment: create'),
  ('appointment.update', 'Appointment: update'),
  ('appointment.cancel', 'Appointment: cancel'),
  ('customer.read', 'Customer: read'),
  ('customer.create', 'Customer: create'),
  ('customer.update', 'Customer: update'),
  ('vehicle.read', 'Vehicle: read'),
  ('vehicle.create', 'Vehicle: create'),
  ('vehicle.update_open', 'Vehicle: update open'),
  ('vehicle.amend_delivered', 'Vehicle: amend delivered'),
  ('visit.read', 'Visit: read'),
  ('visit.create', 'Visit: create'),
  ('visit.update_open', 'Visit: update open'),
  ('visit.close', 'Visit: close'),
  ('visit.cancel', 'Visit: cancel'),
  ('visit.amend_closed', 'Visit: amend closed'),
  ('checklist.apply', 'Checklist: apply'),
  ('checklist.update', 'Checklist: update'),
  ('operation.create', 'Operation: create'),
  ('operation.update_open', 'Operation: update open'),
  ('operation.void_open', 'Operation: void open'),
  ('media.add', 'Media: add'),
  ('media.void_open', 'Media: void open'),
  ('history.read', 'History: read'),
  ('template.manage', 'Template: manage'),
  ('user.manage', 'User: manage'),
  ('role.manage', 'Role: manage'),
  ('location.manage', 'Location: manage'),
  ('tenant.settings', 'Tenant: settings'),
  ('audit.read', 'Audit: read');--> statement-breakpoint
ALTER TABLE location ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE location FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON location TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
ALTER TABLE tenant_membership ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE tenant_membership FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON tenant_membership TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
ALTER TABLE tenant_role ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE tenant_role FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON tenant_role TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
ALTER TABLE membership_location ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE membership_location FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON membership_location TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
ALTER TABLE membership_role ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE membership_role FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON membership_role TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
ALTER TABLE role_permission ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE role_permission FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON role_permission TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
ALTER TABLE support_session ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE support_session FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON support_session TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
ALTER TABLE tenant ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE tenant FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON tenant TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
ALTER TABLE audit_event ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE audit_event FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY platform_all ON audit_event TO ge_platform USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY tenant_isolation ON location TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());--> statement-breakpoint
CREATE POLICY tenant_isolation ON tenant_membership TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());--> statement-breakpoint
CREATE POLICY tenant_isolation ON tenant_role TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());--> statement-breakpoint
CREATE POLICY tenant_isolation ON membership_location TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());--> statement-breakpoint
CREATE POLICY tenant_isolation ON membership_role TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());--> statement-breakpoint
CREATE POLICY tenant_isolation ON role_permission TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());--> statement-breakpoint
CREATE POLICY tenant_isolation ON support_session TO ge_app USING (tenant_id = app_tenant_id()) WITH CHECK (tenant_id = app_tenant_id());--> statement-breakpoint
-- A signed-in user reads their own memberships (and the tenants/locations they reach)
-- before choosing a tenant.
CREATE POLICY own_memberships ON tenant_membership FOR SELECT TO ge_app USING (user_id = app_user_id());--> statement-breakpoint
CREATE POLICY own_tenants ON tenant FOR SELECT TO ge_app USING (
  id = app_tenant_id()
  OR EXISTS (SELECT 1 FROM tenant_membership m WHERE m.tenant_id = tenant.id AND m.user_id = app_user_id())
);--> statement-breakpoint
CREATE POLICY own_locations ON location FOR SELECT TO ge_app USING (
  EXISTS (SELECT 1 FROM tenant_membership m WHERE m.tenant_id = location.tenant_id AND m.user_id = app_user_id())
);--> statement-breakpoint
CREATE POLICY own_membership_locations ON membership_location FOR SELECT TO ge_app USING (
  EXISTS (SELECT 1 FROM tenant_membership m WHERE m.id = membership_location.membership_id AND m.user_id = app_user_id())
);--> statement-breakpoint
-- audit_event: tenant rows are tenant-visible; tenantless rows can be written, only ge_platform reads them.
CREATE POLICY audit_select ON audit_event FOR SELECT TO ge_app USING (tenant_id = app_tenant_id());--> statement-breakpoint
CREATE POLICY audit_insert ON audit_event FOR INSERT TO ge_app WITH CHECK (tenant_id IS NULL OR tenant_id = app_tenant_id());--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ge_platform;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE ge_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ge_platform;--> statement-breakpoint
REVOKE UPDATE, DELETE ON audit_event FROM ge_app, ge_platform;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON permission_definition FROM ge_app, ge_platform;
