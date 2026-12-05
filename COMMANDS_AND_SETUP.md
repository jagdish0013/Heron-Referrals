# Heron Referrals — Startup & Commands Reference

A complete step-by-step reference for running, seeding, testing, backing up, and interacting with **Heron Referrals** both with **Docker Compose** and in **local development** (without Docker).

---

## 1. Prerequisites

- **Option A — Docker Setup (Recommended / Production-like)**:
  - Docker Engine 27+ & Docker Compose v2
- **Option B — Local Setup (Without Docker)**:
  - Node.js `>= 22.0.0` & npm `>= 10.0.0`
  - PostgreSQL `16` (running on `localhost:5432`, database `heron_referrals`)
  - Redis `7+` (running on `localhost:6379`)
  - MinIO S3 server (API on `:9000`, Console on `:9001`)
  - Mailpit (SMTP on `:1025`, Web UI on `:8025`)

---

## 2. Environment Configuration

Copy the sample environment file to `.env` in the **repository root** (`backend` and `frontend` both read from the single root `.env`):

```bash
# Linux / macOS / Git Bash
cp .env.example .env
```

```powershell
# Windows PowerShell
Copy-Item .env.example .env
```

Key defaults in [`.env.example`](.env.example):

- `PORT=4000`, `CORS_ORIGIN=http://localhost:5173`, `VITE_API_URL=http://localhost:4000`
- `DB_HOST=localhost`, `DB_PORT=5432`, `DB_NAME=heron_referrals`, `DB_TEST_NAME=heron_referrals_test`, `DB_USER=postgres`, `DB_PASSWORD=postgres`
- `REDIS_HOST=localhost`, `REDIS_PORT=6379`
- `MINIO_ENDPOINT=http://localhost:9000`, `MINIO_ACCESS_KEY=minioadmin`, `MINIO_SECRET_KEY=minioadmin`, `MINIO_BUCKET=heron-referrals`
- `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `MAILPIT_UI_PORT=8025`

_(Docker Compose automatically overrides container hostnames like `postgres`, `redis`, `minio`, `mailpit`, and `http://localhost` for Nginx.)_

---

## 3. Option A — Start Everything with Docker Compose

Run these commands in order from the repository root:

```bash
# 1. Create root .env
cp .env.example .env

# 2. Build and start postgres, redis, minio, mailpit, api-1, api-2, worker, frontend, and nginx
docker compose up --build -d

# 3. Run PostgreSQL database migrations (creates all tables & sequential BIGINT identity keys)
docker compose exec api-1 npx sequelize-cli db:migrate

# 4. Seed demo organisations, @yopmail.com users, patients, rules, and workflow referrals
docker compose exec api-1 npx sequelize-cli db:seed:all

# 5. (Optional) Load 200,000 synthetic referrals + triage assignments into heron-clinic
docker compose exec api-1 npm run seed:large
```

### Useful Docker Management Commands

```bash
# View container status
docker compose ps

# Follow live logs from API instances and background worker
docker compose logs -f api-1 api-2 worker

# Stop containers (keeps database/MinIO volumes)
docker compose down

# Stop containers AND delete persisted volumes (fresh reset)
docker compose down -v
```

### URLs When Running in Docker (`nginx` entry point on port `80`)

| Service               | URL                                                                             |
| --------------------- | ------------------------------------------------------------------------------- |
| Web App (UI)          | `http://localhost`                                                              |
| API Health (Liveness) | `http://localhost/health/live`                                                  |
| API Readiness         | `http://localhost/health/ready`                                                 |
| OpenAPI HTML Explorer | `http://localhost/api/docs`                                                     |
| OpenAPI JSON / YAML   | `http://localhost/api/v1/openapi.json` / `http://localhost/api/v1/openapi.yaml` |
| Mailpit Email Inbox   | `http://localhost:8025`                                                         |
| MinIO S3 Console      | `http://localhost:9001` (`minioadmin` / `minioadmin`)                           |

---

## 4. Option B — Start Locally Without Docker (Windows / Local Node.js)

### Step 1: Start Infrastructure Services

Ensure PostgreSQL 16 (`:5432`), Redis (`:6379`), MinIO (`:9000` / `:9001`), and Mailpit (`:1025` / `:8025`) are running locally.

```powershell
# Example Windows commands if installed locally:
# PostgreSQL 16 Windows Service: start via Services (postgresql-x64-16)

# Redis
redis-server --port 6379

# MinIO
$env:MINIO_ROOT_USER='minioadmin'; $env:MINIO_ROOT_PASSWORD='minioadmin'; minio server "C:\path\to\minio-data" --address ":9000" --console-address ":9001"

# Mailpit
mailpit --smtp 127.0.0.1:1025 --listen 127.0.0.1:8025
```

### Step 2: Install Dependencies, Migrate, and Seed

```bash
# Install root + workspace dependencies
npm install

# Run database migrations
npm --workspace=backend run db:migrate

# Run idempotent demo seeders
npm --workspace=backend run db:seed
```

### Step 3: Start API, Background Worker & Frontend (3 Separate Terminals)

```bash
# Terminal 1 — Backend Express + Socket.IO API (port 4000)
npm run dev:backend

# Terminal 2 — BullMQ Background Worker (PDF extraction, webhooks, emails, CSV exports)
npm --workspace=backend run worker:dev

# Terminal 3 — Frontend Vite Dev Server (port 5173)
npm run dev:frontend
```

### URLs When Running Locally

| Service               | URL                                  |
| --------------------- | ------------------------------------ |
| Web App (Vite UI)     | `http://localhost:5173`              |
| Backend API           | `http://localhost:4000`              |
| API Health (Ready)    | `http://localhost:4000/health/ready` |
| OpenAPI HTML Explorer | `http://localhost:4000/api/docs`     |
| Mailpit Web UI        | `http://localhost:8025`              |
| MinIO Console         | `http://localhost:9001`              |

---

## 5. Database Migrations, Seeding & Dump Commands

### Migrations & Seeders

```bash
# Apply all pending migrations
npm --workspace=backend run db:migrate

# Undo the last migration
npm --workspace=backend run db:migrate:undo

# Seed demo organisations, users, patients, rules, and sample states
npm --workspace=backend run db:seed

# Build TypeScript first, then load 200,000 synthetic referrals into heron-clinic
npm --workspace=backend run build
npm run seed:large

# Load a smaller synthetic batch (custom flags)
npm --workspace=backend run seed:large -- --count=1000 --batch=500
```

### Database Backup & Restore (`database-dump/`)

```bash
# Restore the included compressed dump (schema + seeded data + 200k dataset)
pg_restore --no-owner --no-privileges -h localhost -U postgres -d heron_referrals database-dump/heron_referrals.dump

# Or apply schema only
psql -h localhost -U postgres -d heron_referrals -f database-dump/heron_referrals_schema.sql

# Create a fresh custom-format backup yourself
pg_dump --no-owner --no-privileges -Fc -Z 9 -h localhost -U postgres -f database-dump/heron_referrals.dump heron_referrals
```

---

## 6. Testing, Linting, Typechecking & Build Commands

```bash
# Format all workspace files with Prettier
npm run format

# Check formatting without modifying files
npm run format:check

# Run ESLint across backend and frontend
npm run lint

# Auto-fix ESLint issues where possible
npm run lint:fix

# Run strict TypeScript typecheck (tsc --noEmit) across backend and frontend
npm run typecheck

# Compile backend (dist/) and bundle frontend (dist/)
npm run build

# Run all Vitest tests (backend requires PostgreSQL; frontend uses mocks)
npm run test

# Run full verification pipeline: lint + format:check + typecheck + build + test
npm run check
```

Workspace-specific test commands:

```bash
npm --workspace=backend run test
npm --workspace=frontend run test

# Run a single backend test file
npm --workspace=backend exec vitest run tests/pdfExtraction.test.ts
```

---

## 7. Production Start Commands (Compiled `dist/`)

```bash
npm run build
npm --workspace=backend run start
npm --workspace=backend run worker:start
```

---

## 8. Demo Login Credentials

### Organisation A — Heron Specialist Clinic (`heron-clinic`)

| Role        | Email                             | Password         |
| ----------- | --------------------------------- | ---------------- |
| Admin       | `admin.heron.a@yopmail.com`       | `HeronDemo!2026` |
| Clinician 1 | `clinician.heron.a@yopmail.com`   | `HeronDemo!2026` |
| Clinician 2 | `clinician2.heron.a@yopmail.com`  | `HeronDemo!2026` |
| Coordinator | `coordinator.heron.a@yopmail.com` | `HeronDemo!2026` |

### Organisation B — Bayside Medical Specialists (`bayside-medical`)

| Role        | Email                             | Password           |
| ----------- | --------------------------------- | ------------------ |
| Admin       | `admin.heron.b@yopmail.com`       | `BaysideDemo!2026` |
| Clinician   | `clinician.heron.b@yopmail.com`   | `BaysideDemo!2026` |
| Coordinator | `coordinator.heron.b@yopmail.com` | `BaysideDemo!2026` |

---

## 9. Quick API Verification Commands (`curl`)

_(Replace `http://localhost:4000` with `http://localhost` when running behind Docker Nginx.)_

```bash
# 1. Verify API readiness (PostgreSQL + Redis + MinIO)
curl http://localhost:4000/health/ready

# 2. Sign in as Org A Admin and save JWT access token
ADMIN_JWT=$(curl -s -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"organisationSlug":"heron-clinic","email":"admin.heron.a@yopmail.com","password":"HeronDemo!2026"}' \
  | grep -o '"accessToken":"[^"]*"' | cut -d'"' -f4)

# 3. Create a READ_WRITE API key (save the returned plaintextKey once)
curl -X POST http://localhost:4000/api/admin/api-keys \
  -H "Authorization: Bearer $ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d '{"name":"Partner System Key","permission":"READ_WRITE"}'

# 4. Call the Public API using the API key
curl -H "X-API-Key: <plaintextKey>" "http://localhost:4000/api/v1/referrals?limit=10"
```
