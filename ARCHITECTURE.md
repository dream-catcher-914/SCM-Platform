# Architecture

This document describes how **SCM Platform** is built: the overall shape of the system, the rules modules must follow, and the key design decisions behind inventory, orders and events. For what is being built and in which order, see [ROADMAP.md](ROADMAP.md).

---

## 1. Overview

SCM Platform is a **modular monolith**:

- **One deployable backend** (FastAPI) and **one database** (PostgreSQL), which keeps transactions simple and consistent.
- **Strict internal boundaries**: the backend is split into business modules, each owning its own tables, services and endpoints.
- **A React single-page app** that talks to the backend only through its REST API.
- **A worker process**, from the same codebase, that runs background jobs and delivers events.

Microservices are deliberately avoided. Inventory, orders and fulfillment need strong consistency, and one PostgreSQL transaction delivers that far more simply than distributed coordination. Module boundaries are kept strict so a module could be extracted later if there were a real reason to.

```mermaid
flowchart LR
    U[Browser<br/>React SPA] -->|HTTPS / JSON| API[FastAPI app]
    API --> DB[(PostgreSQL + PostGIS)]
    W[Worker<br/>jobs + outbox dispatcher] --> DB
    W -->|webhooks| EXT[Customer systems]
    W -->|adapters| CAR[Carrier / geocoding / email APIs]
    CAR -->|tracking webhooks| API
```

---

## 2. Technology stack

| Layer | Choice |
|---|---|
| Backend language | Python 3.12+ |
| Web framework | FastAPI |
| Data access | SQLAlchemy 2.0 (async) with asyncpg |
| Validation / schemas | Pydantic v2 |
| Migrations | Alembic |
| Database | PostgreSQL 16+ with PostGIS |
| Background work | PostgreSQL-backed job queue and outbox (no Redis or Celery) |
| Optimization | Google OR-Tools (route planning) |
| Backend tooling | uv, ruff, mypy, pytest, Hypothesis, import-linter |
| Frontend | React, TypeScript, Vite |
| Frontend data | TanStack Query, generated OpenAPI client |
| Frontend UI | Tailwind CSS, shadcn/ui, TanStack Table, React Hook Form + Zod |
| Maps | MapLibre GL |
| Frontend testing | Vitest, Testing Library, Playwright |
| Local environment | Docker Compose |
| CI | GitHub Actions |

---

## 3. Repository layout

```
.
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app factory, router registration
│   │   ├── worker.py            # worker entry point (jobs + outbox dispatcher)
│   │   ├── core/                # config, db session, security, errors, pagination
│   │   ├── platform/            # shared layer used by every module
│   │   │   ├── identity/        # users, organizations, memberships, auth
│   │   │   ├── access/          # roles, permissions, require_permission
│   │   │   ├── audit/
│   │   │   ├── events/          # outbox, dispatcher, handler registry
│   │   │   ├── jobs/            # job queue, scheduler
│   │   │   └── notifications/
│   │   └── modules/             # the 15 business modules
│   │       ├── catalog/
│   │       ├── locations/
│   │       ├── inventory/
│   │       ├── suppliers/
│   │       ├── purchasing/
│   │       ├── receiving/
│   │       ├── customers/
│   │       ├── sales/
│   │       ├── fulfillment/
│   │       ├── shipping/
│   │       ├── tracking/
│   │       ├── transfers/
│   │       ├── returns/
│   │       ├── fleet/
│   │       └── replenishment/
│   ├── migrations/              # Alembic
│   ├── tests/                   # mirrors app/ structure
│   └── pyproject.toml
├── frontend/
│   └── src/
│       ├── app/                 # router, providers, layout
│       ├── shared/              # UI kit, API client, hooks, utils
│       └── features/            # one folder per business module
├── docs/
│   └── adr/                     # architecture decision records
├── docker-compose.yml
├── ROADMAP.md
└── ARCHITECTURE.md
```

---

## 4. Backend modules

### 4.1 Anatomy of a module

Every module has the same structure:

```
modules/sales/
├── public.py        # the ONLY file other modules may import
├── models.py        # SQLAlchemy models (tables in the "sales" schema)
├── schemas.py       # Pydantic request/response models
├── service.py       # business rules and use cases
├── state.py         # state machine definitions
├── router.py        # FastAPI endpoints (thin: validate → call service → respond)
├── events.py        # domain events this module publishes
├── handlers.py      # reactions to other modules' events
└── permissions.py   # permission strings this module defines
```

Layering inside a module: `router → service → models`. Routers contain no business logic, and services never import FastAPI.

### 4.2 Boundary rules

1. A module **owns its schema**. Only that module reads or writes its tables.
2. Other modules interact with it only through `public.py`: service functions, read-only DTOs and event types.
3. No SQLAlchemy relationships across modules. Cross-module references are stored as IDs.
4. Foreign key constraints across schemas are allowed **only in the direction of the dependency graph** below, because referential integrity is worth keeping inside one database.
5. Modules never import another module's `models`, `service` or `router` directly.
6. These rules are enforced in CI with **import-linter** contracts.

### 4.3 Dependency graph

An arrow means "depends on". Cycles are not allowed. When a lower module needs to react to a higher one, it does so through events.

```mermaid
flowchart TD
    subgraph Core
        catalog[1 Catalog]
        locations[2 Locations]
        inventory[3 Inventory]
    end
    subgraph Partners
        suppliers[4 Suppliers]
        customers[7 Customers]
    end
    subgraph Inbound
        purchasing[5 Purchasing]
        receiving[6 Receiving]
    end
    subgraph Outbound
        sales[8 Sales]
        fulfillment[9 Fulfillment]
        shipping[10 Shipping]
        tracking[11 Tracking]
    end
    subgraph Flows
        transfers[12 Transfers]
        returns[13 Returns]
    end
    subgraph Planning
        fleet[14 Fleet & Routes]
        replenishment[15 Replenishment]
    end

    inventory --> catalog
    inventory --> locations
    suppliers --> catalog
    purchasing --> suppliers
    receiving --> purchasing
    receiving --> inventory
    sales --> customers
    sales --> inventory
    fulfillment --> sales
    shipping --> fulfillment
    tracking --> shipping
    transfers --> inventory
    transfers --> shipping
    returns --> sales
    returns --> inventory
    fleet --> shipping
    fleet --> locations
    replenishment --> inventory
    replenishment --> purchasing
```

The platform layer (identity, access, audit, events, jobs, notifications) sits below everything and may be used by any module. It never imports from `modules/`.

### 4.4 Calls versus events

| Need | Mechanism | Example |
|---|---|---|
| Must succeed or fail **together** | Direct call to the other module's `public.py`, in the **same database transaction** | Confirming an order calls `inventory.reserve(...)`; if reservation fails, the order is not confirmed |
| A **reaction** that can happen later | Domain event via the outbox, handled asynchronously | `receiving.ReceiptPosted` → sales retries backorder reservation |
| Lower module must notify a higher one | Always an event (never an upward import) | `inventory.StockAvailable` → sales and replenishment react |

---

## 5. Data architecture

### 5.1 Conventions

- **One PostgreSQL schema per module** (`catalog`, `inventory`, `sales`, …) and `platform` for the shared layer.
- **Primary keys:** UUIDv7 (time-ordered, index-friendly, safe to expose).
- **Every tenant-owned table** has `org_id`, `created_at`, `updated_at`, `created_by`.
- **Quantities:** `NUMERIC(18,4)` in the SKU's base unit of measure. Floats are never used for quantities or money.
- **Money:** `NUMERIC(18,4)` plus an ISO 4217 currency code.
- **Timestamps:** `TIMESTAMPTZ`, stored in UTC.
- **Status columns:** text values validated by a `CHECK` constraint, with transitions enforced in code (see 6.3).
- **Editable documents** (orders, POs) carry a `version` column for optimistic concurrency.
- **Geography:** PostGIS `geography(Point, 4326)` for warehouses, addresses and stops.

### 5.2 Migrations

- A single Alembic environment manages all schemas (`include_schemas=True`).
- Each migration file is prefixed with the module it belongs to.
- Migrations must be reversible and run in CI against an empty database.

---

## 6. Key designs

### 6.1 Inventory as a ledger

Stock is never edited directly. Every change is an **immutable movement**, and balances are a projection of those movements.

```
inventory.stock_movements      -- append-only, never updated or deleted
  id, org_id, sku_id, bin_id, lot_id,
  quantity          -- signed delta in base UoM (+ in, − out)
  movement_type     -- receipt, pick, adjustment, transfer_out, transfer_in, return, scrap, …
  source_type, source_id   -- the document that caused it (receipt, shipment, count, …)
  occurred_at, created_by

inventory.bin_balances         -- on-hand per SKU / bin / lot
  sku_id, bin_id, lot_id, on_hand     CHECK (on_hand >= 0)

inventory.warehouse_balances   -- totals per SKU / warehouse
  sku_id, warehouse_id, on_hand, reserved
  CHECK (reserved >= 0 AND reserved <= on_hand)

inventory.reservations
  id, sku_id, warehouse_id, quantity, source_type, source_id, status
```

- The movement and the balance updates are written in **one transaction**, so they cannot disagree.
- `available = on_hand − reserved`, computed at warehouse level.
- Corrections are new movements (an adjustment), never edits to old rows.
- A scheduled **reconciliation job** rebuilds balances from the ledger and reports any drift.
- Property-based tests (Hypothesis) generate random movement sequences and check the invariants.

### 6.2 Reservation under concurrency

Reserving stock is the most contention-heavy operation in the system:

1. Sort the requested lines by `(warehouse_id, sku_id)`, a fixed order that prevents deadlocks.
2. `SELECT … FROM inventory.warehouse_balances … FOR UPDATE` to lock those rows.
3. For each line, check `on_hand − reserved >= requested`.
4. Insert reservations and increment `reserved`. If any line cannot be fully reserved, apply the backorder policy (partial reservation or none).
5. Commit. Database `CHECK` constraints act as a final safety net.

Reservation happens at **warehouse level**. Specific bins and lots are allocated later, at picking time (FEFO for lot-tracked items: first expiry, first out).

An integration test runs many concurrent reservation requests against the last units of a SKU and asserts that stock is never oversold.

### 6.3 State machines

Documents with a lifecycle (sales orders, purchase orders, receipts, shipments, transfers, returns, routes) use an explicit state machine defined in the module's `state.py`:

- Transitions are declared as data: from-state, action, to-state and an optional guard.
- An invalid transition returns **409 Conflict**.
- Every transition writes a row to `<entity>_status_history` (from, to, actor, reason, timestamp) and publishes a domain event.

Example, the sales order:

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> confirmed: confirm
    confirmed --> reserved: reserve (all lines)
    confirmed --> backordered: reserve (partial / none)
    backordered --> reserved: stock arrives
    confirmed --> on_hold: credit check fails
    on_hold --> confirmed: release
    reserved --> picking: wave released
    picking --> packed: pack
    packed --> shipped: ship
    shipped --> delivered: carrier confirms
    draft --> cancelled: cancel
    confirmed --> cancelled: cancel
    backordered --> cancelled: cancel
    reserved --> cancelled: cancel (releases stock)
    delivered --> [*]
    cancelled --> [*]
```

### 6.4 Domain events and the transactional outbox

- A service that changes state writes its domain event to `platform.outbox_events` **in the same transaction** as the change. An event is therefore never lost and never published for a change that rolled back.
- The worker's dispatcher claims unpublished events with `FOR UPDATE SKIP LOCKED`, runs the registered handlers, and enqueues outbound webhook deliveries.
- Delivery is **at least once**. Handlers must be idempotent; the `platform.processed_events` table, keyed by `(handler, event_id)`, prevents double processing.
- Event names are past tense and module-prefixed: `sales.OrderConfirmed`, `receiving.ReceiptPosted`, `inventory.StockAvailable`.
- Event payloads are versioned Pydantic models.

### 6.5 Background jobs

- Jobs live in `platform.jobs` and are claimed with `FOR UPDATE SKIP LOCKED`, so any number of workers can run safely.
- Each job has a type, payload, attempt count, `run_at` and last error. Failed jobs retry with exponential backoff, then move to a dead state for inspection.
- Scheduled jobs (forecasting, reconciliation, carrier polling, end-of-day manifests) are registered in code with cron expressions.
- Long-running work such as route optimization, CSV imports and label batches always runs as a job, never inside a request.

### 6.6 External integrations

Carriers, geocoding, email and similar services are accessed through **adapter interfaces** defined by the module that needs them:

- Each interface has a **mock adapter**, used in tests and demo mode, and one or more real adapters.
- Adapters are selected per organization through configuration.
- All outbound calls have timeouts and retries, and are logged.
- Inbound webhooks (for example carrier tracking) verify signatures and are processed idempotently.

---

## 7. Multi-tenancy and security

### 7.1 Tenancy

- Shared database with tenant data scoped by `org_id`.
- The current organization is resolved per request from the user's membership and placed in a request-scoped **tenant context**.
- Repository and query helpers apply `org_id` filters automatically. Tests check that one organization can never read another's data.
- PostgreSQL row-level security is planned as a second layer of protection (M7).

### 7.2 Authentication

- Passwords hashed with Argon2.
- Short-lived JWT access tokens and long-lived refresh tokens that **rotate on every use**. Refresh tokens are stored hashed, so they can be revoked and reuse can be detected.
- Public tracking pages use unguessable tokens, not authentication.

### 7.3 Authorization

- Permissions are strings named `<module>.<action>`, for example `inventory.adjust` or `purchasing.approve`.
- Roles are sets of permissions. The defaults are Owner, Admin, Warehouse Manager, Picker, Purchaser and Viewer, and organizations can define custom roles.
- Every endpoint declares its permission via `Depends(require_permission("..."))`. A test fails if an endpoint has none.
- The frontend hides actions the user cannot perform, but the backend is always the authority.

### 7.4 Audit

- Significant changes write to `platform.audit_log`: actor, organization, entity, action, before/after (JSONB), request ID and timestamp.
- Audit rows are append-only.

---

## 8. API conventions

- REST, JSON, versioned under `/api/v1/<module>/…`.
- **Errors:** RFC 9457 `application/problem+json`, with a stable machine-readable `code` field.
- **Pagination:** cursor-based (`?cursor=…&limit=…`), with `next_cursor` in responses.
- **Filtering and sorting:** explicit, whitelisted query parameters per endpoint.
- **Idempotency:** `POST` endpoints with side effects (orders, shipments, labels) accept an `Idempotency-Key` header; repeated requests return the original response.
- **Concurrency:** updates to editable documents must send the current `version`. A mismatch returns 409.
- **Actions** that are not simple field updates are explicit endpoints: `POST /sales/orders/{id}/confirm`, not `PATCH status`.
- The OpenAPI schema is the contract. The frontend's typed client is generated from it, and CI fails if the generated client is stale.

---

## 9. Frontend architecture

- **Feature folders:** `src/features/<module>/` contains that module's pages, components, hooks and API queries, mirroring the backend.
- **Shared layer:** `src/shared/` holds the UI kit (shadcn/ui components), layout, generated API client, auth and permission helpers.
- **Server state:** TanStack Query, with one query-key factory per feature. There is no global store for server data.
- **Forms:** React Hook Form with Zod schemas.
- **Tables:** TanStack Table with server-side pagination, sorting and filtering.
- **Routing:** React Router with lazy-loaded feature routes and permission guards.
- **Scanner screens** (picking, receiving, counting) are mobile-first and work with hardware barcode scanners in keyboard-wedge mode, as well as the camera.
- **Maps:** MapLibre GL for warehouses, routes and stops.

---

## 10. Testing strategy

| Level | Tooling | Covers |
|---|---|---|
| Unit | pytest | State machines, pricing, unit-of-measure conversion, putaway rules, forecasting math |
| Property-based | Hypothesis | Inventory ledger invariants |
| Integration | pytest + real PostgreSQL | Services, repositories, migrations, tenant isolation, permissions |
| Concurrency | pytest + asyncio | Reservations and job claiming under parallel load |
| API | httpx against the app | Request/response contracts, error formats |
| Frontend unit | Vitest + Testing Library | Components, hooks, forms |
| End-to-end | Playwright | Critical flows: order → pick → pack → ship; PO → receive → putaway |

Integration tests run against a real PostgreSQL with PostGIS, never SQLite, because the design depends on PostgreSQL behavior (locks, `SKIP LOCKED`, constraints, PostGIS).

---

## 11. Observability and operations

- Structured JSON logs that include request ID, organization ID and user ID.
- `/healthz` (process alive) and `/readyz` (database reachable, migrations current).
- Job and outbox metrics: queue depth, failures and oldest pending item, visible on an admin screen.
- OpenTelemetry tracing is planned for M7.
- All configuration comes from environment variables, validated at startup with pydantic-settings.
- Docker Compose services: `db` (PostgreSQL + PostGIS), `api`, `worker`, `web`.

---

## 12. Architecture decision records

Significant decisions are recorded in `docs/adr/NNNN-title.md`. The initial set:

| ADR | Decision |
|---|---|
| 0001 | Modular monolith instead of microservices |
| 0002 | Inventory as an append-only ledger with transactional balances |
| 0003 | One PostgreSQL schema per module |
| 0004 | PostgreSQL-backed job queue and transactional outbox instead of a message broker |
| 0005 | Warehouse-level reservation, bin/lot allocation at picking |
| 0006 | UUIDv7 primary keys |
| 0007 | OpenAPI-generated frontend client |

---

## 13. Adding a new module

1. Create `backend/app/modules/<name>/` with the standard files (section 4.1).
2. Add its schema and first Alembic migration.
3. Declare its permissions and add them to the default roles.
4. Expose only what other modules need through `public.py`.
5. Add its position to the dependency graph (4.3) and an import-linter contract.
6. Register its router in `main.py` and its event handlers in the handler registry.
7. Create `frontend/src/features/<name>/` and register its routes.
8. Add tests, seed data and a row in the ROADMAP module tracker.
