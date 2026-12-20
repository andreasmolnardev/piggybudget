# Architecture

Concise overview of how Piggybudget currently works. For deeper platform notes, see [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md), [`docs/DATA-MODEL.md`](./docs/DATA-MODEL.md), and [`docs/API.md`](./docs/API.md).

## System Overview

Piggybudget is a single-binary personal finance application built on the Slopstack architecture:

- **Backend (`apps/server`)**: Go application (`github.com/piggybudget/piggybudget`) embedding PocketBase for SQLite persistence, authentication, authorization, and HTTP routing.
- **Frontend (`apps/web`)**: React + Vite + TypeScript SPA (`@piggybudget/web`) using TanStack Query, shadcn/ui primitives, and a generated OpenAPI client (`apps/web/src/api/generated`).

## Backend Structure (`apps/server`)

- **Entrypoint**: `apps/server/cmd/piggybudget` — starts the PocketBase server, runs migrations, exports OpenAPI (`openapi export`), and runs backup commands.
- **Core App (`apps/server/internal/app/`)**:
  - `finance.go`, `finance_schema.go`, `finance_alerts.go`: Protected `/api/finance/*` CRUD routes, ownership/link validation, account summaries, reconciliation checkpoints, and alerts.
  - `recurring_transactions.go`, `transaction_splits.go`, `transaction_attachments.go`, `asset_groups.go`, `asset_valuations.go`, `goal_recurring_contributions.go`, `obligations.go`: Domain-specific finance handlers.
  - `auth.go`, `sso_auth.go`, `guest_auth.go`, `app_passwords.go`, `authorization.go`, `ownership.go`: Auth, SSO, permissions, and owner-scoping.
  - `mcp_oauth_schema.go`, `mcp_oauth.go`, `mcp_server.go`: Built-in OAuth 2.1 authorization server (`/.well-known/*`, `/api/oauth/*`, `/oauth/authorize`) and scoped Streamable HTTP MCP endpoint (`/mcp`) with `read`/`write`/`delete` and per-account grants.
  - `openapi.go`: OpenAPI spec generation.
  - `backup_command.go`, `backup_encryption.go`: Scheduled backups and restore tooling.
- **Migrations (`apps/server/pb_migrations/`)**: Additive PocketBase Go migrations. Applied migrations are never modified; schema changes add a new migration file.

## Frontend Structure (`apps/web`)

- **Shell & Routing**: `apps/web/src/app.tsx`, `apps/web/src/router.tsx`, `apps/web/src/components/sidebar.tsx`.
  - Routes: `/` (Dashboard), `/transactions`, `/budgets`, `/assets`, `/goals`, `/settings`, `/auth/login`, `/auth/register`.
- **Finance Workspace (`apps/web/src/components/budgeting/`)**:
  - `data.ts`: Finance domain types and PocketBase / `/api/finance/*` data fetching and mapping.
  - `query.ts`: TanStack Query hooks and cache management.
  - `budgeting-dashboard.tsx`: Main workspace views (Dashboard, Transactions, Budgets, Assets, Goals, Diagrams, and modals).
  - `bulk-transaction-import.ts`, `transaction-category-input.tsx`: Specialized finance inputs/importers.
- **API Client (`apps/web/src/api/`)**: `client.ts`, `pocketbase.ts`, and auto-generated OpenAPI client under `apps/web/src/api/generated/` (never edit manually).

## Data Flow & Persistence

- PocketBase (SQLite, default path `pb_data`) stores all collections with owner-scoped access rules and indexes.
- Transactions are the source of truth for account balances; Budgets, Assets, Goals, and Receivables reference or annotate ledger records without maintaining a separate balance ledger.
- Configuration uses `PIGGYBUDGET_*` environment variables (with legacy `SLOPSTACK_*` fallback).

## Deployment

- Built as a Docker image (`Dockerfile`) and run via Docker Compose (`docker-compose.yml`, `docker-compose.dev.yaml`, `docker-compose.prod.yaml`).
- See [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) for deployment and backup/restore procedures.
