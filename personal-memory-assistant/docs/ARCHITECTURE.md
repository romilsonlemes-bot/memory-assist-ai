# Architecture

## Core principle

Identity matching and memory retrieval are separate security boundaries. A recognized face only establishes a candidate identity scope. The API still filters every record by the authenticated user's authorized assisted-user scope and returns only approved memories.

## Components

- **Vue 3 + Vite**: caregiver and assistance user interface.
- **Nginx**: serves the compiled Vue application and proxies `/api` and `/media` to Django.
- **Django REST Framework**: authorization, validation, CRUD APIs, audit logging, and recognition orchestration.
- **PostgreSQL 19**: durable relational data storage.
- **OpenCV YuNet + SFace**: optional prototype face detection and embedding generation.
- **Encrypted face descriptors**: SFace vectors are encrypted before being stored in PostgreSQL.

## Recognition decision

1. Detect exactly one face.
2. Produce an SFace descriptor.
3. Compare only against templates accessible to the selected assisted user.
4. Require both a minimum similarity score and a minimum margin over the next candidate.
5. Abstain if either condition fails.
6. After a confident match, return at most three approved memory cues, prioritizing caregiver-pinned records.

## Deliberately deferred

The project does not implement autonomous memory modification, ambient recording, clinical use, stranger-scale identification, or unrestricted agent behavior. Conversation summaries are represented as visit fields and remain subject to explicit caregiver review.
