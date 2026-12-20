#!/bin/sh
# Runs once, when the database is first created.
# The app uses its own limited user so PostgreSQL row-level security keeps each bank's data separate.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres <<EOSQL
CREATE ROLE blp_app LOGIN PASSWORD '$APP_DB_PASSWORD' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE DATABASE blp OWNER blp_app;
EOSQL
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname blp -c "CREATE EXTENSION IF NOT EXISTS ltree; CREATE EXTENSION IF NOT EXISTS pgcrypto;"
