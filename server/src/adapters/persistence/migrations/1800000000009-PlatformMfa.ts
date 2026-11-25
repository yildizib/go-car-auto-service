import { MigrationInterface, QueryRunner } from "typeorm";

export class PlatformMfa1800000000009 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    const schemaName = (await q.query("SELECT current_schema() AS name"))[0]
      .name as string;
    const schema = `"${schemaName.replace(/"/g, '""')}"`;
    await q.query(`
      CREATE FUNCTION record_platform_authentication_event(p_actor_id bigint,p_action text,p_request_id uuid) RETURNS void
      LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
      DECLARE actor_kind text; actor_name text; event_time timestamptz;
      BEGIN
        event_time:=NULLIF(current_setting('app.event_time',true),'')::timestamptz;
        IF p_actor_id IS NULL OR p_request_id IS NULL OR event_time IS NULL OR p_action IS NULL OR p_action NOT IN ('auth.success','auth.failure')
          OR p_actor_id IS DISTINCT FROM NULLIF(current_setting('app.actor_id',true),'')::bigint
          OR p_request_id IS DISTINCT FROM NULLIF(current_setting('app.request_id',true),'')::uuid
        THEN RAISE EXCEPTION 'invalid platform authentication audit context'; END IF;
        SELECT a.kind,COALESCE(p.login_name,a.system_key) INTO actor_kind,actor_name
          FROM ${schema}.actor a LEFT JOIN ${schema}.platform_admin p ON p.id=a.platform_admin_id WHERE a.id=p_actor_id;
        IF actor_name IS NULL OR actor_kind NOT IN ('platform_admin','system') OR (actor_kind='system' AND p_action<>'auth.failure')
          THEN RAISE EXCEPTION 'platform authentication audit scope mismatch'; END IF;
        INSERT INTO ${schema}.audit_event(tenant_id,action,subject_type,subject_id,actor_name_snapshot,request_id,created_at,created_by)
          VALUES (NULL,p_action,'actor',p_actor_id,actor_name,p_request_id,event_time,p_actor_id);
      END $$;
      REVOKE ALL ON FUNCTION record_platform_authentication_event(bigint,text,uuid) FROM PUBLIC;
      ALTER TABLE platform_admin
        ADD COLUMN mfa_secret_ciphertext bytea,
        ADD COLUMN mfa_secret_nonce bytea,
        ADD COLUMN mfa_secret_tag bytea,
        ADD COLUMN mfa_last_step bigint,
        ADD COLUMN mfa_failures integer NOT NULL DEFAULT 0 CHECK (mfa_failures >= 0),
        ADD COLUMN mfa_locked_until timestamptz,
        ADD COLUMN password_failures integer NOT NULL DEFAULT 0 CHECK (password_failures >= 0),
        ADD COLUMN password_locked_until timestamptz,
        ADD CONSTRAINT platform_mfa_encryption_parts CHECK (
          (mfa_secret_ciphertext IS NULL AND mfa_secret_nonce IS NULL AND mfa_secret_tag IS NULL) OR
          (mfa_secret_ciphertext IS NOT NULL AND mfa_secret_nonce IS NOT NULL AND mfa_secret_tag IS NOT NULL AND octet_length(mfa_secret_nonce)=12 AND octet_length(mfa_secret_tag)=16)),
        ADD CONSTRAINT platform_mfa_step_valid CHECK (mfa_last_step IS NULL OR mfa_last_step >= 0);
      CREATE VIEW platform_auth_actor AS SELECT id,kind,platform_admin_id,system_key FROM actor WHERE kind IN ('system','platform_admin');
      ALTER TABLE platform_session ADD COLUMN access_token_hash text,
        ADD COLUMN access_expires_at timestamptz,
        ADD CONSTRAINT platform_access_pair CHECK ((access_token_hash IS NULL) = (access_expires_at IS NULL));
      CREATE UNIQUE INDEX platform_session_access_token ON platform_session(access_token_hash) WHERE access_token_hash IS NOT NULL;
      CREATE UNIQUE INDEX platform_session_refresh_token ON platform_session(refresh_token_hash);
      CREATE TABLE platform_auth_rate_limit (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        source_secret_hash text NOT NULL UNIQUE,
        window_started_at timestamptz NOT NULL,
        attempts integer NOT NULL CHECK (attempts > 0 AND attempts <= 31),
        version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
        created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id),
        updated_at timestamptz, updated_by bigint REFERENCES actor(id),
        CHECK ((updated_at IS NULL) = (updated_by IS NULL))
      );
      CREATE INDEX platform_auth_rate_limit_expiry ON platform_auth_rate_limit(window_started_at);
      CREATE TRIGGER immutable_creation BEFORE UPDATE ON platform_auth_rate_limit FOR EACH ROW EXECUTE FUNCTION protect_creation_metadata();
      CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON platform_auth_rate_limit FOR EACH ROW EXECUTE FUNCTION audit_row_change();
      CREATE TABLE platform_mfa_challenge (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        platform_admin_id bigint NOT NULL REFERENCES platform_admin(id),
        challenge_token_hash text NOT NULL UNIQUE,
        expires_at timestamptz NOT NULL,
        failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 5),
        consumed_at timestamptz,
        version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
        created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id),
        updated_at timestamptz, updated_by bigint REFERENCES actor(id),
        CHECK ((updated_at IS NULL) = (updated_by IS NULL))
      );
      CREATE INDEX platform_mfa_challenge_admin ON platform_mfa_challenge(platform_admin_id,expires_at);
      CREATE TRIGGER immutable_creation BEFORE UPDATE ON platform_mfa_challenge FOR EACH ROW EXECUTE FUNCTION protect_creation_metadata();
      CREATE TRIGGER prevent_hard_delete BEFORE DELETE ON platform_mfa_challenge FOR EACH ROW EXECUTE FUNCTION protect_business_history();
      CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON platform_mfa_challenge FOR EACH ROW EXECUTE FUNCTION audit_row_change();
    `);
  }
  async down(): Promise<void> {
    throw new Error(
      "Platform MFA rollback is unsafe; use a reviewed forward fix",
    );
  }
}
