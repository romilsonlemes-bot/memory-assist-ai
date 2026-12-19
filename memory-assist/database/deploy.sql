\set ON_ERROR_STOP on
\getenv app_password APP_DB_PASSWORD
BEGIN;
\ir schema.sql
SELECT 'CREATE ROLE memory_app LOGIN' WHERE NOT EXISTS (
  SELECT FROM pg_roles WHERE rolname='memory_app'
) \gexec
ALTER ROLE memory_app PASSWORD :'app_password';
GRANT USAGE ON SCHEMA public TO memory_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON accounts, assisted_users, people, memories,
  account_sessions, caregiver_codes, caregiver_links, email_codes, request_limits TO memory_app;
GRANT SELECT, DELETE ON assisted_user_tokens TO memory_app;
GRANT INSERT ON audit_events TO memory_app;
COMMIT;
