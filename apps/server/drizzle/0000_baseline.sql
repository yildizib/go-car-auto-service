-- Baseline: runtime role privileges. Runs as ge_owner.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO ge_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE ge_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ge_app;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES FOR ROLE ge_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ge_app;
