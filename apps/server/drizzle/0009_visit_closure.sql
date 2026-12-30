ALTER TABLE "service_visit" ADD COLUMN "result_summary" text;--> statement-breakpoint
ALTER TABLE "service_visit" ADD COLUMN "pending_items_reason" text;--> statement-breakpoint
ALTER TABLE "service_visit" ADD COLUMN "cancellation_reason" text;--> statement-breakpoint
ALTER TABLE "service_visit" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "service_visit" ADD CONSTRAINT "service_visit_closure_fields" CHECK (("service_visit"."status" = 'open' and "service_visit"."closed_at" is null and "service_visit"."result_summary" is null and "service_visit"."pending_items_reason" is null and "service_visit"."cancellation_reason" is null)
        or ("service_visit"."status" = 'closed' and "service_visit"."closed_at" is not null and coalesce(btrim("service_visit"."result_summary"), '') <> '' and "service_visit"."cancellation_reason" is null)
        or ("service_visit"."status" = 'canceled' and coalesce(btrim("service_visit"."cancellation_reason"), '') <> '' and "service_visit"."closed_at" is null and "service_visit"."result_summary" is null and "service_visit"."pending_items_reason" is null));
--> statement-breakpoint
-- A closed or canceled visit is immutable (amendments in a later slice will relax this).
CREATE FUNCTION reject_update_when_visit_not_open() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'open' THEN
    RAISE EXCEPTION 'visit_not_open: visit % is %', OLD.id, OLD.status USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER service_visit_lock BEFORE UPDATE ON service_visit FOR EACH ROW EXECUTE FUNCTION reject_update_when_visit_not_open();
