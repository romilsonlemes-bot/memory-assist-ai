CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS assisted_users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS people (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assisted_user_id UUID NOT NULL
        REFERENCES assisted_users(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    relationship TEXT NOT NULL,
    photo_url TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS memories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    person_id UUID NOT NULL
        REFERENCES people(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_people_assisted_user
ON people(assisted_user_id);

CREATE INDEX IF NOT EXISTS idx_memories_person
ON memories(person_id);

CREATE TABLE IF NOT EXISTS assisted_user_tokens (
    token_hash BYTEA PRIMARY KEY,
    assisted_user_id UUID NOT NULL REFERENCES assisted_users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE TABLE IF NOT EXISTS accounts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT UNIQUE NOT NULL CHECK (email = lower(email)),
    full_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('assisted', 'caregiver')),
    assisted_user_id UUID UNIQUE REFERENCES assisted_users(id) ON DELETE CASCADE,
    CHECK ((role = 'assisted') = (assisted_user_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS account_sessions (
    token_hash BYTEA PRIMARY KEY,
    account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours'
);

CREATE TABLE IF NOT EXISTS caregiver_codes (
    caregiver_id UUID PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
    code_hash BYTEA UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '15 minutes'
);

CREATE TABLE IF NOT EXISTS caregiver_links (
    caregiver_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    assisted_user_id UUID NOT NULL REFERENCES accounts(assisted_user_id) ON DELETE CASCADE,
    PRIMARY KEY (caregiver_id, assisted_user_id)
);
CREATE INDEX IF NOT EXISTS caregiver_links_user ON caregiver_links(assisted_user_id);

ALTER TABLE caregiver_links ADD COLUMN IF NOT EXISTS can_manage BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE people ADD COLUMN IF NOT EXISTS photo BYTEA;

-- Each template belongs to one directory photo. Deleting the person also deletes it.
ALTER TABLE people ADD COLUMN IF NOT EXISTS face_embedding vector(128);
ALTER TABLE people ADD COLUMN IF NOT EXISTS face_consent_at TIMESTAMPTZ;
ALTER TABLE people ADD COLUMN IF NOT EXISTS face_version TEXT;

ALTER TABLE accounts ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS email_codes (
    address_hash BYTEA NOT NULL,
    purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
    code_hash BYTEA NOT NULL,
    account_id UUID REFERENCES accounts(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '15 minutes',
    PRIMARY KEY(address_hash, purpose)
);

CREATE TABLE IF NOT EXISTS request_limits (
    bucket BYTEA PRIMARY KEY,
    hits INTEGER NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    event TEXT NOT NULL,
    subject UUID
);
CREATE INDEX IF NOT EXISTS audit_events_time ON audit_events(occurred_at);
CREATE INDEX IF NOT EXISTS account_sessions_owner ON account_sessions(account_id);
CREATE INDEX IF NOT EXISTS assisted_user_tokens_owner ON assisted_user_tokens(assisted_user_id);

-- Record changes without copying names, credentials, photos, embeddings or memories.
CREATE OR REPLACE FUNCTION record_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    subject_id UUID;
BEGIN
    IF TG_TABLE_NAME = 'caregiver_links' THEN
        subject_id := COALESCE(NEW.caregiver_id, OLD.caregiver_id);
    ELSIF TG_TABLE_NAME = 'account_sessions' THEN
        subject_id := COALESCE(NEW.account_id, OLD.account_id);
    ELSE
        subject_id := COALESCE(NEW.id, OLD.id);
    END IF;
    INSERT INTO audit_events(event, subject) VALUES (TG_TABLE_NAME || '.' || TG_OP, subject_id);
    RETURN NULL;
END;
$$;

DO $$
DECLARE
    relation_name TEXT;
BEGIN
    FOREACH relation_name IN ARRAY ARRAY['accounts','account_sessions','caregiver_links','people','memories']
    LOOP
        EXECUTE format('CREATE OR REPLACE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON %I
                        FOR EACH ROW EXECUTE FUNCTION record_change()', relation_name);
    END LOOP;
END;
$$;
