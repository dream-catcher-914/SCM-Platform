# SCM Platform

An inventory, fulfillment and logistics system for small and mid-size warehouses: products and stock, inbound and outbound orders, shipping and tracking, returns, delivery routes and replenishment planning.

Built with **FastAPI**, **React** and **PostgreSQL + PostGIS**.

- [ROADMAP.md](ROADMAP.md): milestones and the 15 business modules
- [ARCHITECTURE.md](ARCHITECTURE.md): how the system is built
- [docs/adr/](docs/adr/): architecture decision records

> **Status:** early development (milestone M0, platform foundation).

## Repository layout

```
backend/     FastAPI API and background worker (Python 3.12)
frontend/    React + TypeScript single-page app (Vite)
docs/        Architecture decision records and other documentation
docker-compose.yml
```

## Running with Docker

Requirements: Docker with Docker Compose v2.24+.

```bash
cp .env.example .env      # optional: defaults work without it
docker compose up --build
```

| Service | URL | Notes |
|---|---|---|
| web | http://localhost:5173 | React dev server with hot reload |
| api | http://localhost:8000/api/docs | OpenAPI docs; `/healthz` for liveness |
| worker | — | Background worker (job queue arrives later in M0) |
| db | `localhost:5434` | PostgreSQL 17 + PostGIS 3.5, user/password `scm`/`scm` |

Source folders are mounted into the containers, so code changes reload automatically.

Useful commands:

```bash
docker compose logs -f api worker     # follow logs
docker compose exec db psql -U scm    # open a database shell
docker compose down                   # stop (keeps database data)
docker compose down -v                # stop and delete database data
```

## Running without Docker

Start only the database in Docker (`docker compose up db`), then:

**Backend** (requires [uv](https://docs.astral.sh/uv/)):

```bash
cd backend
uv sync
uv run uvicorn app.main:create_app --factory --reload
uv run python -m app.worker          # in a second terminal
uv run pytest
```

**Frontend** (requires Node.js 20.19+):

```bash
cd frontend
npm install
npm run dev
```

## Checks

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs on every pull request and on pushes to `main`. To run the same checks locally:

```bash
# backend
cd backend
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest

# frontend
cd frontend
npm run lint
npm run typecheck
npm test
npm run build
```

CI also builds the Docker Compose stack and checks that the API, the web proxy, PostGIS and the worker all come up.
