CREATE TYPE "public"."template_status" AS ENUM('active', 'archived');--> statement-breakpoint
CREATE TABLE "checklist_template" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"code" text NOT NULL,
	"normalized_code" text NOT NULL,
	"status" "template_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "checklist_template_tenant_id_uq" UNIQUE("tenant_id","id")
);
--> statement-breakpoint
CREATE TABLE "template_item" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	"label_tr" text DEFAULT '' NOT NULL,
	"label_en" text DEFAULT '' NOT NULL,
	"label_es" text DEFAULT '' NOT NULL,
	CONSTRAINT "template_item_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "template_item_order_uq" UNIQUE("revision_id","sort_order")
);
--> statement-breakpoint
CREATE TABLE "template_revision" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"revision_no" integer NOT NULL,
	"title_tr" text DEFAULT '' NOT NULL,
	"title_en" text DEFAULT '' NOT NULL,
	"title_es" text DEFAULT '' NOT NULL,
	"suggest_at_km" integer,
	"published_at" timestamp with time zone,
	"published_by_membership_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	CONSTRAINT "template_revision_tenant_id_uq" UNIQUE("tenant_id","id"),
	CONSTRAINT "template_revision_no_uq" UNIQUE("template_id","revision_no"),
	CONSTRAINT "template_revision_km_ck" CHECK ("template_revision"."suggest_at_km" is null or "template_revision"."suggest_at_km" > 0)
);
--> statement-breakpoint
ALTER TABLE "checklist_template" ADD CONSTRAINT "checklist_template_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_item" ADD CONSTRAINT "template_item_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_item" ADD CONSTRAINT "template_item_tenant_id_revision_id_template_revision_tenant_id_id_fk" FOREIGN KEY ("tenant_id","revision_id") REFERENCES "public"."template_revision"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_revision" ADD CONSTRAINT "template_revision_tenant_id_tenant_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenant"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_revision" ADD CONSTRAINT "template_revision_tenant_id_template_id_checklist_template_tenant_id_id_fk" FOREIGN KEY ("tenant_id","template_id") REFERENCES "public"."checklist_template"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_revision" ADD CONSTRAINT "template_revision_tenant_id_published_by_membership_id_tenant_membership_tenant_id_id_fk" FOREIGN KEY ("tenant_id","published_by_membership_id") REFERENCES "public"."tenant_membership"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "checklist_template_code_uq" ON "checklist_template" USING btree ("tenant_id","normalized_code");--> statement-breakpoint
CREATE UNIQUE INDEX "template_revision_one_draft_uq" ON "template_revision" USING btree ("template_id") WHERE "template_revision"."published_at" is null;