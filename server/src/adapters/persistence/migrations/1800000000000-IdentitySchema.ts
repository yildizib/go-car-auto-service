import { MigrationInterface, QueryRunner } from "typeorm";

// Identity tables precede the business schema. The system actor breaks the
// creation-metadata bootstrap cycle without accepting an actor from a client.
export class IdentitySchema1800000000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE actor (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        kind text NOT NULL CHECK (kind IN ('tenant_user','platform_admin','system')),
        app_user_id bigint UNIQUE, platform_admin_id bigint UNIQUE, system_key text UNIQUE,
        created_at timestamptz NOT NULL,
        CHECK ((kind = 'tenant_user' AND app_user_id IS NOT NULL AND platform_admin_id IS NULL AND system_key IS NULL)
          OR (kind = 'platform_admin' AND app_user_id IS NULL AND platform_admin_id IS NOT NULL AND system_key IS NULL)
          OR (kind = 'system' AND app_user_id IS NULL AND platform_admin_id IS NULL AND system_key IS NOT NULL))
      );
    `);
    await q.query(
      "INSERT INTO actor (kind, system_key, created_at) VALUES ('system', 'system', $1)",
      [new Date().toISOString()],
    );
    const lifecycle = `version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
      created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id),
      updated_at timestamptz, updated_by bigint REFERENCES actor(id),
      CHECK ((updated_at IS NULL) = (updated_by IS NULL))`;
    const deleted = `deleted_at timestamptz, deleted_by bigint REFERENCES actor(id),
      CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))`;
    const id = `id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY`;
    const tenant = `tenant_id bigint NOT NULL REFERENCES tenant(id)`;
    const state = `status text NOT NULL CHECK (status IN ('active','inactive'))`;
    await q.query(`
      CREATE TABLE tenant (${id}, name text NOT NULL, ${state}, default_locale text NOT NULL, ${lifecycle});
      CREATE TABLE app_user (${id}, login_name text NOT NULL UNIQUE, password_hash text NOT NULL,
        must_change_password boolean NOT NULL, temp_password_expires_at timestamptz, ${state}, ${lifecycle});
      CREATE TABLE platform_admin (${id}, login_name text NOT NULL UNIQUE, password_hash text NOT NULL, ${state}, ${lifecycle});
      ALTER TABLE actor ADD CONSTRAINT actor_user_fk FOREIGN KEY (app_user_id) REFERENCES app_user(id),
        ADD CONSTRAINT actor_platform_fk FOREIGN KEY (platform_admin_id) REFERENCES platform_admin(id);
      CREATE TABLE location (${id}, ${tenant}, name text NOT NULL, ${state}, ${lifecycle}, UNIQUE (tenant_id,id));
      CREATE TABLE auth_session (${id}, user_id bigint NOT NULL REFERENCES app_user(id),
        refresh_token_hash text NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz, ${lifecycle});
      CREATE TABLE tenant_membership (${id}, ${tenant}, user_id bigint NOT NULL REFERENCES app_user(id),
        display_name text NOT NULL, ${state}, ${lifecycle}, UNIQUE (tenant_id,id), UNIQUE (tenant_id,user_id));
      CREATE TABLE tenant_role (${id}, ${tenant}, name text NOT NULL, protected_admin boolean NOT NULL DEFAULT false,
        ${state}, ${lifecycle}, ${deleted}, UNIQUE (tenant_id,id));
      CREATE UNIQUE INDEX tenant_role_active_name ON tenant_role (tenant_id,name) WHERE deleted_at IS NULL;
      CREATE UNIQUE INDEX tenant_role_protected ON tenant_role (tenant_id) WHERE protected_admin;
      CREATE TABLE membership_location (${id}, ${tenant}, membership_id bigint NOT NULL, location_id bigint NOT NULL,
        ${lifecycle}, ${deleted}, UNIQUE (tenant_id,id), UNIQUE (tenant_id,membership_id,location_id),
        FOREIGN KEY (tenant_id,membership_id) REFERENCES tenant_membership(tenant_id,id),
        FOREIGN KEY (tenant_id,location_id) REFERENCES location(tenant_id,id));
      CREATE TABLE membership_role (${id}, ${tenant}, membership_id bigint NOT NULL, role_id bigint NOT NULL,
        ${lifecycle}, ${deleted}, UNIQUE (tenant_id,id), UNIQUE (tenant_id,membership_id,role_id),
        FOREIGN KEY (tenant_id,membership_id) REFERENCES tenant_membership(tenant_id,id),
        FOREIGN KEY (tenant_id,role_id) REFERENCES tenant_role(tenant_id,id));
      CREATE TABLE permission_definition (${id}, permission_key text NOT NULL UNIQUE, description text NOT NULL,
        created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id));
      CREATE TABLE role_permission (${id}, ${tenant}, role_id bigint NOT NULL,
        permission_key text NOT NULL REFERENCES permission_definition(permission_key), ${lifecycle}, ${deleted},
        UNIQUE (tenant_id,id), UNIQUE (tenant_id,role_id,permission_key),
        FOREIGN KEY (tenant_id,role_id) REFERENCES tenant_role(tenant_id,id));
      CREATE TABLE platform_session (${id}, platform_admin_id bigint NOT NULL REFERENCES platform_admin(id),
        refresh_token_hash text NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz, ${lifecycle});
      CREATE TABLE support_session (${id}, ${tenant}, platform_admin_id bigint NOT NULL REFERENCES platform_admin(id),
        reason text NOT NULL, expires_at timestamptz NOT NULL, ended_at timestamptz, ${lifecycle}, UNIQUE (tenant_id,id));
      CREATE FUNCTION protect_actor() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'actors are immutable'; END $$;
      CREATE TRIGGER immutable_actor BEFORE UPDATE OR DELETE ON actor
        FOR EACH ROW EXECUTE FUNCTION protect_actor();
      CREATE FUNCTION protect_permission_definition() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'permission definitions are immutable'; END $$;
      CREATE TRIGGER immutable_permission BEFORE UPDATE OR DELETE ON permission_definition
        FOR EACH ROW EXECUTE FUNCTION protect_permission_definition();
      CREATE FUNCTION protect_creation_metadata() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
          RAISE EXCEPTION 'creation metadata is immutable';
        END IF;
        RETURN NEW;
      END $$;
    `);
    for (const table of [
      "tenant",
      "location",
      "app_user",
      "auth_session",
      "tenant_membership",
      "membership_location",
      "tenant_role",
      "membership_role",
      "role_permission",
      "platform_admin",
      "platform_session",
      "support_session",
    ]) {
      await q.query(
        `CREATE TRIGGER immutable_creation BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION protect_creation_metadata()`,
      );
    }
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE support_session, platform_session, role_permission, permission_definition,
        membership_role, membership_location, tenant_role, tenant_membership, auth_session, location;
      ALTER TABLE actor DROP CONSTRAINT actor_user_fk, DROP CONSTRAINT actor_platform_fk;
      DROP TABLE app_user, platform_admin, tenant, actor;
      DROP FUNCTION protect_creation_metadata();
      DROP FUNCTION protect_permission_definition();
      DROP FUNCTION protect_actor();
    `);
  }
}
