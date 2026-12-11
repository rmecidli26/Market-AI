-- Manual setup for a PostgreSQL you installed yourself (no Docker), e.g. PostgreSQL 16 or 17 on Windows.
-- Connect as the "postgres" superuser (pgAdmin Query Tool or psql).
--
-- pgAdmin note: run STEP 1 and STEP 2 SEPARATELY (select one statement, then Execute).
-- CREATE DATABASE cannot run together with other statements in one execution.

-- STEP 1: the application role. It must NOT be a superuser, or row-level security is bypassed.
-- Replace change-me with your own password and use the same one in DATABASE_URL in .env.
CREATE ROLE market_ai_app LOGIN PASSWORD 'change-me' NOSUPERUSER NOCREATEROLE NOBYPASSRLS;

-- STEP 2: the database, owned by that role.
CREATE DATABASE market_ai OWNER market_ai_app;
