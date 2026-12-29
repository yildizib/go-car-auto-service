-- Creates the two application roles. Run once, as the bootstrap superuser,
-- against the application database:
--   psql -v ON_ERROR_STOP=1 -v owner_password=... -v app_password=... -f roles.sql
--
-- ge_owner: owns the database and every schema object; migrations run as it.
-- ge_app:   runtime role used by the API. Never owns tables and never bypasses RLS,
--           so FORCE ROW LEVEL SECURITY policies always apply to it.
-- ge_platform: NOLOGIN role for platform (cross-tenant) work. ge_app is a member but does not
--           inherit it; platform transactions run `SET LOCAL ROLE ge_platform`.
--
-- An existing database created before ge_platform existed needs this once, as the superuser:
--   CREATE ROLE ge_platform NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS;
--   GRANT ge_platform TO ge_app;
--   GRANT USAGE ON SCHEMA public TO ge_platform;

SELECT format(
  'CREATE ROLE ge_owner LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS PASSWORD %L',
  :'owner_password'
) \gexec

SELECT format(
  'CREATE ROLE ge_app LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS NOINHERIT PASSWORD %L',
  :'app_password'
) \gexec

SELECT 'CREATE ROLE ge_platform NOLOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS'
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ge_platform') \gexec

GRANT ge_platform TO ge_app;

SELECT format('ALTER DATABASE %I OWNER TO ge_owner', current_database()) \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO ge_app', current_database()) \gexec

ALTER SCHEMA public OWNER TO ge_owner;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO ge_platform;
