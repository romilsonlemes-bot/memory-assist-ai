CREATE TABLE IF NOT EXISTS face_embeddings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    person_id UUID NOT NULL
        REFERENCES people(id) ON DELETE CASCADE,

    embedding VECTOR(128) NOT NULL,

    model_name TEXT NOT NULL,
    model_version TEXT NOT NULL,

    consented_at TIMESTAMPTZ NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_face_embeddings_person
ON face_embeddings(person_id);