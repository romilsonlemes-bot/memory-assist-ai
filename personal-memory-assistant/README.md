# Personal Memory Assistant

A privacy-focused assistive prototype that connects a familiar person's identity with caregiver-approved memories. The application uses Django REST Framework, Vue 3, PostgreSQL, JWT authentication, and an optional OpenCV YuNet/SFace facial-recognition workflow.

> This is an assistive software prototype. It is not a diagnostic system, medical treatment, or replacement for a caregiver. Use fictional records and consenting adult volunteers for development and demonstrations.

## What is included

- Caregiver and assisted-user roles
- JWT login and scope-based authorization
- Familiar-person management
- Approved, draft, and rejected memories
- Caregiver-pinned memory cues
- Consent management for face enrollment, recording, and storage
- Visit records and reviewed summaries
- Security audit events
- Face-template enrollment with encrypted descriptors
- Safe face matching with confidence threshold, candidate margin, and abstention
- Manual person management when recognition is unavailable or uncertain
- PostgreSQL container
- Django backend container
- Vue/Nginx frontend container
- Fictional demo data
- Backend unit tests

## Recommended runtime versions

- **Python 3.13.x** — recommended for this project
- Django 5.2.20 LTS
- Django REST Framework 3.18.3
- Vue 3.5.48
- Vite 8.4.4
- Node.js 22 LTS for local frontend development
- PostgreSQL 19
- Docker Desktop / Docker Engine with Compose v2

Python 3.13 is recommended because it is supported by Django 5.2 LTS and provides a conservative compatibility target for the computer-vision dependencies used by this prototype.

## Fastest way to run: Docker Compose

### 1. Extract or clone the project

```bash
cd personal_memory_assistant
```

### 2. Create the environment file

```bash
cp .env.example .env
```

For anything beyond local testing, replace `DJANGO_SECRET_KEY`, `FACE_ENCRYPTION_SECRET`, and the PostgreSQL password.

### 3. Start the full stack

```bash
docker compose up --build -d
```

The backend container automatically:

1. waits for PostgreSQL through Compose health checks,
2. applies Django migrations,
3. collects static files,
4. creates fictional demo records,
5. attempts to download the OpenCV YuNet and SFace model files,
6. starts Gunicorn.

### 4. Open the application

- Web application: `http://localhost:8080`
- Django API/admin service: `http://localhost:8000`
- PostgreSQL: `localhost:5432`

Demo caregiver credentials:

```text
Username: caregiver
Password: DemoPass123!
```

The seeded assisted user is `Alex Morgan`, and the seeded familiar visitor is the fictional `Sarah Morgan`.

## First recognition test

The seed creates an enrollment consent for Sarah, but it does not contain a real face template.

1. Sign in as the caregiver.
2. Open **People**.
3. Select a clear photo containing one consenting adult face for the fictional Sarah record.
4. Click **Enroll face**.
5. Open **Recognition**.
6. Select Alex Morgan.
7. Upload another clear image of the same consenting volunteer, or use **Start camera** and **Capture and check**.
8. The system either returns a confident match and approved cues, or safely displays **Identity not confirmed**.

Do not tune the threshold using only one person's photos. Calibration must use representative test conditions and must prioritize avoiding false identification.

## Useful Docker commands

```bash
# Follow logs
docker compose logs -f

# Run backend tests
docker compose exec backend python manage.py test

# Open Django shell
docker compose exec backend python manage.py shell

# Re-run demo seed
docker compose exec backend python manage.py seed_demo

# Download face models manually
docker compose exec backend python manage.py download_face_models

# Stop containers
docker compose down

# Delete containers and all local database/media/model volumes
docker compose down -v
```

The Makefile provides equivalent shortcuts such as `make up`, `make logs`, `make test`, and `make reset`.

## Local development without Docker for the application processes

PostgreSQL can still run in Docker while Django and Vue run directly on your machine.

### Database only

```bash
docker compose up -d db
```

### Backend

Use Python 3.13:

```bash
cd backend
python3.13 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Export database settings:

```bash
export DATABASE_HOST=127.0.0.1
export DATABASE_PORT=5432
export DATABASE_NAME=memory_assistant
export DATABASE_USER=memory_app
export DATABASE_PASSWORD=memory_app_password
export DJANGO_SECRET_KEY=local-development-secret
export FACE_ENCRYPTION_SECRET=local-face-encryption-secret
```

Initialize and run:

```bash
python manage.py migrate
python manage.py seed_demo
python manage.py download_face_models
python manage.py runserver 0.0.0.0:8000
```

### Frontend

In another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` and `/media` to Django on port 8000.

## API overview

```text
GET    /api/health/
POST   /api/auth/token/
POST   /api/auth/token/refresh/
GET    /api/me/
GET    /api/dashboard/
GET    /api/assisted-users/
GET/POST/PATCH/DELETE /api/people/
POST   /api/people/{id}/enroll-face/
GET/POST/PATCH/DELETE /api/memories/
GET/POST/PATCH/DELETE /api/consents/
GET/POST/PATCH/DELETE /api/visits/
GET    /api/audit-events/
POST   /api/recognition/match/
POST   /api/recognition/manual-confirm/
```

## Data model

The central records are:

- `User`: caregiver or assisted user
- `Person`: enrolled familiar visitor
- `FaceTemplate`: encrypted facial descriptor
- `Memory`: fact or cue with approval status and provenance
- `Consent`: scoped grant/revocation record
- `Visit`: session and reviewed summary record
- `AuditEvent`: security-relevant action metadata

## Face-recognition model files

The project does not redistribute the YuNet and SFace model weights. The management command downloads them from the OpenCV Zoo project at runtime. If download is disabled or unavailable, the rest of the application remains usable and manual person selection remains the fallback.

Set this in `.env` to disable automatic download:

```text
DOWNLOAD_FACE_MODELS=false
```

## Security notes

- Face descriptors are encrypted before database storage.
- Keep `FACE_ENCRYPTION_SECRET` stable. If it changes, existing face templates cannot be decrypted.
- Memory retrieval is filtered by authenticated assisted-user scope.
- Recognition returns only approved memories.
- Face enrollment requires an active enrollment consent record.
- Audit events intentionally avoid raw biometric vectors and raw conversation content.
- Production deployments require HTTPS, secure secret management, backups, retention/deletion procedures, privacy review, accessibility review, and a deployment-specific threat model.

## Project structure

```text
personal_memory_assistant/
├── backend/
│   ├── core/
│   │   ├── management/commands/
│   │   ├── services/
│   │   ├── models.py
│   │   ├── serializers.py
│   │   ├── views.py
│   │   └── tests.py
│   ├── memory_assistant/
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── views/
│   │   ├── services/
│   │   └── stores/
│   ├── Dockerfile
│   └── nginx.conf
├── docs/
│   └── ARCHITECTURE.md
├── docker-compose.yml
├── .env.example
└── README.md
```

## License

MIT for the source code in this repository. Third-party libraries and downloaded model files remain subject to their respective licenses.
