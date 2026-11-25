import { MigrationInterface, QueryRunner } from "typeorm";

export class CustomerVehicleSchema1800000000001 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const id = `id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY`;
    const tenant = `tenant_id bigint NOT NULL REFERENCES tenant(id)`;
    const lifecycle = `version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
      created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id),
      updated_at timestamptz, updated_by bigint REFERENCES actor(id),
      CHECK ((updated_at IS NULL) = (updated_by IS NULL))`;
    const deleted = `deleted_at timestamptz, deleted_by bigint REFERENCES actor(id),
      CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))`;
    await q.query(`
      CREATE TABLE customer (${id}, ${tenant}, kind text NOT NULL CHECK (kind IN ('person','organization')),
        first_name text, last_name text, organization_name text, phone text, email text, national_id text, tax_id text,
        status text NOT NULL CHECK (status IN ('active','inactive')), ${lifecycle}, ${deleted}, UNIQUE (tenant_id,id),
        CHECK ((kind = 'person' AND NULLIF(btrim(first_name),'') IS NOT NULL AND NULLIF(btrim(last_name),'') IS NOT NULL AND NULLIF(btrim(phone),'') IS NOT NULL)
          OR (kind = 'organization' AND NULLIF(btrim(organization_name),'') IS NOT NULL)));
      CREATE TABLE customer_contact (${id}, ${tenant}, customer_id bigint NOT NULL,
        full_name text NOT NULL CHECK (length(btrim(full_name)) > 0), phone text NOT NULL CHECK (length(btrim(phone)) > 0),
        email text, is_primary boolean NOT NULL DEFAULT false, ${lifecycle}, ${deleted}, UNIQUE (tenant_id,id),
        FOREIGN KEY (tenant_id,customer_id) REFERENCES customer(tenant_id,id));
      CREATE UNIQUE INDEX customer_primary_contact ON customer_contact (tenant_id,customer_id) WHERE is_primary AND deleted_at IS NULL;
      CREATE TABLE vehicle (${id}, ${tenant}, plate text NOT NULL CHECK (length(btrim(plate)) > 0),
        plate_country text, normalized_plate text NOT NULL CHECK (length(btrim(normalized_plate)) > 0), vin text CHECK (vin IS NULL OR length(btrim(vin)) > 0), make text, model text,
        status text NOT NULL CHECK (status IN ('active','inactive')), ${lifecycle}, ${deleted}, UNIQUE (tenant_id,id));
      CREATE UNIQUE INDEX vehicle_active_vin ON vehicle (tenant_id, upper(regexp_replace(vin, '[[:space:]]', '', 'g'))) WHERE vin IS NOT NULL AND deleted_at IS NULL;
      CREATE TABLE vehicle_customer (${id}, ${tenant}, vehicle_id bigint NOT NULL, customer_id bigint NOT NULL,
        valid_from timestamptz NOT NULL, valid_to timestamptz, ${lifecycle}, UNIQUE (tenant_id,id),
        CHECK (valid_to IS NULL OR valid_to > valid_from),
        FOREIGN KEY (tenant_id,vehicle_id) REFERENCES vehicle(tenant_id,id),
        FOREIGN KEY (tenant_id,customer_id) REFERENCES customer(tenant_id,id));
      CREATE UNIQUE INDEX vehicle_current_customer ON vehicle_customer (tenant_id,vehicle_id) WHERE valid_to IS NULL;
      CREATE INDEX customer_name_search ON customer (tenant_id,first_name,last_name,organization_name) WHERE deleted_at IS NULL;
      CREATE INDEX customer_phone_search ON customer (tenant_id,phone) WHERE deleted_at IS NULL;
      CREATE INDEX vehicle_plate_search ON vehicle (tenant_id,normalized_plate) WHERE deleted_at IS NULL;
      CREATE FUNCTION protect_business_history() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'business records cannot be hard deleted'; END $$;
      CREATE FUNCTION protect_vehicle_customer_history() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF (NEW.id,NEW.tenant_id,NEW.vehicle_id,NEW.customer_id,NEW.valid_from) IS DISTINCT FROM (OLD.id,OLD.tenant_id,OLD.vehicle_id,OLD.customer_id,OLD.valid_from)
          OR (OLD.valid_to IS NOT NULL AND NEW.valid_to IS DISTINCT FROM OLD.valid_to)
        THEN RAISE EXCEPTION 'vehicle customer history is immutable'; END IF;
        IF OLD.valid_to IS NULL AND NEW.valid_to IS NOT NULL AND
          (NEW.updated_at IS NULL OR NEW.updated_by IS NULL OR (NEW.updated_at,NEW.updated_by) IS NOT DISTINCT FROM (OLD.updated_at,OLD.updated_by))
        THEN RAISE EXCEPTION 'closing an association requires update metadata'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER protect_vehicle_customer_history BEFORE UPDATE ON vehicle_customer FOR EACH ROW EXECUTE FUNCTION protect_vehicle_customer_history();
      CREATE FUNCTION lock_vehicle_association() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        PERFORM 1 FROM vehicle WHERE tenant_id=NEW.tenant_id AND id=NEW.vehicle_id FOR UPDATE;
        RETURN NEW;
      END $$;
      CREATE TRIGGER lock_vehicle_association BEFORE INSERT OR UPDATE ON vehicle_customer FOR EACH ROW EXECUTE FUNCTION lock_vehicle_association();
      CREATE FUNCTION check_vehicle_current_customer() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE t bigint; v bigint;
      BEGIN
        IF TG_TABLE_NAME = 'vehicle' THEN t := NEW.tenant_id; v := NEW.id;
        ELSE t := NEW.tenant_id; v := NEW.vehicle_id; END IF;
        IF EXISTS (SELECT 1 FROM vehicle WHERE tenant_id=t AND id=v AND status='active' AND deleted_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM vehicle_customer WHERE tenant_id=t AND vehicle_id=v AND valid_to IS NULL)
        THEN RAISE EXCEPTION 'active vehicle requires a current customer'; END IF;
        RETURN NULL;
      END $$;
      CREATE CONSTRAINT TRIGGER vehicle_customer_required AFTER INSERT OR UPDATE ON vehicle DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_vehicle_current_customer();
      CREATE CONSTRAINT TRIGGER association_customer_required AFTER INSERT OR UPDATE ON vehicle_customer DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_vehicle_current_customer();
      CREATE FUNCTION check_customer_primary_contact() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE t bigint; c bigint;
      BEGIN
        IF TG_TABLE_NAME = 'customer' THEN t := NEW.tenant_id; c := NEW.id;
        ELSIF TG_OP = 'DELETE' THEN t := OLD.tenant_id; c := OLD.customer_id;
        ELSE t := NEW.tenant_id; c := NEW.customer_id; END IF;
        IF EXISTS (SELECT 1 FROM customer WHERE tenant_id=t AND id=c AND kind='organization' AND deleted_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM customer_contact WHERE tenant_id=t AND customer_id=c AND is_primary AND deleted_at IS NULL)
        THEN RAISE EXCEPTION 'organization requires a primary contact'; END IF;
        IF TG_TABLE_NAME = 'customer_contact' THEN
          IF TG_OP = 'UPDATE' THEN
            IF (OLD.tenant_id,OLD.customer_id) IS DISTINCT FROM (NEW.tenant_id,NEW.customer_id) THEN
              IF EXISTS (SELECT 1 FROM customer WHERE tenant_id=OLD.tenant_id AND id=OLD.customer_id AND kind='organization' AND deleted_at IS NULL)
                AND NOT EXISTS (SELECT 1 FROM customer_contact WHERE tenant_id=OLD.tenant_id AND customer_id=OLD.customer_id AND is_primary AND deleted_at IS NULL)
              THEN RAISE EXCEPTION 'organization requires a primary contact'; END IF;
            END IF;
          END IF;
        END IF;
        RETURN NULL;
      END $$;
      CREATE CONSTRAINT TRIGGER customer_primary_required AFTER INSERT OR UPDATE ON customer DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_customer_primary_contact();
      CREATE CONSTRAINT TRIGGER contact_primary_required AFTER INSERT OR UPDATE OR DELETE ON customer_contact DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_customer_primary_contact();
    `);
    for (const table of [
      "customer",
      "customer_contact",
      "vehicle",
      "vehicle_customer",
    ]) {
      await q.query(
        `CREATE TRIGGER prevent_hard_delete BEFORE DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION protect_business_history()`,
      );
      await q.query(
        `CREATE TRIGGER immutable_creation BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION protect_creation_metadata()`,
      );
    }
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE vehicle_customer, customer_contact, vehicle, customer;
      DROP FUNCTION check_customer_primary_contact();
      DROP FUNCTION check_vehicle_current_customer();
      DROP FUNCTION lock_vehicle_association();
      DROP FUNCTION protect_vehicle_customer_history();
      DROP FUNCTION protect_business_history();
    `);
  }
}
