INSERT INTO assisted_users (id, full_name)
VALUES
('00000000-0000-4000-8000-000000000201', 'Alex Demo')
ON CONFLICT (id) DO NOTHING;

INSERT INTO people (id, assisted_user_id, full_name, relationship)
VALUES
(
    '00000000-0000-4000-8000-000000000202',
    '00000000-0000-4000-8000-000000000201',
    'Sam Demo',
    'Friend'
),
(
    '00000000-0000-4000-8000-000000000203',
    '00000000-0000-4000-8000-000000000201',
    'Taylor Demo',
    'Friend'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO memories (id, person_id, content, status)
VALUES
(
    '00000000-0000-4000-8000-000000000204',
    '00000000-0000-4000-8000-000000000202',
    'Sam is your friend from the hackathon.',
    'approved'
),
(
    '00000000-0000-4000-8000-000000000205',
    '00000000-0000-4000-8000-000000000203',
    'Taylor is your friend from the hackathon.',
    'approved'
)
ON CONFLICT (id) DO NOTHING;