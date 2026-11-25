import { MigrationInterface, QueryRunner } from "typeorm";

export class VisitSchema1800000000002 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const id = `id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY`;
    const tenant = `tenant_id bigint NOT NULL REFERENCES tenant(id)`;
    const lifecycle = `version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
      created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id),
      updated_at timestamptz, updated_by bigint REFERENCES actor(id),
      CHECK ((updated_at IS NULL) = (updated_by IS NULL))`;
    await q.query(`
      CREATE TABLE appointment (${id}, ${tenant}, location_id bigint NOT NULL, customer_id bigint, vehicle_id bigint,
        contact_name text NOT NULL CHECK (length(btrim(contact_name)) > 0),
        contact_phone text NOT NULL CHECK (length(btrim(contact_phone)) > 0), plate_hint text,
        scheduled_at timestamptz NOT NULL, reason text NOT NULL CHECK (length(btrim(reason)) > 0),
        status text NOT NULL CHECK (status IN ('scheduled','canceled','converted')), ${lifecycle},
        deleted_at timestamptz, deleted_by bigint REFERENCES actor(id),
        CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
        CHECK (deleted_at IS NULL OR status = 'scheduled'), UNIQUE (tenant_id,id),
        FOREIGN KEY (tenant_id,location_id) REFERENCES location(tenant_id,id),
        FOREIGN KEY (tenant_id,customer_id) REFERENCES customer(tenant_id,id),
        FOREIGN KEY (tenant_id,vehicle_id) REFERENCES vehicle(tenant_id,id));
      CREATE TABLE service_visit (${id}, ${tenant}, location_id bigint NOT NULL, customer_id bigint NOT NULL,
        vehicle_id bigint NOT NULL, appointment_id bigint, previous_visit_id bigint,
        customer_name_snapshot text NOT NULL CHECK (length(btrim(customer_name_snapshot)) > 0), plate_snapshot text NOT NULL CHECK (length(btrim(plate_snapshot)) > 0),
        odometer_km integer, odometer_unavailable_reason text, complaint text NOT NULL CHECK (length(btrim(complaint)) > 0),
        result_summary text, pending_items_reason text, cancellation_reason text, transfer_reason text,
        status text NOT NULL CHECK (status IN ('open','closed','canceled')), closed_at timestamptz,
        ${lifecycle}, UNIQUE (tenant_id,id),
        CHECK ((odometer_km IS NOT NULL AND odometer_km >= 0 AND odometer_unavailable_reason IS NULL) OR (odometer_km IS NULL AND NULLIF(btrim(odometer_unavailable_reason),'') IS NOT NULL)),
        CHECK ((status = 'closed' AND closed_at IS NOT NULL AND NULLIF(btrim(result_summary),'') IS NOT NULL) OR (status <> 'closed' AND closed_at IS NULL)),
        CHECK (status <> 'canceled' OR NULLIF(btrim(cancellation_reason),'') IS NOT NULL),
        CHECK ((previous_visit_id IS NULL AND transfer_reason IS NULL) OR (previous_visit_id IS NOT NULL AND NULLIF(btrim(transfer_reason),'') IS NOT NULL)),
        CHECK (previous_visit_id IS NULL OR previous_visit_id <> id),
        FOREIGN KEY (tenant_id,location_id) REFERENCES location(tenant_id,id),
        FOREIGN KEY (tenant_id,customer_id) REFERENCES customer(tenant_id,id),
        FOREIGN KEY (tenant_id,vehicle_id) REFERENCES vehicle(tenant_id,id),
        FOREIGN KEY (tenant_id,appointment_id) REFERENCES appointment(tenant_id,id),
        FOREIGN KEY (tenant_id,previous_visit_id) REFERENCES service_visit(tenant_id,id));
      CREATE UNIQUE INDEX service_visit_appointment_unique ON service_visit (tenant_id,appointment_id) WHERE appointment_id IS NOT NULL;
      CREATE TABLE visit_handover (${id}, ${tenant}, visit_id bigint NOT NULL,
        kind text NOT NULL CHECK (kind IN ('dropoff','pickup')),
        person_name text NOT NULL CHECK (length(btrim(person_name)) > 0), person_phone text,
        national_id text, email text, staff_user_id bigint NOT NULL REFERENCES app_user(id),
        created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id),
        UNIQUE (tenant_id,id), UNIQUE (tenant_id,visit_id,kind),
        CHECK (kind <> 'dropoff' OR NULLIF(btrim(person_phone),'') IS NOT NULL),
        FOREIGN KEY (tenant_id,visit_id) REFERENCES service_visit(tenant_id,id));
      CREATE INDEX appointment_filter ON appointment (tenant_id,location_id,scheduled_at);
      CREATE INDEX appointment_trash ON appointment (tenant_id,deleted_at) WHERE deleted_at IS NOT NULL;
      CREATE INDEX service_visit_filter ON service_visit (tenant_id,location_id,status,created_at);
      -- Serialize concurrent child writes with their parent state changes.
      CREATE FUNCTION lock_visit_parents() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.appointment_id IS NOT NULL THEN
          PERFORM 1 FROM appointment WHERE tenant_id=NEW.tenant_id AND id=NEW.appointment_id FOR UPDATE;
        END IF;
        IF NEW.previous_visit_id IS NOT NULL THEN
          PERFORM 1 FROM service_visit WHERE tenant_id=NEW.tenant_id AND id=NEW.previous_visit_id FOR UPDATE;
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER lock_visit_parents BEFORE INSERT OR UPDATE ON service_visit FOR EACH ROW EXECUTE FUNCTION lock_visit_parents();
      CREATE FUNCTION lock_handover_visit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM 1 FROM service_visit WHERE tenant_id=NEW.tenant_id AND id=NEW.visit_id FOR UPDATE;
        RETURN NEW;
      END $$;
      CREATE TRIGGER lock_handover_visit BEFORE INSERT ON visit_handover FOR EACH ROW EXECUTE FUNCTION lock_handover_visit();
      CREATE FUNCTION check_appointment_conversion() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE t bigint; a bigint;
      BEGIN
        t := NEW.tenant_id;
        IF TG_TABLE_NAME = 'appointment' THEN a := NEW.id; ELSE a := NEW.appointment_id; END IF;
        IF a IS NOT NULL AND EXISTS (
          SELECT 1 FROM appointment ap WHERE ap.tenant_id=t AND ap.id=a AND
            ((ap.status='converted') IS DISTINCT FROM EXISTS (SELECT 1 FROM service_visit v WHERE v.tenant_id=t AND v.appointment_id=a))
        ) THEN RAISE EXCEPTION 'converted appointment requires exactly one visit'; END IF;
        RETURN NULL;
      END $$;
      CREATE CONSTRAINT TRIGGER appointment_conversion_required AFTER INSERT OR UPDATE ON appointment DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_appointment_conversion();
      CREATE CONSTRAINT TRIGGER visit_conversion_required AFTER INSERT OR UPDATE ON service_visit DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_appointment_conversion();
      CREATE FUNCTION check_visit_relationships() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE t bigint; v bigint;
      BEGIN
        t := NEW.tenant_id;
        IF TG_TABLE_NAME = 'service_visit' THEN v := NEW.id; ELSE v := NEW.visit_id; END IF;
        IF EXISTS (SELECT 1 FROM service_visit x WHERE x.tenant_id=t AND x.id=v AND
          (NOT EXISTS (SELECT 1 FROM visit_handover h WHERE h.tenant_id=t AND h.visit_id=v AND h.kind='dropoff')
          OR ((x.status='closed') IS DISTINCT FROM EXISTS (SELECT 1 FROM visit_handover h WHERE h.tenant_id=t AND h.visit_id=v AND h.kind='pickup'))))
        THEN RAISE EXCEPTION 'visit handovers do not match status'; END IF;
        IF EXISTS (SELECT 1 FROM service_visit child LEFT JOIN service_visit parent ON parent.tenant_id=child.tenant_id AND parent.id=child.previous_visit_id
          WHERE child.tenant_id=t AND (child.id=v OR child.previous_visit_id=v) AND child.previous_visit_id IS NOT NULL
          AND (parent.status <> 'closed' OR parent.location_id=child.location_id OR parent.customer_id<>child.customer_id OR parent.vehicle_id<>child.vehicle_id))
        THEN RAISE EXCEPTION 'invalid transfer source'; END IF;
        RETURN NULL;
      END $$;
      CREATE CONSTRAINT TRIGGER visit_relationships_required AFTER INSERT OR UPDATE ON service_visit DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_visit_relationships();
      CREATE CONSTRAINT TRIGGER handover_relationships_required AFTER INSERT ON visit_handover DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_visit_relationships();
      CREATE FUNCTION protect_visit_fixed_fields() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF (NEW.tenant_id,NEW.location_id,NEW.appointment_id) IS DISTINCT FROM (OLD.tenant_id,OLD.location_id,OLD.appointment_id)
          OR (OLD.closed_at IS NOT NULL AND NEW.closed_at IS DISTINCT FROM OLD.closed_at)
        THEN RAISE EXCEPTION 'visit location and completion time are immutable'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER immutable_visit_fields BEFORE UPDATE ON service_visit FOR EACH ROW EXECUTE FUNCTION protect_visit_fixed_fields();
      CREATE FUNCTION protect_handover() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'handover records are immutable'; END $$;
      CREATE TRIGGER immutable_handover BEFORE UPDATE OR DELETE ON visit_handover FOR EACH ROW EXECUTE FUNCTION protect_handover();
      CREATE TRIGGER immutable_creation BEFORE UPDATE ON appointment FOR EACH ROW EXECUTE FUNCTION protect_creation_metadata();
      CREATE TRIGGER immutable_creation BEFORE UPDATE ON service_visit FOR EACH ROW EXECUTE FUNCTION protect_creation_metadata();
      CREATE TRIGGER prevent_hard_delete BEFORE DELETE ON appointment FOR EACH ROW EXECUTE FUNCTION protect_business_history();
      CREATE TRIGGER prevent_hard_delete BEFORE DELETE ON service_visit FOR EACH ROW EXECUTE FUNCTION protect_business_history();
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE visit_handover, service_visit, appointment;
      DROP FUNCTION check_visit_relationships();
      DROP FUNCTION check_appointment_conversion();
      DROP FUNCTION lock_handover_visit();
      DROP FUNCTION lock_visit_parents();
      DROP FUNCTION protect_visit_fixed_fields();
      DROP FUNCTION protect_handover();
    `);
  }
}
