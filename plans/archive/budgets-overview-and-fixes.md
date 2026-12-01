---
title: Budgets Overview, Monthly Navigation, Obligation Edits & Diagram Modal Fix
status: in-progress
created: 2026-12-01
updated: 2026-12-01
draft_completed: true
implementation_approved: true
---

# Budgets Overview, Monthly Navigation, Obligation Edits & Diagram Modal Fix

## TL;DR

Polish the Budgets workspace and fix two sharp edges on a new feature branch:
1. Show remaining amount before pace/status in each budget details row.
2. Always show Budgets as monthly: remove the period `<select>` and add `←` / `→` month stepper buttons next to the month input.
3. Clicking a budget replaces the right-side **Category spend** column with a **Budget overview** showing total budget breakdown (`base budget` + `carried over from last month`) and a sortable transaction list (`Newest first`, `Oldest first`, `Highest amount`, `Lowest amount`).
4. Allow editing metadata on obligation-linked transactions and allow amount edits when `newAmount >= totalLinkedObligations`.
5. Fix the transparent background on the new Diagram Create/Edit modal.

## Problem Statement

1. **Budget details row** shows daily pace and status (`$15/day available · On track` / `Within limit`) without showing the total remaining amount (`$120 left` / `$20 over`).
2. **Budgets period controls** expose a `Monthly / Quarterly / Yearly` `<select>`, whereas budgets are always viewed monthly and need quick previous/next month stepping.
3. **Budget drill-down** currently opens a third column next to **Category spend**, has no breakdown of base budget vs carryover, and cannot sort transactions.
4. **Obligation-linked transactions** cannot be edited in practice because backend `finance.go` rejects any `amount` change unconditionally even when the new amount still covers all linked obligations.
5. **Diagram Create/Edit modal** renders with a transparent background instead of an opaque card/dialog surface.

## Goal

Deliver a cleaner monthly Budgets workspace with an integrated Budget Overview panel, safe editing of obligation-linked transactions, and a solid-background Diagram modal.

## Requirements

1. **Budget Details Row**:
   - For limited budgets, display remaining amount before pace/status:
     - Under/at limit: `${formatMoney(remaining)} left · ${paceText}` (e.g., `$120.00 left · $15.00 available per day · On track` or `$120.00 left · Within limit`).
     - Over limit: `${formatMoney(overage)} over · ${paceText}` (e.g., `$20.00 over · Over limit`).
2. **Monthly-Only Budgets Header**:
   - Remove the `Monthly / Quarterly / Yearly` `<select>` from `BudgetsView`; always use monthly mode.
   - Add left (`←`) and right (`→`) arrow buttons next to the `<input type="month">` in the same control style to step one month backward or forward.
3. **Budget Overview Panel (Replaces Category Spend on Click)**:
   - When no budget is selected, the right column shows **Category spend** as before.
   - When a budget is clicked/selected, the right column switches to **Budget overview** for that budget (with a close button to return to Category spend):
     - **Top summary**: Total effective budget amount, broken down into **Base budget** and **Carried over from last month** (showing positive rollover or negative deficit clearly).
     - **Transaction list**: Every non-draft expense transaction in that budget's active cycle, with a sort dropdown:
       - `Newest first` (default)
       - `Oldest first`
       - `Highest amount`
       - `Lowest amount`
4. **Obligation-Linked Transaction Editing & Owed Amounts**:
   - Backend (`apps/server/internal/app/finance.go`, `apps/server/internal/app/obligations.go`):
     - Remove the cap blocking obligations / owed amounts from exceeding the source transaction value (`obligations.go:43,61`).
     - Continue blocking `type` and `account` changes on transactions linked to an obligation (when actually changed).
     - Allow `amount` and metadata (`payee`, `category`, `notes`, `date`, `budget`, `tags`, etc.) edits on obligation-linked transactions.
   - Frontend: Ensure setting how much people owe on a transaction is not capped by the transaction value (and `budgetedExpenseAmount` clamps cleanly at `>= 0`).
   - Add Go + Vitest tests covering metadata edits, amount edits, and owed amounts exceeding the transaction value.
5. **Diagram Create/Edit Modal Background**:
   - Fix the Diagram Create/Edit modal surface so it uses an opaque background matching other modals/cards (`DESIGN.md` semantic tokens, no transparency).

## Non-Goals

- Quarterly or yearly budget views (explicitly removed).
- Deleting transactions linked to an obligation (remains blocked to protect settlement history).

## User Stories

- As a user, I immediately see `$120 left` before `Within limit` / pace status on each budget row.
- As a user, I click `←` / `→` next to the month picker to move between months quickly.
- As a user, I click a budget to see its total (base + carryover) and sort its transactions by recency or amount in place of Category spend.
- As a user, I can edit metadata or increase/adjust the amount of an obligation-linked transaction as long as it still covers its linked obligations.
- As a user, I can read the Diagram Create/Edit modal clearly on a solid background.

## Implementation Decisions

- **Branch**: New feature branch off `feature/recurring-monthly-budgets` (or `main` once PR #6 merges — confirm base before starting).
- **Frontend**: Keep all changes in `apps/web/src/components/budgeting/` and `apps/web/src/styles.css`.
- **Backend**: Minimal targeted update in `apps/server/internal/app/finance.go` + tests in `apps/server/internal/app/finance_test.go`.
- **No separate worktrees**: Implement directly in the current checkout.

## Design Decisions

- Follow [`DESIGN.md`](../../DESIGN.md): opaque `card`/`background` surface on Diagram modal, semantic tokens, no decorative uppercase eyebrow/kicker text above headings.
- Month `←` / `→` buttons match `.budget-period-controls` / `.select-button` styling with clear `aria-label`s (`Previous month`, `Next month`).

## Testing Decisions

- **Backend (Go)**: Integration tests for editing obligation-linked transactions (metadata allowed, amount `>= linked total` allowed, amount `< linked total` rejected, type/account change still rejected).
- **Frontend (Vitest)**: Unit tests for month stepping (`YYYY-MM` +/- 1 across year boundaries), budget transaction sorting (`newest`, `oldest`, `highest`, `lowest`), and base + carryover breakdown.
- **Build & Lint**: `go test ./...` and `pnpm check` must pass.

## Implementation Slices

1. **Slice 1 — Backend Obligation Edit Rule + Tests**: Update `finance.go` obligation-linked transaction update check and add Go tests.
2. **Slice 2 — Budgets View Improvements**: Remaining amount in details row, monthly-only `←` / `→` stepper, and right-column Budget Overview (base + carryover + sortable transactions) + Vitest tests.
3. **Slice 3 — Diagram Modal Opaque Background**: Fix transparent background on the Diagram Create/Edit modal.

## Acceptance Criteria

- [ ] Budget details row shows remaining amount (`$X left` / `$X over`) before pace/status.
- [ ] Period `<select>` removed; `←` and `→` month stepper buttons work across year boundaries.
- [ ] Clicking a budget replaces Category spend with Budget Overview showing total = base + carryover and a sortable transaction list (`Newest first`, `Oldest first`, `Highest amount`, `Lowest amount`).
- [ ] Obligation-linked transactions allow metadata edits and amount edits `>= linked obligation total`, with Go tests.
- [ ] Diagram Create/Edit modal has an opaque background.
- [ ] `go test ./...` and `pnpm check` pass.

## Progress

- [x] Slice 1 — Backend Obligation Edit Rule + Tests (`finance.go`, `obligations.go`, `finance_test.go`)
- [x] Slice 2 — Budgets View Improvements (remaining amount, monthly `←`/`→` stepper, Budget Overview with base + carryover & sortable transactions, `data.ts`, `data.test.ts`)
- [x] Slice 3 — Diagram Modal Opaque Background (`styles.css`, `diagram-editor.tsx`)

## Delivery

- Implemented and verified (`pnpm check`, `go test ./...`); opening PR for `$full-send`.
