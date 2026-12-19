WITH credential AS MATERIALIZED (
    SELECT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '') AS token
), issued AS (
    INSERT INTO assisted_user_tokens (token_hash, assisted_user_id)
    SELECT sha256(convert_to(token, 'UTF8')), :'user_id'::uuid FROM credential
    RETURNING assisted_user_id
)
SELECT token FROM credential CROSS JOIN issued;
