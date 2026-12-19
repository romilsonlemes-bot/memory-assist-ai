BEGIN;
DELETE FROM account_sessions WHERE expires_at <= NOW();
DELETE FROM email_codes WHERE expires_at <= NOW();
DELETE FROM assisted_user_tokens WHERE expires_at <= NOW();
DELETE FROM caregiver_codes WHERE expires_at <= NOW();
DELETE FROM request_limits WHERE expires_at <= NOW();
DELETE FROM audit_events WHERE occurred_at < NOW() - INTERVAL '90 days';
COMMIT;
