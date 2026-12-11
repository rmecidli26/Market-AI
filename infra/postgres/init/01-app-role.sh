#!/bin/sh
# Creates the non-superuser application role and database. Row-level security
# does not apply to superusers, so the API must never connect as one.
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" <<SQL
CREATE ROLE market_ai_app LOGIN PASSWORD '${APP_DB_PASSWORD}' NOSUPERUSER NOCREATEROLE;
CREATE DATABASE market_ai OWNER market_ai_app;
SQL
