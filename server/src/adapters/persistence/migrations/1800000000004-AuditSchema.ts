import { MigrationInterface, QueryRunner } from "typeorm";

export class AuditSchema1800000000004 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE audit_event (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        tenant_id bigint REFERENCES tenant(id),
        location_id bigint, visit_id bigint, support_session_id bigint,
        action text NOT NULL, subject_type text NOT NULL, subject_id bigint NOT NULL,
        before_data jsonb, after_data jsonb, reason text,
        actor_name_snapshot text NOT NULL, request_id uuid NOT NULL,
        created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id),
        CHECK (tenant_id IS NOT NULL OR (location_id IS NULL AND visit_id IS NULL AND support_session_id IS NULL)),
        FOREIGN KEY (tenant_id,location_id) REFERENCES location(tenant_id,id),
        FOREIGN KEY (tenant_id,visit_id) REFERENCES service_visit(tenant_id,id),
        FOREIGN KEY (tenant_id,support_session_id) REFERENCES support_session(tenant_id,id)
      );
      CREATE INDEX audit_visit_timeline ON audit_event (tenant_id,visit_id,created_at);
      CREATE INDEX audit_subject_history ON audit_event (tenant_id,subject_type,subject_id,created_at);
      CREATE INDEX audit_tenant_inspection ON audit_event (tenant_id,created_at,action);
      REVOKE UPDATE, DELETE ON audit_event FROM PUBLIC;
      CREATE FUNCTION protect_audit_event() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'audit events are append-only'; END $$;
      CREATE TRIGGER immutable_audit_event BEFORE UPDATE OR DELETE ON audit_event
        FOR EACH ROW EXECUTE FUNCTION protect_audit_event();
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(
      `DROP TABLE audit_event; DROP FUNCTION protect_audit_event();`,
    );
  }
}
