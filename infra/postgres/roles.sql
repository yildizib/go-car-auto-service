-- Creates the two application roles. Run once, as the bootstrap superuser,
-- against the application database:
--   psql -v ON_ERROR_STOP=1 -v owner_password=... -v app_password=... -f roles.sql
--
-- ge_owner: owns the database and every schema object; migrations run as it.
-- ge_app:   runtime role used by the API. Never owns tables and never bypasses RLS,
--           so FORCE ROW LEVEL SECURITY policies always apply to it.

SELECT format(
  'CREATE ROLE ge_owner LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS PASSWORD %L',
  :'owner_password'
) \gexec

SELECT format(
  'CREATE ROLE ge_app LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOBYPASSRLS NOINHERIT PASSWORD %L',
  :'app_password'
) \gexec

SELECT format('ALTER DATABASE %I OWNER TO ge_owner', current_database()) \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT, TEMPORARY ON DATABASE %I TO ge_app', current_database()) \gexec

ALTER SCHEMA public OWNER TO ge_owner;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
