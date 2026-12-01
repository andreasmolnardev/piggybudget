---
title: Monthly Recurring Budgets — Cycle Scoping, Spend Pace & Custom Renewal Day
status: in-progress
created: 2026-12-01
updated: 2026-12-01
draft_completed: true
implementation_approved: true
---

# Monthly Recurring Budgets — Cycle Scoping, Spend Pace & Custom Renewal Day

## TL;DR

Fix two broken behaviors for Monthly Recurring Budgets and add configurable monthly renewal days:
1. Scope Dashboard **Budget Snapshot** to each active budget's current cycle (with rollover carryover applied) instead of comparing all-time `spent` against a one-month `limit`.
2. Compute and display **Spend Pace** (monthly remaining daily spend) for open-ended Monthly Recurring Budgets on both the Dashboard and Budgets views.
3. Add an optional `renewal_day` (`1–31`, default `1`) to Monthly Recurring Budgets, clamping days `29–31` to the last day of shorter months.

## Problem Statement

1. **Dashboard Budget Snapshot** currently renders raw `data.budgets.slice(0, 4)`, which displays all-time `budget.spent` against a single month's `budget.limit` for Monthly Recurring Budgets. After the first month, recurring budgets always appear over budget. It also does not exclude archived budgets.
2. **Spend Pace** (`budgetSpendPace`) returns `null` whenever `budget.endDate` is unset. Because open-ended Monthly Recurring Budgets have no `endDate`, remaining daily spend is never shown for them.
3. **Fixed Calendar Month Only**: Monthly Recurring Budgets currently assume a calendar-month boundary (1st to last day of month) and cannot renew on a custom day of the month (e.g., payday on the 15th).

## Goal

Make Monthly Recurring Budgets accurate and consistent across the Dashboard and Budgets views: every view computes spent, effective limit (with rollover), and daily Spend Pace against the budget's true active cycle, with optional custom renewal day (`1–31`).

## Requirements

1. **Custom Renewal Day (`renewal_day`)**:
   - Additive PocketBase migration adding `renewal_day` (number, `1–31`, optional/default `1`) to `budgets`.
   - Server validation in `/api/finance/budgets`: when provided, `renewal_day` must be an integer `1..31`; defaults to `1` when omitted/0.
   - Regenerate OpenAPI spec and web client (`pnpm generate`).
   - Budget create/edit form exposes a Renewal Day (`1–31`) field when `recurringMonthly` is enabled (defaults to `1`).
2. **Cycle Boundary & Clamping Rules**:
   - For `renewalDay = 1`, cycle for month `YYYY-MM` is `YYYY-MM-01` through the last day of `YYYY-MM`.
   - For `renewalDay = D` (`2..31`), cycle starting in month `YYYY-MM` starts on `min(D, daysInMonth(YYYY-MM))` and ends the day before `min(D, daysInMonth(nextMonth))` (e.g., `D = 31` in Feb 2026 runs `2026-02-28` through `2026-03-30`).
   - Respect `budget.startDate` (if `startDate` falls mid-cycle, clip cycle start to `startDate`) and `budget.endDate` (if set and earlier than cycle end, clip cycle end to `endDate`).
   - For "current cycle" on a given `today` date: find the cycle whose `[start, end]` contains `today`.
3. **Dashboard Budget Snapshot**:
   - Exclude archived budgets.
   - Include budgets active on `today` (non-recurring budgets whose range covers `today`, and Monthly Recurring Budgets whose `startDate <= today` and `(!endDate || endDate >= today)`).
   - Compute `spent` from non-draft expense transactions within each budget's active cycle (respecting `budgetId` or case-insensitive `category` matching and `budgetedExpenseAmount`).
   - Apply rollover carryover adjustments for the active cycle.
   - Pass the effective cycle `[start, end]` into `budgetSpendPace` so remaining daily spend and pace status render for Monthly Recurring Budgets.
4. **Budgets Page & Spend Pace**:
   - When viewing a selected month (`YYYY-MM`), each Monthly Recurring Budget uses its cycle starting in `YYYY-MM` (e.g., `Nov 15 -> Dec 14`) for `spent`, rollover carryover, transaction drill-down, and `budgetSpendPace`.
   - `budgetSpendPace` accepts an explicit effective cycle range (or derives it for `recurringMonthly` budgets) so open-ended recurring budgets always show remaining daily spend (`availablePerDay` + status).

## Non-Goals

- Weekly, bi-weekly, or yearly recurring budgets (monthly only).
- Changing how non-recurring fixed-date budgets work.
- Rewriting applied PocketBase migrations.

## User Stories

- As a user on the Dashboard, I see my active Monthly Recurring Budgets with **this cycle's** spending against this cycle's limit (including carryover), not all-time spend.
- As a user, I see the remaining daily spend (`$X.XX available per day · On track`) for Monthly Recurring Budgets on both the Dashboard and Budgets views.
- As a user paid on the 15th, I can set a Monthly Recurring Budget's renewal day to `15` and see its cycle (`Nov 15 – Dec 14`) tracked accurately.

## Implementation Decisions

- **Persistence**: Additive PocketBase migration adding `renewal_day` to `budgets` in `apps/server/internal/app/finance_schema.go` and a new migration file in `apps/server/pb_migrations/`.
- **API**: Allow `renewal_day` in `apps/server/internal/app/finance.go` with `1..31` validation; run `pnpm generate`.
- **Shared Cycle Logic**: Extract pure, tested helpers in `apps/web/src/components/budgeting/` for:
  - `budgetCycleForMonth(budget, monthValue)`
  - `activeBudgetCycle(budget, today)`
  - `resolveBudgetForCycle(budget, transactions, allBudgets, cycle)` (computes cycle `spent`, carryover-adjusted `limit`, and effective `startDate`/`endDate` for `budgetSpendPace`)
- Reuse the same helper in both Dashboard **Budget Snapshot** and the **Budgets** page so they never drift.
- **References**: See [`GLOSSARY.md`](../../GLOSSARY.md), [`ARCHITECTURE.md`](../../ARCHITECTURE.md), and [`DESIGN.md`](../../DESIGN.md).

## Design Decisions

- Renewal Day input appears conditionally inside the Budget create/edit form only when "Repeats monthly" is checked, with concise helper text (e.g., "Day of month (1–31); shorter months use the last day").
- No decorative uppercase eyebrow or kicker text above headings.
- Show the active cycle date range subtly when `renewalDay !== 1` so users can immediately see e.g. `Nov 15 – Dec 14`.

## Testing Decisions

- **Backend (Go)**: Integration tests in `apps/server/internal/app/finance_test.go` for `renewal_day` persistence, default behavior, and invalid values (`< 1`, `> 31`).
- **Frontend (Vitest)**: Pure unit tests covering:
  - Cycle clamping for `renewalDay` 29/30/31 across Feb (leap & non-leap), 30-day, and 31-day months.
  - `activeBudgetCycle` before/on/after renewal day in a month.
  - Dashboard Budget Snapshot scoping: multi-month transactions only count current cycle against one-month limit, archived budgets excluded, carryover applied.
  - `budgetSpendPace` returning valid `availablePerDay` and status for open-ended Monthly Recurring Budgets.
- **Build & Lint**: `pnpm check` and `go test ./...` must pass.

## Implementation Slices

1. **Slice 1 — Backend Schema & API**: Additive PocketBase migration for `renewal_day`, validation in `finance.go`, Go tests, and `pnpm generate`.
2. **Slice 2 — Pure Cycle, Carryover & Spend Pace Helpers**: Extract and unit-test `budgetCycleForMonth`, `activeBudgetCycle`, `budgetSpendPace` (supporting open-ended recurring budgets), and cycle-aware carryover.
3. **Slice 3 — Dashboard, Budgets View & Form UI**: Wire shared cycle resolver into Dashboard Budget Snapshot and Budgets page; add Renewal Day input to Budget create/edit form.

## Acceptance Criteria

- [ ] Additive migration adds `renewal_day` to `budgets` without modifying existing migrations.
- [ ] Backend validates `renewal_day` (`1–31`, default `1`) and OpenAPI/web client are regenerated.
- [ ] Dashboard Budget Snapshot excludes archived budgets and shows current-cycle `spent`, carryover-adjusted `limit`, and daily **Spend Pace** for Monthly Recurring Budgets.
- [ ] Budgets page respects each Monthly Recurring Budget's `renewalDay` cycle for `spent`, carryover, transaction list, and **Spend Pace**.
- [ ] Clamping for days `29–31` in shorter months is covered by unit tests.
- [ ] `pnpm check` and `go test ./...` pass.

## Progress

- [x] Slice 1 — Backend Schema & API (`renewal_day` migration, validation, Go tests, `pnpm generate`)
- [x] Slice 2 — Pure Cycle, Carryover & Spend Pace Helpers (`data.ts` + `data.test.ts`)
- [x] Slice 3 — Dashboard, Budgets View & Form UI

## Delivery

- Implemented and verified (`go test ./...`, `pnpm check`); PR opened for review.
