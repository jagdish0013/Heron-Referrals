# Heron Referrals — Project Explanation

A simple, clear guide to how **Heron Referrals** is structured and how a referral moves through the system from upload to completion.

---

## 1. What This Project Does

Specialist outpatient clinics receive patient referral letters as PDFs from family doctors. Managing these manually by email or spreadsheets creates delays, missed urgent cases, duplicate patient records, and privacy risks.

**Heron Referrals** solves this for multiple clinics running on one shared deployment (**multi-tenant**):

- Coordinators upload referral PDFs and let the system read patient and clinical details automatically.
- The system matches letters to existing patients (avoiding duplicate records) and tracks missing or low-confidence fields.
- Clinic Admins define ordered triage rules in the UI without changing code.
- Clinicians review assigned referrals, collaborate via private clinician-only triage notes, and accept, hold, or reject referrals.
- Coordinators book appointments with business-hour urgent deadline tracking, live updates across screens, and edit-conflict protection.
- External clinic software connects safely via API keys, OpenAPI endpoints, signed webhooks, and CSV exports.

---

## 2. How the System Fits Together

```text
Browser (React SPA) / Partner System
        │
        ▼
  Nginx Reverse Proxy (:80)
   ├── /            ──> Frontend (Vite / React)
   ├── /api/*       ──> api-1 & api-2 (Stateless Express APIs, round-robin)
   ├── /health/*    ──> api-1 & api-2 (Liveness & Readiness probes)
   └── /socket.io   ──> api-1 & api-2 (Sticky WebSocket + Redis Adapter)
                              │
        ┌─────────────────────┼─────────────────────┐
        ▼                     ▼                     ▼
  PostgreSQL 16             Redis 7               MinIO (S3)
 (Relational data,       (BullMQ queues,       (Uploaded PDFs,
  sessions, outbox,       rate limits,          generated CSV
  audit logs)             Socket.IO & presence) exports)
                              │
                              ▼
                      Background Worker
        (PDF extraction, webhooks, emails, CSV exports)
                              │
                              ▼
                     Mailpit (:1025 / :8025)
```

### Why It Scales Horizontally

- `api-1` and `api-2` store **zero session state in memory**.
- Refresh tokens, workflow versions, audit logs, webhook outbox rows, and email outbox rows live in **PostgreSQL 16**.
- BullMQ background queues, API key rate limits, Socket.IO room broadcasts, and active referral viewers ("presence") live in **Redis**.
- Files (PDF letters and large CSV exports) live in **MinIO** using `@aws-sdk/client-s3`.

---

## 3. Roles & Data Privacy

Every user belongs to exactly **one clinic (`organisationId`)** and has one role:

| Role            | Main Responsibilities                                                                                             | Visibility & Restrictions                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Coordinator** | Uploads referral PDFs, fixes extracted values, links/creates patients, submits for triage, and books appointments | Sees all referrals in their clinic; **never sees clinical triage notes** (`403`) |
| **Clinician**   | Reviews referrals assigned for triage, writes private triage notes, accepts/holds/rejects, and marks Seen         | Sees only referrals awaiting their triage or already triaged by them             |
| **Admin**       | Everything Coordinator + Clinician can do, plus users, clinic settings, triage rules, API keys, webhooks, reports | Full clinic administration; cannot self-triage a referral they submitted         |

- **Multi-Tenant Isolation**: Every database query filters by the authenticated `organisationId` (from the verified JWT or API key). Cross-organisation lookups return `404` without exposing data.
- **Sequential Numeric IDs**: Relational tables use sequential `BIGINT` identity IDs (`1, 2, 3, ...`), while external webhook delivery correlation headers keep random UUIDs (`delivery_uuid`).

---

## 4. End-to-End Referral Lifecycle

```text
  [PDF Upload]
       │
       ▼
   RECEIVED ──(Auto-Reject Rule)──► REJECTED (final)
       │                               ▲
  (Submit for Triage)                  │ (Clinician rejects)
       ▼                               │
  AWAITING_TRIAGE ─────────────────────┤
       │     ▲                         │
       │     │ (Coordinator updates    │
  (Hold)     │  & resubmits)           │
       ▼     │                         │
    ON_HOLD ─┘                         │
       │                               │
  (Required clinician acceptances met) ▼
    TRIAGED ───────────────────────► BOOKED ──► SEEN (final)
                                      │  ▲
                                      └──┘ (Can be rebooked)
```

1. **Upload & Storage (`RECEIVED`)**: Coordinator uploads a PDF (`<= 10 MB`, verified by `%PDF-` magic bytes) to MinIO; `receivedAt` is recorded at upload time and a BullMQ job is queued.
2. **Local PDF Extraction**: The worker runs `pdfjs-dist` locally (no external AI/API calls) to extract Patient Name, DOB, MRN/Hospital no., Referring Practice, Referring Doctor, Letter Date, Urgency, and a suggested Specialty—each with a confidence score (`0`–`1`) and support for manual corrections.
3. **Patient Matching**: Automatically suggests matching patients within the same clinic (by MRN first, otherwise normalized name + DOB) so `SURNAME, Given` formats like `DRAYCOTT, Imogen` match cleanly without creating duplicates.
4. **Triage Rules & Routing**: On submit, active rules run in priority order (`AND` / `OR` conditions on Urgency, Specialty, Referring Practice, or Patient Age at submission in the clinic's timezone). First match decides either `AUTO_REJECT` or `REQUIRE_ACCEPTANCES` (`1`–`3` approvers from `ALL_CLINICIANS`, `ALL_ADMINS`, or `NAMED_USERS`). Default fallback requires `1` Clinician at `NORMAL` priority.
5. **Urgent Business-Hour Deadlines**: Urgent referrals count clinic business hours (`Mon–Fri 08:00–18:00` in clinic timezone, `48h` default). Unbooked urgent referrals past their deadline display **OVERDUE**, trigger Admin email alerts, and flag late bookings (`bookedLate`).
6. **Booking & Completion (`BOOKED` → `SEEN`)**: Coordinators schedule or rebook appointments; Clinicians, Admins, or external partners (`READ_WRITE` API key) mark `SEEN` with an appointment reference.

---

## 5. Collaboration, Integrations & Reliability

- **Live Updates & Concurrency**: Socket.IO pushes live referral updates and active-viewer presence badges across API containers. Stale edits return `HTTP 409 REFERRAL_VERSION_CONFLICT` with a reload prompt so updates never silently overwrite each other.
- **Public API & OpenAPI**: Admins issue `READ_ONLY` or `READ_WRITE` API keys (SHA-256 hashed, shown once, Redis rate-limited with `429`). External systems list referrals via cursor pagination (`changedSince`), upload PDFs idempotently, and mark referrals `SEEN`. Spec lives in [docs/openapi.yaml](docs/openapi.yaml) and `/api/docs`.
- **Webhooks & Email Notifications**: Outbox-backed webhooks sign payloads with HMAC-SHA256 (`X-Heron-Signature`), block SSRF private/loopback targets, retry with backoff, and support manual retry from the UI. Mailpit captures assignment, hold/rejection, and overdue deadline emails.
- **Audit Logs & Reporting**: Immutable `audit_logs` record entity changes, API key actions, denied mutations, and every triage-note read (without storing note contents). Timezone-accurate SQL reports track monthly urgent performance, specialty counts, average days to book, and keyset-batched CSV exports (with spreadsheet formula sanitization).

---

## 6. Folder Structure

| Path                 | Purpose                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `backend/src/`       | Express routes, modules (auth, patients, referrals, rules, triage, webhooks, notifications, audit, reports, publicApi), worker, Socket.IO, Sequelize models/migrations/seeders |
| `backend/tests/`     | Automated integration & unit tests (Vitest + Supertest against PostgreSQL)                                                                                                     |
| `frontend/src/`      | React + TypeScript UI (dashboard, triage workspace, detail views, Admin console, real-time Socket.IO & React Query state)                                                      |
| `frontend/tests/`    | Frontend component & workflow tests (Vitest + React Testing Library)                                                                                                           |
| `docs/`              | OpenAPI 3.0.3 specification (`openapi.yaml`)                                                                                                                                   |
| `infra/nginx/`       | Nginx reverse proxy config routing UI, round-robin APIs, and sticky WebSockets                                                                                                 |
| `screenshots/`       | Captured UI screenshots of login, dashboard, sample PDF extraction, triage, Admin tools, health, and API docs                                                                  |
| `database-dump/`     | PostgreSQL 16 backup (`heron_referrals.dump` + `heron_referrals_schema.sql`)                                                                                                   |
| `docker-compose.yml` | Full multi-container production-style stack definition                                                                                                                         |
| `README.md`          | Setup, seed, 200k loader, demo logins, API key commands, test commands, and notes                                                                                              |
