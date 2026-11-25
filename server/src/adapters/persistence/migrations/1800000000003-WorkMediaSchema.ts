import { MigrationInterface, QueryRunner } from "typeorm";

export class WorkMediaSchema1800000000003 implements MigrationInterface {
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
      CREATE TABLE checklist_template (${id}, ${tenant}, code text NOT NULL CHECK (length(btrim(code)) > 0),
        status text NOT NULL CHECK (length(btrim(status)) > 0), ${lifecycle}, ${deleted}, UNIQUE(tenant_id,id));
      CREATE UNIQUE INDEX checklist_template_active_code ON checklist_template(tenant_id,code) WHERE deleted_at IS NULL;
      CREATE TABLE template_revision (${id}, ${tenant}, template_id bigint NOT NULL, revision_no integer NOT NULL CHECK (revision_no > 0),
        title_tr text NOT NULL CHECK (length(btrim(title_tr)) > 0), title_en text NOT NULL CHECK (length(btrim(title_en)) > 0),
        title_es text NOT NULL CHECK (length(btrim(title_es)) > 0), suggest_at_km integer CHECK (suggest_at_km >= 0),
        status text NOT NULL CHECK (status IN ('draft','published')), ${lifecycle}, ${deleted}, UNIQUE(tenant_id,id),
        CHECK (status <> 'published' OR deleted_at IS NULL),
        FOREIGN KEY(tenant_id,template_id) REFERENCES checklist_template(tenant_id,id));
      CREATE UNIQUE INDEX template_revision_active_number ON template_revision(tenant_id,template_id,revision_no) WHERE deleted_at IS NULL;
      CREATE TABLE template_item (${id}, ${tenant}, revision_id bigint NOT NULL, sort_order integer NOT NULL CHECK (sort_order >= 0),
        label_tr text NOT NULL CHECK (length(btrim(label_tr)) > 0), label_en text NOT NULL CHECK (length(btrim(label_en)) > 0),
        label_es text NOT NULL CHECK (length(btrim(label_es)) > 0), ${lifecycle}, ${deleted}, UNIQUE(tenant_id,id),
        FOREIGN KEY(tenant_id,revision_id) REFERENCES template_revision(tenant_id,id));
      CREATE UNIQUE INDEX template_item_active_order ON template_item(tenant_id,revision_id,sort_order) WHERE deleted_at IS NULL;
      CREATE TABLE service_operation (${id}, ${tenant}, visit_id bigint NOT NULL, template_revision_id bigint,
        kind text NOT NULL CHECK (kind IN ('maintenance','free')), title text, note text, ${lifecycle}, ${deleted},
        UNIQUE(tenant_id,id), UNIQUE(tenant_id,visit_id,id),
        CHECK ((kind='maintenance' AND template_revision_id IS NOT NULL) OR (kind='free' AND template_revision_id IS NULL AND NULLIF(btrim(title),'') IS NOT NULL)),
        FOREIGN KEY(tenant_id,visit_id) REFERENCES service_visit(tenant_id,id),
        FOREIGN KEY(tenant_id,template_revision_id) REFERENCES template_revision(tenant_id,id));
      CREATE TABLE operation_checklist_item (${id}, ${tenant}, operation_id bigint NOT NULL, template_item_id bigint,
        sort_order integer NOT NULL CHECK (sort_order >= 0), label_tr_snapshot text NOT NULL, label_en_snapshot text NOT NULL, label_es_snapshot text NOT NULL,
        status text NOT NULL CHECK (status IN ('pending','done','not_applicable')), not_applicable_reason text, ${lifecycle}, UNIQUE(tenant_id,id),
        CHECK (status <> 'not_applicable' OR NULLIF(btrim(not_applicable_reason),'') IS NOT NULL),
        FOREIGN KEY(tenant_id,operation_id) REFERENCES service_operation(tenant_id,id),
        FOREIGN KEY(tenant_id,template_item_id) REFERENCES template_item(tenant_id,id));
      CREATE UNIQUE INDEX operation_checklist_order ON operation_checklist_item(tenant_id,operation_id,sort_order);
      CREATE TABLE operation_part (${id}, ${tenant}, operation_id bigint NOT NULL, part_name text NOT NULL CHECK (length(btrim(part_name)) > 0),
        part_code text, quantity numeric NOT NULL CHECK (quantity > 0 AND quantity <> 'NaN'::numeric AND quantity <> 'Infinity'::numeric),
        ${lifecycle}, ${deleted}, UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,operation_id) REFERENCES service_operation(tenant_id,id));
      CREATE TABLE media_asset (${id}, ${tenant}, storage_key text NOT NULL CHECK (length(btrim(storage_key)) > 0 AND position('/' in storage_key)=0 AND position(chr(92) in storage_key)=0),
        mime_type text NOT NULL, size_bytes bigint NOT NULL CHECK(size_bytes >= 0), sha256 text NOT NULL, status text NOT NULL CHECK(length(btrim(status)) > 0),
        ${lifecycle}, UNIQUE(tenant_id,id), UNIQUE(storage_key));
      CREATE TABLE visit_media (${id}, ${tenant}, visit_id bigint NOT NULL, operation_id bigint, asset_id bigint NOT NULL,
        purpose text NOT NULL, ${lifecycle}, ${deleted}, UNIQUE(tenant_id,id),
        FOREIGN KEY(tenant_id,visit_id) REFERENCES service_visit(tenant_id,id),
        FOREIGN KEY(tenant_id,visit_id,operation_id) REFERENCES service_operation(tenant_id,visit_id,id),
        FOREIGN KEY(tenant_id,asset_id) REFERENCES media_asset(tenant_id,id));
      CREATE TABLE intake_capture (${id}, ${tenant}, visit_id bigint NOT NULL, asset_id bigint,
        field_name text NOT NULL, ocr_candidate text, confirmed_value text NOT NULL, decision text NOT NULL,
        created_at timestamptz NOT NULL, created_by bigint NOT NULL REFERENCES actor(id), UNIQUE(tenant_id,id),
        FOREIGN KEY(tenant_id,visit_id) REFERENCES service_visit(tenant_id,id),
        FOREIGN KEY(tenant_id,asset_id) REFERENCES media_asset(tenant_id,id));
      CREATE INDEX service_operation_visit ON service_operation(tenant_id,visit_id) WHERE deleted_at IS NULL;
      CREATE INDEX visit_media_visit ON visit_media(tenant_id,visit_id) WHERE deleted_at IS NULL;
      CREATE INDEX operation_part_operation ON operation_part(tenant_id,operation_id) WHERE deleted_at IS NULL;
      CREATE FUNCTION protect_published_revision() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.status='published' THEN RAISE EXCEPTION 'published revision is immutable'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER freeze_published_revision BEFORE UPDATE ON template_revision FOR EACH ROW EXECUTE FUNCTION protect_published_revision();
      CREATE FUNCTION protect_published_item() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE prior_status text; next_status text;
      BEGIN
        IF TG_OP='UPDATE' THEN
          SELECT status INTO prior_status FROM template_revision WHERE tenant_id=OLD.tenant_id AND id=OLD.revision_id FOR UPDATE;
          IF prior_status='published' THEN RAISE EXCEPTION 'published items are immutable'; END IF;
        END IF;
        SELECT status INTO next_status FROM template_revision WHERE tenant_id=NEW.tenant_id AND id=NEW.revision_id FOR UPDATE;
        IF next_status='published' THEN RAISE EXCEPTION 'published items are immutable'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER freeze_published_item BEFORE INSERT OR UPDATE ON template_item FOR EACH ROW EXECUTE FUNCTION protect_published_item();
      CREATE FUNCTION require_published_revision() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE revision_status text;
      BEGIN
        IF NEW.kind='maintenance' THEN
          SELECT status INTO revision_status FROM template_revision WHERE tenant_id=NEW.tenant_id AND id=NEW.template_revision_id AND deleted_at IS NULL FOR SHARE;
          IF revision_status IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'maintenance requires a published revision'; END IF;
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER maintenance_published_revision BEFORE INSERT OR UPDATE ON service_operation FOR EACH ROW EXECUTE FUNCTION require_published_revision();
      CREATE FUNCTION validate_checklist_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE operation_kind text; operation_revision bigint; item_revision bigint;
      BEGIN
        IF TG_OP='UPDATE' THEN
          IF (NEW.tenant_id,NEW.operation_id,NEW.template_item_id,NEW.sort_order,NEW.label_tr_snapshot,NEW.label_en_snapshot,NEW.label_es_snapshot)
            IS DISTINCT FROM (OLD.tenant_id,OLD.operation_id,OLD.template_item_id,OLD.sort_order,OLD.label_tr_snapshot,OLD.label_en_snapshot,OLD.label_es_snapshot)
          THEN RAISE EXCEPTION 'checklist snapshot is immutable'; END IF;
        END IF;
        SELECT kind,template_revision_id INTO operation_kind,operation_revision FROM service_operation WHERE tenant_id=NEW.tenant_id AND id=NEW.operation_id;
        IF operation_kind IS DISTINCT FROM 'maintenance' THEN RAISE EXCEPTION 'checklist requires maintenance'; END IF;
        IF NEW.template_item_id IS NOT NULL THEN
          SELECT revision_id INTO item_revision FROM template_item WHERE tenant_id=NEW.tenant_id AND id=NEW.template_item_id;
          IF item_revision IS DISTINCT FROM operation_revision THEN RAISE EXCEPTION 'checklist item must belong to operation revision'; END IF;
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER validate_checklist_snapshot BEFORE INSERT OR UPDATE ON operation_checklist_item FOR EACH ROW EXECUTE FUNCTION validate_checklist_snapshot();
      CREATE FUNCTION protect_intake_capture() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'intake captures are immutable'; END $$;
      CREATE TRIGGER immutable_intake_capture BEFORE UPDATE OR DELETE ON intake_capture FOR EACH ROW EXECUTE FUNCTION protect_intake_capture();
    `);
    for (const table of [
      "checklist_template",
      "template_revision",
      "template_item",
      "service_operation",
      "operation_checklist_item",
      "operation_part",
      "media_asset",
      "visit_media",
    ]) {
      await q.query(
        `CREATE TRIGGER immutable_creation BEFORE UPDATE ON ${table} FOR EACH ROW EXECUTE FUNCTION protect_creation_metadata()`,
      );
      await q.query(
        `CREATE TRIGGER prevent_hard_delete BEFORE DELETE ON ${table} FOR EACH ROW EXECUTE FUNCTION protect_business_history()`,
      );
    }
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      DROP TABLE intake_capture, visit_media, media_asset, operation_part, operation_checklist_item, service_operation, template_item, template_revision, checklist_template;
      DROP FUNCTION protect_intake_capture(); DROP FUNCTION validate_checklist_snapshot(); DROP FUNCTION require_published_revision(); DROP FUNCTION protect_published_item(); DROP FUNCTION protect_published_revision();
    `);
  }
}
