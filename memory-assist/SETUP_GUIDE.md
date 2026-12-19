# Memory Assist AI — Setup Guide

## Requirements

- Node.js and npm
- Docker Desktop
- Git
- Webcam
- Internet connection for initial AI model downloads

## 1. Clone the application

```powershell
git clone -b smijal/demo-interface https://github.com/romilsonlemes-bot/memory-assist-ai.git
cd memory-assist-ai/memory-assist
npm ci
```

## 2. Configure PostgreSQL

Start Docker Desktop.

```powershell
Copy-Item .env.example .env.local
notepad .env.local
```

Configure the following database settings:

```
PGHOST=127.0.0.1
PGPORT=5433
PGUSER=memory_assist
PGDATABASE=memory_assist
PGPASSWORD=YOUR_CHOSEN_PASSWORD
```

Start PostgreSQL:

```powershell
docker compose --env-file .env.local up -d
```

## 3. Download facial recognition models

```powershell
New-Item -ItemType Directory -Force public/models

$base = "https://raw.githubusercontent.com/justadudewhohacks/face-api.js/master/weights"

$files = @(
    "tiny_face_detector_model-weights_manifest.json",
    "tiny_face_detector_model-shard1",
    "face_landmark_68_tiny_model-weights_manifest.json",
    "face_landmark_68_tiny_model-shard1",
    "face_recognition_model-weights_manifest.json",
    "face_recognition_model-shard1",
    "face_recognition_model-shard2"
)

foreach ($file in $files) {
    Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile "public/models/$file"
}

Copy-Item node_modules/face-api.js/dist/face-api.min.js public/face-api.min.js
```

## 4. Add reference photographs

Place consented reference photographs in the local folder:

C:\Users\YOUR_USERNAME\Desktop\MemoryAssistReferences\Abhinand

Create the folder if necessary:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\Desktop\MemoryAssistReferences\Abhinand"
```

Use two or three clear JPEG photographs containing only the intended consenting volunteer.

The repository includes an empty references folder as a placeholder. Personal photographs must not be committed to GitHub.

## 5. Run the application

```powershell
npm run dev -- --hostname 127.0.0.1
```

Open:

- Application: http://localhost:3000/demo
- Database health check: http://localhost:3000/api/health

## 6. Test the application

```powershell
npm run lint
npm run build
```

## Technologies

- Next.js, React and TypeScript
- PostgreSQL and pgvector
- Docker
- Face-api.js
- MiniLM local text embeddings
- SmolLM2 local language model
- Whisper local speech recognition

## Privacy

This is a local hackathon prototype.

Do not upload personal photographs, biometric embeddings,
conversation recordings, database passwords or patient records.

Use consenting volunteers and fictional demonstration data only.
The initial AI model downloads require internet access.
Do not deploy the prototype publicly.


## Updated Enrollment Workflow

1. Start the application.
2. Open http://localhost:3000/demo.
3. Click Add Person.
4. Register a new person or select an existing person.
5. Upload consented reference photographs.
6. Save Person.
7. Return to the camera and start recognition.

Facial embeddings are stored locally in PostgreSQL.
No manual reference folders are required.

