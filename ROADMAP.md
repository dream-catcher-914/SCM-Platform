# Roadmap

**SCM Platform** is an inventory, fulfillment and logistics system for small and mid-size warehouses and third-party logistics (3PL) operators. It covers products and stock, inbound and outbound orders, shipping and tracking, returns, delivery routes and replenishment planning.

The roadmap is organized into **milestones**. Milestones are ordered by dependency, not by date: each one builds on what the earlier ones deliver. A milestone is finished when its **exit criteria** are met, not when a deadline passes.

See [ARCHITECTURE.md](ARCHITECTURE.md) for how the system is built.

---

## Status legend

⬜ Not started · 🟨 In progress · ✅ Done

## Module tracker

The product has **15 business modules**, plus a shared platform layer that all of them use.

| # | Module | Area | Milestone | Status |
|---|---|---|---|---|
| — | Platform (identity, RBAC, audit, events, jobs, notifications) | Shared | M0 | ⬜ |
| 1 | Product Catalog | Core | M1 | ⬜ |
| 2 | Warehouses & Locations | Core | M1 | ⬜ |
| 3 | Inventory Ledger | Core | M1 | ⬜ |
| 4 | Suppliers | Partners | M3 | ⬜ |
| 5 | Purchasing | Inbound | M3 | ⬜ |
| 6 | Receiving & Putaway | Inbound | M3 | ⬜ |
| 7 | Customers | Partners | M2 | ⬜ |
| 8 | Sales Orders | Outbound | M2 | ⬜ |
| 9 | Fulfillment (Pick & Pack) | Outbound | M4 | ⬜ |
| 10 | Shipping & Carriers | Outbound | M4 | ⬜ |
| 11 | Shipment Tracking | Outbound | M4 | ⬜ |
| 12 | Warehouse Transfers | Stock flows | M5 | ⬜ |
| 13 | Returns (RMA) | Stock flows | M5 | ⬜ |
| 14 | Fleet & Route Planning | Planning | M6 | ⬜ |
| 15 | Replenishment & Forecasting | Planning | M6 | ⬜ |

Stretch modules (M7): Analytics, Inventory Valuation, 3PL Billing, Integration Hub.

---

## Definition of done (every module)

A module is **done** only when all of the following are true:

- [ ] Database tables are created by Alembic migrations in the module's own schema
- [ ] Business rules live in the module's service layer, not in routers or the UI
- [ ] REST endpoints are documented in OpenAPI, and every endpoint checks a permission
- [ ] Status changes go through the module's state machine and are recorded in a history table
- [ ] Changes that matter are written to the audit log, and domain events are published through the outbox
- [ ] Unit tests cover the business rules, and integration tests run against a real PostgreSQL
- [ ] Frontend screens exist for the main workflows (list, detail, create/edit, actions)
- [ ] Demo seed data covers the module
- [ ] The module's section in ARCHITECTURE.md is up to date

---

## M0 — Platform Foundation

**Goal:** a running, tested skeleton that every module plugs into.

**Deliverables**

- [ ] Repository layout (`backend/`, `frontend/`, `docs/`) and Docker Compose with PostgreSQL + PostGIS, API, worker and web
- [ ] CI pipeline: ruff, mypy, pytest, ESLint, TypeScript check, Vitest, production build
- [ ] Settings from environment variables, structured JSON logging, request IDs, `/healthz` and `/readyz`
- [ ] Alembic configured for one schema per module
- [ ] Identity: users, organizations, memberships, invitations, password reset
- [ ] Authentication: short-lived JWT access tokens and rotating refresh tokens stored hashed
- [ ] RBAC: roles, permission strings (`inventory.adjust`), a `require_permission` dependency, default roles
- [ ] Audit log: actor, action, entity, before/after values
- [ ] Transactional outbox and event dispatcher with idempotent handlers
- [ ] PostgreSQL job queue (`FOR UPDATE SKIP LOCKED`), worker process, retries with backoff, scheduled jobs
- [ ] Notifications: in-app and email (SMTP adapter)
- [ ] API conventions: problem+json errors, cursor pagination, `Idempotency-Key` support
- [ ] Frontend shell: login, layout, navigation, organization switcher, permission-aware menus
- [ ] Typed API client generated from the OpenAPI schema
- [ ] Seed script that creates a demo organization and users

**Exit criteria**

- `docker compose up` starts the full stack on a clean machine.
- A user can sign up, create an organization and invite a member with a role, and that role controls which endpoints the member can call.
- CI is green on `main`.

---

## M1 — Core Inventory

**Modules:** 1 Product Catalog · 2 Warehouses & Locations · 3 Inventory Ledger

**Goal:** know exactly what stock exists, where it is, and how it got there.

**Deliverables: Product Catalog**

- [ ] Products, variants (size, color, …) and categories
- [ ] Units of measure with conversions (each → case → pallet) and a base unit per SKU
- [ ] Multiple barcodes per SKU and per unit of measure
- [ ] Weight and dimensions for shipping
- [ ] CSV import with row-level validation report

**Deliverables: Warehouses & Locations**

- [ ] Warehouses with address and geo point
- [ ] Warehouse → zone → bin hierarchy, bin types (pick, bulk, staging, dock, quarantine)
- [ ] Bin capacity (weight / volume / units)
- [ ] Printable bin labels with barcodes (PDF)

**Deliverables: Inventory Ledger**

- [ ] Append-only stock movements, with balances maintained in the same transaction
- [ ] Manual adjustments with reason codes (permission required)
- [ ] Bin-to-bin moves
- [ ] Lot / batch and expiry date tracking
- [ ] Cycle counts: count tasks, variance review, approval posts the adjustment
- [ ] Stock views by SKU, warehouse, bin and lot, with full movement history
- [ ] Reconciliation job that rebuilds balances from the ledger and reports drift

**Exit criteria**

- On-hand quantity always equals the sum of movements, checked by property-based tests and the reconciliation job.
- Stock cannot go negative.
- Every movement can be traced to a user and a source document.

---

## M2 — Order to Reservation

**Modules:** 7 Customers · 8 Sales Orders

**Goal:** accept orders and reserve stock safely under concurrent load.

**Deliverables: Customers**

- [ ] Customer accounts and contacts
- [ ] Multiple shipping and billing addresses
- [ ] Credit limits and payment terms
- [ ] Customer-specific price lists

**Deliverables: Sales Orders**

- [ ] Orders with lines, prices, discounts, simple tax and totals
- [ ] Order state machine with full status history (see ARCHITECTURE.md)
- [ ] Stock reservation with row locking, so stock is never oversold
- [ ] Partial reservation and backorders
- [ ] Automatic reservation of backorders when stock arrives (event-driven)
- [ ] Credit limit check that puts orders on hold
- [ ] Cancellation releases reservations
- [ ] Idempotent order creation via `Idempotency-Key`
- [ ] Order timeline in the UI

**Exit criteria**

- An automated test fires many parallel orders at the last unit of a SKU, and exactly one of them reserves it.
- Cancelling an order always returns its reserved quantity to available stock.

---

## M3 — Inbound

**Modules:** 4 Suppliers · 5 Purchasing · 6 Receiving & Putaway

**Goal:** buy stock, receive it accurately and put it away in the right bins.

**Deliverables: Suppliers**

- [ ] Supplier profiles and contacts
- [ ] Supplier catalog: supplier part number, cost, minimum order quantity, lead time
- [ ] Supplier performance: on-time rate and fill rate, computed from receipts

**Deliverables: Purchasing**

- [ ] Purchase orders with lines and a state machine
- [ ] Approval workflow above a configurable amount
- [ ] Send PO to supplier as PDF / email
- [ ] Partial receipts, close and cancel

**Deliverables: Receiving & Putaway**

- [ ] Advance shipping notices (ASN) from suppliers
- [ ] Receiving against a PO or ASN, with barcode scanning
- [ ] Over-, under- and damaged-quantity handling
- [ ] Lot and expiry capture at receipt
- [ ] Putaway suggestions (fixed bin, same SKU, empty bin with capacity) and putaway tasks
- [ ] Posting a receipt creates stock movements and triggers backorder reservation

**Exit criteria**

- End to end: create PO → receive → put away → stock becomes available → a waiting backorder is reserved automatically.

---

## M4 — Outbound

**Modules:** 9 Fulfillment · 10 Shipping & Carriers · 11 Shipment Tracking

**Goal:** turn reserved orders into delivered parcels.

**Deliverables: Fulfillment**

- [ ] Pick waves grouped by carrier, priority or zone
- [ ] Pick lists with bins ordered by walking route
- [ ] Mobile-friendly picker screen with barcode scan verification
- [ ] Short-pick handling (re-reserve or backorder)
- [ ] Packing station: cartons, packed weight, packing slip

**Deliverables: Shipping & Carriers**

- [ ] Carrier and service configuration
- [ ] Carrier adapter interface, a mock carrier, and one real sandbox integration
- [ ] Rate shopping across carriers
- [ ] Label generation (PDF / ZPL)
- [ ] End-of-day manifests and recorded shipping cost

**Deliverables: Shipment Tracking**

- [ ] Tracking events from carrier webhooks or polling, mapped to normalized statuses
- [ ] Public tracking page via an unguessable token
- [ ] Outbound customer webhooks signed with HMAC, with retries and delivery logs
- [ ] Customer email notifications on key events

**Exit criteria**

- An order moves from reserved to delivered through the UI, with scan-verified picks, a generated label and recorded tracking events.

---

## M5 — Stock Flows

**Modules:** 12 Warehouse Transfers · 13 Returns (RMA)

**Goal:** move stock between sites and bring returned goods back correctly.

**Deliverables: Warehouse Transfers**

- [ ] Transfer orders between warehouses with ship and receive steps
- [ ] In-transit stock held in a virtual location
- [ ] Discrepancy handling on receipt

**Deliverables: Returns (RMA)**

- [ ] Return requests, approval and return labels
- [ ] Receiving returned items
- [ ] Inspection with disposition: restock, quarantine, refurbish or scrap
- [ ] Refund / credit signal to downstream systems (event)
- [ ] Return reason reporting

**Exit criteria**

- In-transit stock is visible and counted in totals.
- Restocked returns become available; scrapped items are recorded as write-off movements.

---

## M6 — Planning & Optimization

**Modules:** 14 Fleet & Route Planning · 15 Replenishment & Forecasting

**Goal:** plan deliveries and purchases instead of reacting to them.

**Deliverables: Fleet & Route Planning**

- [ ] Vehicles (weight / volume capacity), drivers and shifts
- [ ] Delivery runs built from shipments
- [ ] Route optimization (capacitated VRP with time windows, OR-Tools) as a background job
- [ ] Map view of warehouses, stops and routes (MapLibre + PostGIS)
- [ ] Driver view: stop list and proof of delivery (photo / signature)
- [ ] Geocoding through a provider adapter

**Deliverables: Replenishment & Forecasting**

- [ ] Demand history from shipped orders
- [ ] Forecasting: moving average first, then exponential smoothing
- [ ] Safety stock and reorder point per SKU and warehouse
- [ ] Replenishment suggestions that create draft purchase orders
- [ ] Low-stock alerts
- [ ] ABC analysis

**Exit criteria**

- Replenishment suggestions produce valid draft POs for the right suppliers.
- On a fixed test scenario, route plans respect vehicle capacity and time windows.

---

## M7 — Insights & Hardening (stretch)

**Goal:** make the system measurable, extensible and production-grade.

- [ ] Analytics dashboards: order cycle time, fill rate, on-time shipping, inventory turns, stock value
- [ ] Inventory valuation (FIFO and weighted average)
- [ ] 3PL billing: storage, handling and shipping charges per client
- [ ] Integration hub: API keys, webhook catalog, scheduled CSV imports
- [ ] PostgreSQL row-level security as a second layer of tenant isolation
- [ ] OpenTelemetry tracing and metrics
- [ ] Load testing, index review, partitioning of `stock_movements`
- [ ] Accessibility review and i18n

---

## Out of scope

To keep the product focused, these are **not** planned:

- General ledger and accounting
- HR and payroll
- E-commerce storefront
- Manufacturing (bill of materials, MRP)

---

## How the roadmap is run

- Each milestone is a GitHub milestone; each deliverable is an issue labelled `module:<name>`.
- Work happens on feature branches through pull requests, and `main` stays green.
- Significant design decisions are recorded as ADRs in `docs/adr/`.
- This file is updated whenever a deliverable or milestone changes status.
