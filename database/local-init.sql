SET client_min_messages = warning;
-- Creates the local database for development on your own PC. Run it once as the PostgreSQL admin (postgres):
--   psql -U postgres -f database/local-init.sql
-- (scripts/setup-local.ps1 and scripts/setup-local.sh do this for you.)
-- The app connects as "blp": not a superuser, so row-level security keeps each bank's data separate,
-- exactly as on the server.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'blp') THEN
    CREATE ROLE blp LOGIN PASSWORD 'blp' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;
SELECT 'CREATE DATABASE blp OWNER blp' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'blp') \gexec
SELECT 'CREATE DATABASE blp_test OWNER blp' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'blp_test') \gexec
\connect blp
SET client_min_messages = warning;
CREATE EXTENSION IF NOT EXISTS ltree;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
\connect blp_test
SET client_min_messages = warning;
CREATE EXTENSION IF NOT EXISTS ltree;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
