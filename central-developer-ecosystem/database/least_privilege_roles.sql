-- =============================================================================
-- GBS Central Developer Ecosystem (Layer A) — Least-Privilege PostgreSQL Roles
-- Run once by a DBA / Database Owner before switching runtime traffic to gbs_central_app.
-- Replace placeholder passwords via secure secret injection before execution!
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gbs_central_migrator') THEN
    CREATE ROLE gbs_central_migrator LOGIN PASSWORD 'REPLACE_WITH_VAULT_MIGRATOR_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gbs_central_app') THEN
    CREATE ROLE gbs_central_app LOGIN PASSWORD 'REPLACE_WITH_VAULT_APP_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

-- 1. Lock down public schema defaults
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

-- 2. Migrator role: allowed to run Prisma schema migrations ONLY (never used by web runtime)
GRANT USAGE, CREATE ON SCHEMA public TO gbs_central_migrator;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO gbs_central_migrator;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO gbs_central_migrator;

-- 3. Application runtime role: strictly DML ONLY (no DDL, no DROP, no TRUNCATE, no ALTER!)
GRANT USAGE ON SCHEMA public TO gbs_central_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO gbs_central_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO gbs_central_app;

-- 4. Append-Only Audit Ledger Enforcement: revoke UPDATE, DELETE, TRUNCATE from runtime app role
--    (Layered on top of the PostgreSQL BEFORE UPDATE OR DELETE trigger immutable_audit_logs_no_mutate_trg!)
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.immutable_audit_logs FROM gbs_central_app;
GRANT SELECT, INSERT ON TABLE public.immutable_audit_logs TO gbs_central_app;

-- 5. Default privileges for future migrations run by gbs_central_migrator
ALTER DEFAULT PRIVILEGES FOR ROLE gbs_central_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO gbs_central_app;

ALTER DEFAULT PRIVILEGES FOR ROLE gbs_central_migrator IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO gbs_central_app;
