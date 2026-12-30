CREATE TYPE "public"."checklist_item_status" AS ENUM('pending', 'done', 'not_applicable');--> statement-breakpoint
CREATE TYPE "public"."operation_kind" AS ENUM('maintenance', 'free');--> statement-breakpoint
CREATE TABLE "operation_checklist_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"template_item_id" uuid,
	"sort_order" integer NOT NULL,
	"label_tr" text NOT NULL,
	"label_en" text NOT NULL,
	"label_es" text NOT NULL,
	"status" "checklist_item_status" DEFAULT 'pending' NOT NULL,
	"not_applicable_reason" text,
	"updated_by_membership_id" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "operation_checklist_item_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "operation_checklist_item_order_uq" UNIQUE("operation_id","sort_order"),
	CONSTRAINT "operation_checklist_item_reason_ck" CHECK (("operation_checklist_item"."status" = 'not_applicable') = ("operation_checklist_item"."not_applicable_reason" is not null and length(btrim("operation_checklist_item"."not_applicable_reason")) > 0)
        and ("operation_checklist_item"."status" = 'not_applicable' or "operation_checklist_item"."not_applicable_reason" is null))
);
--> statement-breakpoint
CREATE TABLE "operation_part" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"part_name" text NOT NULL,
	"part_code" text,
	"quantity" numeric(10, 2) NOT NULL,
	"added_by_membership_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_membership_id" uuid,
	"version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "operation_part_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "operation_part_quantity_ck" CHECK ("operation_part"."quantity" > 0),
	CONSTRAINT "operation_part_name_ck" CHECK (length(btrim("operation_part"."part_name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "service_operation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"visit_id" uuid NOT NULL,
	"kind" "operation_kind" NOT NULL,
	"template_revision_id" uuid,
	"title" text,
	"title_tr" text,
	"title_en" text,
	"title_es" text,
	"note" text,
	"created_by_membership_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by_membership_id" uuid,
	"version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "service_operation_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "service_operation_kind_ck" CHECK (("service_operation"."kind" = 'maintenance' and "service_operation"."template_revision_id" is not null and "service_operation"."title" is null
          and "service_operation"."title_tr" is not null and "service_operation"."title_en" is not null and "service_operation"."title_es" is not null)
        or ("service_operation"."kind" = 'free' and "service_operation"."template_revision_id" is null and "service_operation"."title" is not null
          and length(btrim("service_operation"."title")) > 0 and "service_operation"."note" is not null and length(btrim("service_operation"."note")) > 0
          and "service_operation"."title_tr" is null and "service_operation"."title_en" is null and "service_operation"."title_es" is null))
);
--> statement-breakpoint
ALTER TABLE "operation_checklist_item" ADD CONSTRAINT "operation_checklist_item_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_checklist_item" ADD CONSTRAINT "operation_checklist_item_tenant_id_operation_id_service_operation_tenant_id_id_fk" FOREIGN KEY ("tenant_id","operation_id") REFERENCES "public"."service_operation"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_checklist_item" ADD CONSTRAINT "operation_checklist_item_tenant_id_template_item_id_template_item_tenant_id_id_fk" FOREIGN KEY ("tenant_id","template_item_id") REFERENCES "public"."template_item"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_checklist_item" ADD CONSTRAINT "operation_checklist_item_tenant_id_updated_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","updated_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_part" ADD CONSTRAINT "operation_part_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_part" ADD CONSTRAINT "operation_part_tenant_id_operation_id_service_operation_tenant_id_id_fk" FOREIGN KEY ("tenant_id","operation_id") REFERENCES "public"."service_operation"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_part" ADD CONSTRAINT "operation_part_tenant_id_added_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","added_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operation_part" ADD CONSTRAINT "operation_part_tenant_id_voided_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","voided_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_operation" ADD CONSTRAINT "service_operation_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_operation" ADD CONSTRAINT "service_operation_tenant_id_visit_id_service_visit_tenant_id_id_fk" FOREIGN KEY ("tenant_id","visit_id") REFERENCES "public"."service_visit"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_operation" ADD CONSTRAINT "service_operation_tenant_id_template_revision_id_template_revision_tenant_id_id_fk" FOREIGN KEY ("tenant_id","template_revision_id") REFERENCES "public"."template_revision"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_operation" ADD CONSTRAINT "service_operation_tenant_id_created_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","created_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_operation" ADD CONSTRAINT "service_operation_tenant_id_voided_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","voided_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "operation_part_operation_idx" ON "operation_part" USING btree ("tenant_id","operation_id");--> statement-breakpoint
CREATE INDEX "service_operation_visit_idx" ON "service_operation" USING btree ("tenant_id","visit_id","created_at");