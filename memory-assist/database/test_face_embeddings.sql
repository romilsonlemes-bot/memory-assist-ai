BEGIN;

INSERT INTO assisted_users (id, full_name)
VALUES (
    '00000000-0000-4000-8000-000000000301',
    'Synthetic User'
);

INSERT INTO people (id, assisted_user_id, full_name, relationship)
VALUES
(
    '00000000-0000-4000-8000-000000000302',
    '00000000-0000-4000-8000-000000000301',
    'Synthetic Person A',
    'Friend'
),
(
    '00000000-0000-4000-8000-000000000303',
    '00000000-0000-4000-8000-000000000301',
    'Synthetic Person B',
    'Friend'
);

INSERT INTO face_embeddings
(person_id, embedding, model_name, model_version, consented_at)
VALUES
(
    '00000000-0000-4000-8000-000000000302',
    (ARRAY[1.0::real] || array_fill(0::real, ARRAY[127]))::vector,
    'synthetic-test',
    '1',
    NOW()
),
(
    '00000000-0000-4000-8000-000000000303',
    (ARRAY[0.0::real, 1.0::real] ||
        array_fill(0::real, ARRAY[126]))::vector,
    'synthetic-test',
    '1',
    NOW()
);

SELECT
    p.full_name,
    ROUND((
        f.embedding <-> (
            ARRAY[0.95::real, 0.05::real] ||
            array_fill(0::real, ARRAY[126])
        )::vector
    )::numeric, 4) AS distance
FROM face_embeddings f
JOIN people p ON f.person_id = p.id
WHERE p.assisted_user_id = '00000000-0000-4000-8000-000000000301'
ORDER BY distance ASC;

ROLLBACK;