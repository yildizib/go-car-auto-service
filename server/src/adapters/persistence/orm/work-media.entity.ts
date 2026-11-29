import { Column, Entity, PrimaryGeneratedColumn } from "typeorm";

// Migrations own constraints, indexes and triggers. Never synchronize these mappings.

@Entity({ name: "checklist_template", synchronize: false })
export class ChecklistTemplateEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "code", type: "text" })
  code!: string;

  @Column({ name: "status", type: "text" })
  status!: string;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;

  @Column({ name: "deleted_at", type: "timestamptz", nullable: true })
  deletedAt!: Date | null;

  @Column({ name: "deleted_by", type: "bigint", nullable: true })
  deletedBy!: string | null;
}

@Entity({ name: "template_revision", synchronize: false })
export class TemplateRevisionEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "template_id", type: "bigint" })
  templateId!: string;

  @Column({ name: "revision_no", type: "integer" })
  revisionNo!: number;

  @Column({ name: "title_tr", type: "text" })
  titleTr!: string;

  @Column({ name: "title_en", type: "text" })
  titleEn!: string;

  @Column({ name: "title_es", type: "text" })
  titleEs!: string;

  @Column({ name: "suggest_at_km", type: "integer", nullable: true })
  suggestAtKm!: number | null;

  @Column({ name: "status", type: "text" })
  status!: string;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;

  @Column({ name: "deleted_at", type: "timestamptz", nullable: true })
  deletedAt!: Date | null;

  @Column({ name: "deleted_by", type: "bigint", nullable: true })
  deletedBy!: string | null;
}

@Entity({ name: "template_item", synchronize: false })
export class TemplateItemEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "revision_id", type: "bigint" })
  revisionId!: string;

  @Column({ name: "sort_order", type: "integer" })
  sortOrder!: number;

  @Column({ name: "label_tr", type: "text" })
  labelTr!: string;

  @Column({ name: "label_en", type: "text" })
  labelEn!: string;

  @Column({ name: "label_es", type: "text" })
  labelEs!: string;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;

  @Column({ name: "deleted_at", type: "timestamptz", nullable: true })
  deletedAt!: Date | null;

  @Column({ name: "deleted_by", type: "bigint", nullable: true })
  deletedBy!: string | null;
}

@Entity({ name: "service_operation", synchronize: false })
export class ServiceOperationEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "visit_id", type: "bigint" })
  visitId!: string;

  @Column({ name: "template_revision_id", type: "bigint", nullable: true })
  templateRevisionId!: string | null;

  @Column({ name: "kind", type: "text" })
  kind!: string;

  @Column({ name: "title", type: "text", nullable: true })
  title!: string | null;

  @Column({ name: "note", type: "text", nullable: true })
  note!: string | null;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;

  @Column({ name: "deleted_at", type: "timestamptz", nullable: true })
  deletedAt!: Date | null;

  @Column({ name: "deleted_by", type: "bigint", nullable: true })
  deletedBy!: string | null;
}

@Entity({ name: "operation_checklist_item", synchronize: false })
export class OperationChecklistItemEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "operation_id", type: "bigint" })
  operationId!: string;

  @Column({ name: "template_item_id", type: "bigint", nullable: true })
  templateItemId!: string | null;

  @Column({ name: "sort_order", type: "integer" })
  sortOrder!: number;

  @Column({ name: "label_tr_snapshot", type: "text" })
  labelTrSnapshot!: string;

  @Column({ name: "label_en_snapshot", type: "text" })
  labelEnSnapshot!: string;

  @Column({ name: "label_es_snapshot", type: "text" })
  labelEsSnapshot!: string;

  @Column({ name: "status", type: "text" })
  status!: string;

  @Column({ name: "not_applicable_reason", type: "text", nullable: true })
  notApplicableReason!: string | null;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;
}

@Entity({ name: "operation_part", synchronize: false })
export class OperationPartEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "operation_id", type: "bigint" })
  operationId!: string;

  @Column({ name: "part_name", type: "text" })
  partName!: string;

  @Column({ name: "part_code", type: "text", nullable: true })
  partCode!: string | null;

  @Column({ name: "quantity", type: "numeric" })
  quantity!: string;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;

  @Column({ name: "deleted_at", type: "timestamptz", nullable: true })
  deletedAt!: Date | null;

  @Column({ name: "deleted_by", type: "bigint", nullable: true })
  deletedBy!: string | null;
}

@Entity({ name: "media_asset", synchronize: false })
export class MediaAssetEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "storage_key", type: "text" })
  storageKey!: string;

  @Column({ name: "mime_type", type: "text" })
  mimeType!: string;

  @Column({ name: "size_bytes", type: "bigint" })
  sizeBytes!: string;

  @Column({ name: "sha256", type: "text" })
  sha256!: string;

  @Column({ name: "status", type: "text" })
  status!: string;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;
}

@Entity({ name: "visit_media", synchronize: false })
export class VisitMediaEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "visit_id", type: "bigint" })
  visitId!: string;

  @Column({ name: "operation_id", type: "bigint", nullable: true })
  operationId!: string | null;

  @Column({ name: "asset_id", type: "bigint" })
  assetId!: string;

  @Column({ name: "purpose", type: "text" })
  purpose!: string;

  @Column({ name: "upload_key", type: "uuid", nullable: true })
  uploadKey!: string | null;

  @Column({ name: "version", type: "bigint", default: 1 })
  version!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;

  @Column({ name: "updated_at", type: "timestamptz", nullable: true })
  updatedAt!: Date | null;

  @Column({ name: "updated_by", type: "bigint", nullable: true })
  updatedBy!: string | null;

  @Column({ name: "deleted_at", type: "timestamptz", nullable: true })
  deletedAt!: Date | null;

  @Column({ name: "deleted_by", type: "bigint", nullable: true })
  deletedBy!: string | null;
}

@Entity({ name: "intake_capture", synchronize: false })
export class IntakeCaptureEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint" })
  tenantId!: string;

  @Column({ name: "visit_id", type: "bigint" })
  visitId!: string;

  @Column({ name: "asset_id", type: "bigint", nullable: true })
  assetId!: string | null;

  @Column({ name: "field_name", type: "text" })
  fieldName!: string;

  @Column({ name: "ocr_candidate", type: "text", nullable: true })
  ocrCandidate!: string | null;

  @Column({ name: "confirmed_value", type: "text" })
  confirmedValue!: string;

  @Column({ name: "decision", type: "text" })
  decision!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;
}

@Entity({ name: "audit_event", synchronize: false })
export class AuditEventEntity {
  @PrimaryGeneratedColumn("identity", {
    type: "bigint",
    generatedIdentity: "ALWAYS",
  })
  id!: string;

  @Column({ name: "tenant_id", type: "bigint", nullable: true })
  tenantId!: string | null;

  @Column({ name: "location_id", type: "bigint", nullable: true })
  locationId!: string | null;

  @Column({ name: "visit_id", type: "bigint", nullable: true })
  visitId!: string | null;

  @Column({ name: "support_session_id", type: "bigint", nullable: true })
  supportSessionId!: string | null;

  @Column({ name: "action", type: "text" })
  action!: string;

  @Column({ name: "subject_type", type: "text" })
  subjectType!: string;

  @Column({ name: "subject_id", type: "bigint" })
  subjectId!: string;

  @Column({ name: "before_data", type: "jsonb", nullable: true })
  beforeData!: (Record<string, unknown> | unknown[]) | null;

  @Column({ name: "after_data", type: "jsonb", nullable: true })
  afterData!: (Record<string, unknown> | unknown[]) | null;

  @Column({ name: "reason", type: "text", nullable: true })
  reason!: string | null;

  @Column({ name: "actor_name_snapshot", type: "text" })
  actorNameSnapshot!: string;

  @Column({ name: "request_id", type: "uuid" })
  requestId!: string;

  @Column({ name: "created_at", type: "timestamptz" })
  createdAt!: Date;

  @Column({ name: "created_by", type: "bigint" })
  createdBy!: string;
}
