# Glossary

Canonical domain terminology for Piggybudget. Use these terms consistently across discussions, specifications, documentation, and code.

## Core Finance Entities

- **Account**: A financial container holding a balance (such as checking, savings, cash, or credit card). Has an opening balance, optional alert threshold, and optional default flag.
- **Transaction**: A recorded movement of money on an Account (`expense`, `income`, or `transfer`). Transactions are the single source of truth for account balances. Can be a draft, cleared, reconciled, split, or linked to a Budget, Asset, Goal, or Receivable.
- **Split Transaction**: A child breakdown of a parent Transaction allowing one ledger movement to be allocated across multiple Categories or Budgets without double-counting the account balance.
- **Recurring Transaction**: A scheduled rule (`daily`, `weekly`, `monthly`, `yearly`) that generates or tracks repeating Transactions on a cadence.
- **Category**: A label describing what a Transaction is for (for example, Groceries or Rent). Transactions can have a Category without belonging to a Budget.
- **Budget**: A spending plan for a Category over a period, with either a fixed spending limit or an unlimited flag.
  - **Monthly Recurring Budget**: A Budget that repeats every month on a configurable renewal day (day of the month) with a monthly limit and optional rollover/surplus/deficit policies, rather than ending after a single fixed date range.
  - **Spend Pace**: The daily spending allowance remaining in the active budget period, along with a status (`On track`, `Above pace`, `Over limit`, `Starts later`, `Within limit`).
  - **Rollover Policy**: Rules defining how a Budget's end-of-month surplus (`surplusAction` / `surplusTarget`) or deficit (`deficitAction` / `deficitSource`) carries into the next month or another target.
- **Checkpoint**: A user-recorded known balance for an Account on a specific date, used to verify ledger accuracy.
- **Asset**: A tracked holding of value (property, investment, vehicle, etc.) contributing to net worth without altering Account balances. Assets can be organized into **Asset Groups** with **Asset Positions** and historical **Asset Valuations**.
- **Goal**: A savings target with a target amount, status, and **Goal Contributions** (one-off or recurring).
- **Receivable**: Money owed to the user by someone else, tracked with optional reminders and **Settlements**.

## Workspace & Reporting

- **Dashboard**: The home overview (`/`) showing summary metrics, a configurable diagram, recent transactions, and the **Budget Snapshot**.
- **Diagram**: A visual chart or graph of finance data (such as Money in/out, Spending by category, Income vs expenses, Account balances, or Net worth over time).
- **Budget Snapshot**: The compact summary of active Budgets shown on the Dashboard.
