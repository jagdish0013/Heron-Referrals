# Heron Referrals

**Heron Referrals** is a multi-tenant B2B referral intake, triage, booking, and partner integration platform for specialist outpatient clinics.

---

## Architecture & Tech Stack

- **Backend**: Node.js 22, TypeScript, Express.js, Sequelize ORM, **PostgreSQL 16** (used with approval in place of MySQL 8), Redis 7 (`ioredis`, BullMQ, Socket.IO `@socket.io/redis-adapter`), `pdfjs-dist` (local PDF text extraction), `nodemailer`, `multer`, `@aws-sdk/client-s3`, `luxon`, `zod`, Pino.
- **Frontend**: React 18, TypeScript, Vite, React Router, TanStack React Query, Axios, Socket.IO Client.
- **Infrastructure**: Docker Compose v2 (`nginx`, `api-1`, `api-2`, `worker`, `frontend`, `postgres`, `redis`, `minio`, `mailpit`).

Nginx serves the built frontend and distributes `/api/*` and `/health/*` requests round-robin across stateless `api-1` and `api-2` containers (with sticky `ip_hash` routing for `/api/v1/socket.io/*` handshakes). Refresh sessions, workflow state, webhook outbox rows, and audit logs persist in PostgreSQL; queues, presence, API rate limiting, and Socket.IO pub/sub state run in Redis; PDFs and CSV exports are stored in S3-compatible MinIO via `@aws-sdk/client-s3`.

---

## Setup & Startup (Clean Ubuntu 24.04 + Docker Engine 27 / Compose v2)

Run these commands in order from the repository root:

```bash
cp .env.example .env
docker compose up --build -d
docker compose exec api-1 npx sequelize-cli db:migrate
docker compose exec api-1 npx sequelize-cli db:seed:all
```

To generate the **200,000-referral** test dataset in the first organisation (`heron-clinic`):

```bash
docker compose exec api-1 npm run seed:large
```

Re-running `seed:large` idempotently replaces previous `large-seed/%` synthetic records without removing the demo referrals or Organisation B data. Optional flags `--count=<N>` and `--batch=<N>` override defaults (`200000` records, `2500` batch size). Measured `seed:large` execution on PostgreSQL 16: `200,000` referrals and `28,572` triage assignments inserted into `heron-clinic` (`id: 1`) in **60.27s** (under the 10-minute target).

### Exposed Endpoints

- **Application UI & Load-Balanced Entry Point**: `http://localhost`
- **Liveness / Readiness Probes**: `http://localhost/health/live` and `http://localhost/health/ready`
- **API Docs (HTML)**: `http://localhost/api/docs`
- **OpenAPI Spec**: `http://localhost/api/v1/openapi.json` and `http://localhost/api/v1/openapi.yaml` (source: [`docs/openapi.yaml`](docs/openapi.yaml))
- **Mailpit Email UI**: `http://localhost:8025`
- **MinIO Console**: `http://localhost:9001` (`minioadmin` / `minioadmin`)

---

## Demo Accounts

`db:seed:all` creates two isolated clinics with users across every role (`ADMIN`, `CLINICIAN`, `COORDINATOR`):

### Organisation A — Heron Specialist Clinic (`heron-clinic`, `Australia/Sydney`)

| Role        | Email                             | Password         |
| ----------- | --------------------------------- | ---------------- |
| Admin       | `admin.heron.a@yopmail.com`       | `HeronDemo!2026` |
| Clinician 1 | `clinician.heron.a@yopmail.com`   | `HeronDemo!2026` |
| Clinician 2 | `clinician2.heron.a@yopmail.com`  | `HeronDemo!2026` |
| Coordinator | `coordinator.heron.a@yopmail.com` | `HeronDemo!2026` |

### Organisation B — Bayside Medical Specialists (`bayside-medical`, `Australia/Melbourne`)

| Role        | Email                             | Password           |
| ----------- | --------------------------------- | ------------------ |
| Admin       | `admin.heron.b@yopmail.com`       | `BaysideDemo!2026` |
| Clinician   | `clinician.heron.b@yopmail.com`   | `BaysideDemo!2026` |
| Coordinator | `coordinator.heron.b@yopmail.com` | `BaysideDemo!2026` |

---

## How to Get an API Key for Each Organisation

API keys (`READ_ONLY` or `READ_WRITE`, rate-limited per key at `PUBLIC_API_RATE_LIMIT_MAX` requests per window — default `120` requests / `60s`) are created by an Organisation **Admin** either in the UI under **API Keys** (`/admin/api-keys`) or via `POST /api/admin/api-keys`:

### Organisation A (`heron-clinic`)

```bash
ORG_A_JWT=$(curl -s -X POST http://localhost/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"organisationSlug":"heron-clinic","email":"admin.heron.a@yopmail.com","password":"HeronDemo!2026"}' \
  | grep -o '"accessToken":"[^"]*"' | cut -d'"' -f4)

curl -X POST http://localhost/api/admin/api-keys \
  -H "Authorization: Bearer $ORG_A_JWT" \
  -H "Content-Type: application/json" \
  -d '{"name":"Heron Partner Integration","permission":"READ_WRITE"}'
```

### Organisation B (`bayside-medical`)

```bash
ORG_B_JWT=$(curl -s -X POST http://localhost/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"organisationSlug":"bayside-medical","email":"admin.heron.b@yopmail.com","password":"BaysideDemo!2026"}' \
  | grep -o '"accessToken":"[^"]*"' | cut -d'"' -f4)

curl -X POST http://localhost/api/admin/api-keys \
  -H "Authorization: Bearer $ORG_B_JWT" \
  -H "Content-Type: application/json" \
  -d '{"name":"Bayside Partner Integration","permission":"READ_WRITE"}'
```

Copy the returned `plaintextKey` immediately (only its SHA-256 hash is stored), then authenticate partner calls with `X-API-Key: <plaintextKey>` or `Authorization: Bearer <plaintextKey>`.

---

## OpenAPI Documentation

- Interactive HTML Explorer: `http://localhost/api/docs`
- OpenAPI 3.0.3 JSON / YAML: `http://localhost/api/v1/openapi.json` and `http://localhost/api/v1/openapi.yaml`
- Repository specification file: [`docs/openapi.yaml`](docs/openapi.yaml)

---

## Running Tests

### With Node.js 22+ & PostgreSQL 16 (Local Workspace)

```bash
npm install
npm --workspace=backend run db:migrate
npm run check
```

Individual test suites:

```bash
npm --workspace=backend run test
npm --workspace=frontend run test
```

### On a Docker-Only Host (without host Node.js)

Run workspace checks using ephemeral Node 22 containers attached to the Compose PostgreSQL service (or `frontend` unit tests standalone):

```bash
docker run --rm --network heron-referrals_heron-network -v "$PWD":/repo -w /repo \
  -e DB_HOST=postgres -e DB_USER=postgres -e DB_PASSWORD=postgres -e DB_TEST_NAME=heron_referrals \
  node:22-alpine sh -c "npm ci && npm run check"
```

---

## Screenshots

End-to-end UI and sample PDF extraction verification screenshots are stored in [`screenshots/`](screenshots/).

---

## Notes

### 1. Database Selection (PostgreSQL 16)

- As approved, **PostgreSQL 16** replaces MySQL 8 using Sequelize ORM with sequential `BIGINT GENERATED BY DEFAULT AS IDENTITY` keys across all relational tables, composite/partial B-tree indexes (`referrals_org_overdue_idx`, `referrals_org_received_at_idx`, `referrals_org_updated_at_idx`), and timezone-aware SQL reporting (`AT TIME ZONE`).

### 2. PDF Extraction Coverage & Limitations

- Uses local `pdfjs-dist` parsing inside the worker/API containers with zero external API calls.
- Supports label variations (`Patient:`, `Name:`, `Re:`, `DOB:`, `Birth date:`, `MRN:`, `Hospital no.`, `Hospital number:`, `Urgency:`, `Priority:`), letterhead clinic/doctor/date lines without labels, surname-first formatting (`DRAYCOTT, Imogen`), `YYYY-MM-DD` / `DD/MM/YYYY` / `14 Jul 1955` / `26 Nov 2026` dates, sentence-level urgency cues (`please see urgently`), keyword-based specialty suggestions (`Cardiology`, `Dermatology`, `Orthopaedics`, `Neurology`, `Gastroenterology`, `Other`), bounded confidence scores (`0`–`1`), and manual coordinator corrections.
- **Left out**: OCR for scanned/image-only PDFs (these fail extraction safely with an explicit error so a coordinator can enter fields manually).

### 3. Prioritised Scope vs. Left Out

- **Prioritised & Implemented**:
  - Strict server-side multi-tenant isolation across JWTs, API keys, storage prefixes, WebSockets, exports, and audit logs.
  - Patient deduplication/matching, 7-state referral lifecycle (`RECEIVED` → `AWAITING_TRIAGE` → `ON_HOLD` / `REJECTED` / `TRIAGED` → `BOOKED` → `SEEN`), ordered `AND`/`OR` triage rule engine, self-triage prevention, and triage reassignment.
  - Strictly `ADMIN`/`CLINICIAN`-isolated `triage_notes` excluded from coordinators, Public API responses, webhooks, CSV exports, and audit-log payloads.
  - Business-hour urgent deadlines (`urgentDeadlineHours` in organisation timezone, Mon–Fri 08:00–18:00), late-booking flagging, optimistic concurrency locking (`409`), Socket.IO real-time updates + presence via Redis adapter, Public API with cursor pagination & Redis `429` rate limiting, SSRF-safe HMAC-SHA256 webhooks (plus delivery logs and manual retry), Mailpit notifications (per-tenant overdue sweep), audit logs, timezone reports, and keyset-batched CSV exports with formula sanitization.
- **Left Out**:
  - Public holiday calendars in urgent deadline calculation.
  - Admin processing-failures viewer, rule draft-preview UI, Prometheus metrics endpoint, and `@mention` comments from the optional stretch list.
  - Note on clean Ubuntu Docker runtime check: tested here locally against PostgreSQL 16, Redis, MinIO, and Mailpit on Windows (`docker compose` could not be executed locally because Docker Engine is not installed on this machine).
