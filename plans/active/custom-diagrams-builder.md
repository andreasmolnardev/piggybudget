---
title: Custom Diagrams & Diagram Create Screen
status: in-progress
created: 2026-11-28
updated: 2026-12-01
draft_completed: true
implementation_approved: true
---

# Custom Diagrams & Diagram Create Screen

## TL;DR

Add a dedicated Diagram Create/Edit modal/drawer launched from the Dashboard diagram card, backed by a new owner-scoped PocketBase `diagrams` collection. Users can configure custom Diagrams across 4 chart families (Category spending breakdown, Category spending over time, Cash flow / income vs expenses, Net worth / account balances over time) with category, account, and custom date-range filters, and select them from the Dashboard diagram switcher.

## Problem Statement

Today the Dashboard exposes 5 hardcoded Diagrams (`cash-flow`, `spending-category`, `income-expenses`, `account-balances`, `net-worth-history`) with only a coarse preset period dropdown and no category/account filtering or custom date range. Users cannot easily build or save focused views of category spending over custom time ranges.

## Goal

Let users create, edit, delete, and view saved custom Diagrams from the Dashboard without adding a new top-level sidebar route, synced across devices via PocketBase.

## Requirements

1. **Dedicated Diagram Create/Edit Screen (Modal/Drawer)**:
   - Launched directly from the Dashboard diagram card (e.g., `+ New diagram` / `Edit diagram` action).
   - Supports live preview of the configured Diagram while editing.
   - Fields:
     - `title` (required)
     - `chartType`:
       - `category-breakdown` (bar/donut, filterable by categories, accounts, date range)
       - `category-trend` (monthly trend line / stacked bar for selected categories over time)
       - `cash-flow` (income vs expenses / money in-out with category and account filters)
       - `net-worth` (net worth / account balances over time, filterable by accounts)
     - `dateMode`: preset (`this-month`, `last-month`, `this-week`, `last-7-days`, `last-30-days`, `last-3-months`, `last-6-months`) OR `custom` (`startDate`, `endDate`).
     - `categories`: optional multi-select list of Categories (empty = all categories).
     - `accounts`: optional multi-select list of Accounts (empty = all accounts).
2. **Server-Backed Persistence**:
   - New additive PocketBase migration creating owner-scoped `diagrams` collection.
   - Protected CRUD endpoints under `/api/finance/diagrams` with ownership validation.
   - Regenerate OpenAPI spec and web client (`pnpm generate`).
3. **Dashboard Integration**:
   - Saved custom Diagrams appear alongside the 5 built-in Diagrams in the Dashboard diagram selector.
   - Selecting a custom Diagram renders it using its saved configuration (chart type, filters, and date range), with quick Edit / Delete actions.
   - Built-in Diagrams remain available and unchanged as defaults.

## Non-Goals

- No new top-level sidebar route (`/diagrams`).
- No multi-diagram Dashboard grid/layout builder in v1 (one active diagram card at a time).
- No sharing/exporting diagrams as public links or PDFs in v1.

## User Stories

- As a user, I can open the Diagram Create modal from the Dashboard, pick "Category spending breakdown", select specific categories (e.g., Groceries, Dining) and a custom date range, preview it live, and save it.
- As a user, I can create a "Category spending over time" diagram to compare monthly spending across selected categories.
- As a user, I can switch between built-in and saved custom Diagrams on the Dashboard on any device.
- As a user, I can edit or delete a saved custom Diagram.

## Implementation Decisions

- **Persistence**: Additive PocketBase migration (`diagrams` collection) with `owner`, `title`, `chart_type`, `date_mode`, `preset_period`, `start_date`, `end_date`, `categories` (JSON array), `accounts` (JSON array), `sort_order`.
- **API**: Owner-scoped `/api/finance/diagrams` CRUD routes following existing `apps/server/internal/app/finance.go` patterns; OpenAPI + client regenerated via `pnpm generate`.
- **State**: Loaded via `apps/web/src/components/budgeting/data.ts` and TanStack Query (`query.ts`); last selected diagram ID (built-in or custom) remembered in `localStorage`.
- **References**: See [`GLOSSARY.md`](../../GLOSSARY.md), [`ARCHITECTURE.md`](../../ARCHITECTURE.md), and [`DESIGN.md`](../../DESIGN.md).

## Design Decisions

- Modal/drawer uses existing shadcn/ui `Dialog` / `Sheet` primitives and semantic tokens from [`DESIGN.md`](../../DESIGN.md).
- No decorative uppercase eyebrow/kicker text above headings.
- Live preview panel updates immediately as chart type, categories, accounts, or custom dates change.
- Custom date pickers validate `startDate <= endDate` with clear inline feedback.

## Testing Decisions

- **Backend (Go)**: Integration tests for `/api/finance/diagrams` CRUD, validation (invalid chart type, invalid custom date range), and cross-user isolation.
- **Frontend (Vitest)**: Unit tests for category/account/custom-date filtering and aggregation helpers (especially `category-breakdown` and `category-trend` with split transactions and drafts excluded).
- **Build & Lint**: `pnpm check` and `go test ./...` must pass.

## Implementation Slices

1. **Slice 1 — Persistence & API**: Additive PocketBase migration for `diagrams`, `/api/finance/diagrams` CRUD routes + ownership/validation tests, `pnpm generate`.
2. **Slice 2 — Pure Aggregation & Filter Helpers**: Shared client helpers for custom date ranges, category/account filtering, `category-breakdown`, and `category-trend` series with unit tests.
3. **Slice 3 — Diagram Create/Edit Modal + Dashboard Integration**: Modal/drawer UI with live preview, custom date range, category/account multi-select, and Dashboard selector integration (create/edit/delete/select).

## Acceptance Criteria

- [ ] Additive migration creates `diagrams` collection without modifying existing migrations.
- [ ] `/api/finance/diagrams` supports create, list, update, delete with owner scoping and validation tests.
- [ ] OpenAPI spec and `apps/web/src/api/generated` regenerated cleanly.
- [ ] Dashboard diagram card launches the Diagram Create/Edit modal/drawer (no new sidebar route).
- [ ] All 4 chart types (`category-breakdown`, `category-trend`, `cash-flow`, `net-worth`) work with category/account filters and custom date ranges.
- [ ] Saved diagrams persist across reloads/devices and can be edited or deleted.
- [ ] `pnpm check` and `go test ./...` pass.

## Progress

- [x] Slice 1 — Persistence & API (`diagrams` collection migration, `/api/finance/diagrams` CRUD, Go tests, `pnpm generate`)
- [x] Slice 2 — Pure Aggregation & Filter Helpers (`diagrams.ts` + `diagrams.test.ts`)
- [x] Slice 3 — Diagram Create/Edit Modal + Dashboard Integration

## Delivery

- Implemented and verified (`go test ./...`, `pnpm check`); PR opened for review.
