import { activeBudgetCycle, budgetCycleForMonth, budgetSpendPace, budgetTransactionFilterForMonth, checkpointGaps, checkpointsForTransactionPage, resolveBudgetForCycle, shiftMonthValue, sortBudgetTransactions } from './data';
import { describe, expect, it } from 'vitest';
import {
  budgetNameForId,
  budgetCarryoverAdjustments,
  categorySpendForRange,
  formatTransactionGroupDate,
  historyDatesForDisplay,
  transactionEditId,
  type Budget,
  type Checkpoint,
  type Transaction,
} from './data';

describe('budgetNameForId', () => {
  const budgets = [{ id: 'budget-id', category: 'Groceries' }] as Budget[];

  it('resolves the display name from a budget ID', () => {
    expect(budgetNameForId(budgets, 'budget-id')).toBe('Groceries');
  });

  it('returns no name when the budget ID is missing or unknown', () => {
    expect(budgetNameForId(budgets)).toBeUndefined();
    expect(budgetNameForId(budgets, 'unknown')).toBeUndefined();
  });
});

describe('budgetCarryoverAdjustments', () => {
  const budgets = [
    {
      id: 'food-prev',
      category: 'Food',
      limit: 100,
      startDate: '2026-09-01',
      endDate: '2026-09-30',
      surplusAction: 'carry',
    },
    {
      id: 'fun-prev',
      category: 'Fun',
      limit: 50,
      startDate: '2026-09-01',
      endDate: '2026-09-30',
      surplusAction: 'push',
      surplusTarget: 'Food',
    },
    {
      id: 'travel-prev',
      category: 'Travel',
      limit: 40,
      startDate: '2026-09-01',
      endDate: '2026-09-30',
      deficitAction: 'pull',
      deficitSource: 'Food',
    },
  ] as Budget[];

  it('carries surplus, pushes surplus, and transfers deficit coverage', () => {
    const transactions = [
      { budgetId: 'food-prev', category: 'Food', kind: 'expense', amount: 70, date: '2026-09-10' },
      { budgetId: 'fun-prev', category: 'Fun', kind: 'expense', amount: 30, date: '2026-09-10' },
      {
        budgetId: 'travel-prev',
        category: 'Travel',
        kind: 'expense',
        amount: 55,
        date: '2026-09-10',
      },
    ] as Transaction[];

    expect(budgetCarryoverAdjustments(budgets, transactions, '2026-10')).toEqual(
      new Map([
        ['food', 35],
        ['travel', 15],
      ]),
    );
  });
});

describe('categorySpendForRange', () => {
  it('sums expenses in the selected span and keeps budget categories with no spend', () => {
    const transactions = [
      { category: 'Food', amount: 12, kind: 'expense', date: '2026-10-04' },
      { category: 'Food', amount: 8, budgetAmount: 6, kind: 'expense', date: '2026-10-12' },
      { category: 'Food', amount: 50, kind: 'expense', date: '2026-09-30' },
      { category: 'Pay', amount: 100, kind: 'income', date: '2026-10-12' },
      { category: '', amount: 3, kind: 'expense', date: '2026-10-15' },
      { category: 'Draft', amount: 25, kind: 'expense', date: '2026-10-15', isDraft: true },
    ] as Transaction[];
    const budgets = [
      { id: 'food', category: 'Food' },
      { id: 'home', category: 'Home' },
    ] as Budget[];

    expect(categorySpendForRange(transactions, budgets, '2026-10-01', '2026-10-31')).toEqual([
      { category: 'Food', spent: 18 },
      { category: 'Home', spent: 0 },
      { category: 'Uncategorized', spent: 3 },
    ]);
  });
});

describe('historyDatesForDisplay', () => {
  it('includes every checkpoint date even when there is no transaction', () => {
    const checkpoints: Checkpoint[] = [
      {
        id: 'today',
        accountId: 'checking',
        account: 'Checking',
        date: '2026-10-12',
        balance: 125,
      },
      {
        id: 'earlier',
        accountId: 'savings',
        account: 'Savings',
        date: '2026-10-10',
        balance: 500,
      },
    ];
    const transactions = [{ accountId: 'checking', date: '2026-10-11' }] as Transaction[];

    expect(historyDatesForDisplay(transactions, checkpoints)).toEqual([
      '2026-10-12',
      '2026-10-11',
      '2026-10-10',
    ]);
  });

  it('does not repeat a date shared by transactions and checkpoints', () => {
    const checkpoints: Checkpoint[] = [
      {
        id: 'first',
        accountId: 'checking',
        account: 'Checking',
        date: '2026-10-12',
        balance: 125,
      },
      {
        id: 'second',
        accountId: 'savings',
        account: 'Savings',
        date: '2026-10-12',
        balance: 500,
      },
    ];
    const transactions = [{ accountId: 'checking', date: '2026-10-12' }] as Transaction[];

    expect(historyDatesForDisplay(transactions, checkpoints)).toEqual(['2026-10-12']);
  });
});

describe('formatTransactionGroupDate', () => {
  it('shows the weekday with the month and day', () => {
    expect(formatTransactionGroupDate('2022-10-03', 'en-US')).toBe('Mon Oct 3');
  });
});

describe('transactionEditId', () => {
  it('uses no existing ID when making a duplicate', () => {
    expect(transactionEditId({ id: 'original' } as Transaction, true, null)).toBeUndefined();
  });

  it('keeps the existing ID when editing a transaction', () => {
    expect(transactionEditId({ id: 'original' } as Transaction, false, null)).toBe('original');
  });
});

describe('monthly budget cycles', () => {
  const budget = {
    id: 'b',
    category: 'Food',
    spent: 0,
    limit: 100,
    color: 'red',
    recurringMonthly: true,
    startDate: '2024-01-01',
    renewalDay: 31,
  };
  it('clamps short months and follows the next renewal', () => {
    expect(budgetCycleForMonth(budget, '2024-02')).toEqual({
      start: '2024-02-29',
      end: '2024-03-30',
    });
    expect(budgetCycleForMonth(budget, '2025-02')).toEqual({
      start: '2025-02-28',
      end: '2025-03-30',
    });
    expect(budgetCycleForMonth({ ...budget, renewalDay: 30 }, '2025-04')).toEqual({
      start: '2025-04-30',
      end: '2025-05-29',
    });
    expect(budgetCycleForMonth({ ...budget, renewalDay: 29 }, '2025-02')).toEqual({
      start: '2025-02-28',
      end: '2025-03-28',
    });
  });
  it('finds the cycle before and on renewal', () => {
    expect(activeBudgetCycle(budget, '2025-03-30').start).toBe('2025-02-28');
    expect(activeBudgetCycle(budget, '2025-03-31').start).toBe('2025-03-31');
  });
});

it('calculates pace for an open-ended recurring budget', () => {
  const budget = {
    id: 'b',
    category: 'Food',
    spent: 20,
    limit: 100,
    color: 'red',
    recurringMonthly: true,
    startDate: '2025-01-01',
    renewalDay: 15,
  };
  expect(budgetSpendPace(budget, '2025-02-15')).toMatchObject({
    status: 'Above pace',
    availablePerDay: 80 / 28,
  });
});

it('scopes recurring spend and carries the prior cycle balance', () => {
  const budget = { id: 'b', category: 'Food', spent: 0, limit: 100, color: 'red', recurringMonthly: true, startDate: '2025-01-01', renewalDay: 15, surplusAction: 'carry' } as Budget;
  const transactions = [
    { budgetId: 'b', category: 'Food', kind: 'expense', amount: 40, date: '2025-01-20' },
    { budgetId: 'b', category: 'Food', kind: 'expense', amount: 25, date: '2025-02-20' },
    { budgetId: 'b', category: 'Food', kind: 'expense', amount: 80, date: '2025-02-21', isDraft: true },
  ] as Transaction[];
  const result = resolveBudgetForCycle(budget, transactions, [budget], activeBudgetCycle(budget, '2025-02-20'));
  expect(result.spent).toBe(25);
  expect(result.limit).toBe(160);
});

it('shifts month values cleanly across year boundaries', () => {
  expect(shiftMonthValue('2026-01', -1)).toBe('2025-12');
  expect(shiftMonthValue('2025-12', 1)).toBe('2026-01');
  expect(shiftMonthValue('2026-06', 1)).toBe('2026-07');
});

it('sorts budget transactions by recency and amount', () => {
  const txs = [
    { id: '1', date: '2026-03-05', amount: 20 },
    { id: '2', date: '2026-03-12', amount: 10 },
    { id: '3', date: '2026-03-01', amount: 50 },
  ] as Transaction[];
  expect(sortBudgetTransactions(txs, 'newest').map((t) => t.id)).toEqual(['2', '1', '3']);
  expect(sortBudgetTransactions(txs, 'oldest').map((t) => t.id)).toEqual(['3', '1', '2']);
  expect(sortBudgetTransactions(txs, 'highest').map((t) => t.id)).toEqual(['3', '1', '2']);
  expect(sortBudgetTransactions(txs, 'lowest').map((t) => t.id)).toEqual(['2', '1', '3']);
});

it('limits checkpoints to the date span of the current transaction page', () => {
  const pageItems = [
    { id: 't1', date: '2026-03-10' },
    { id: 't2', date: '2026-03-05' },
  ] as Transaction[];
  const checkpoints = [
    { id: 'c1', date: '2026-03-12' },
    { id: 'c2', date: '2026-03-08' },
    { id: 'c3', date: '2026-02-28' },
  ] as Checkpoint[];
  expect(checkpointsForTransactionPage(pageItems, checkpoints).map((c) => c.id)).toEqual(['c2']);
});

it('computes per-checkpoint gaps against prior checkpoint and transactions', () => {
  const accounts = [{ id: 'a1', name: 'Checking', openingBalance: 100, openingBalanceDate: '2026-01-01' }] as import('./data').Account[];
  const transactions = [
    { id: 't1', accountId: 'a1', account: 'Checking', date: '2026-01-05', signedAmount: -20 },
    { id: 't2', accountId: 'a1', account: 'Checking', date: '2026-01-15', signedAmount: 50 },
  ] as Transaction[];
  const checkpoints = [
    { id: 'c1', accountId: 'a1', account: 'Checking', date: '2026-01-10', balance: 95 },
    { id: 'c2', accountId: 'a1', account: 'Checking', date: '2026-01-20', balance: 145 },
  ] as Checkpoint[];
  const gaps = checkpointGaps(accounts, transactions, checkpoints);
  expect(gaps.find((g) => g.checkpoint.id === 'c1')?.gap).toBe(15);
  expect(gaps.find((g) => g.checkpoint.id === 'c2')?.gap).toBe(0);
});

describe('budgetTransactionFilterForMonth', () => {
  it('builds expense filter for the full calendar month on standard budgets', () => {
    const budget = {
      id: 'b1',
      category: 'Groceries',
      spent: 100,
      limit: 500,
      color: 'green',
    } as Budget;
    expect(budgetTransactionFilterForMonth(budget, '2026-02')).toEqual({
      kind: 'expense',
      category: 'Groceries',
      fromDate: '2026-02-01',
      toDate: '2026-02-28',
    });
  });

  it('uses the renewal cycle window for monthly recurring budgets', () => {
    const budget = {
      id: 'b2',
      category: 'Dining',
      spent: 50,
      limit: 200,
      color: 'orange',
      recurringMonthly: true,
      renewalDay: 15,
    } as Budget;
    expect(budgetTransactionFilterForMonth(budget, '2026-05')).toEqual({
      kind: 'expense',
      category: 'Dining',
      fromDate: '2026-05-15',
      toDate: '2026-06-14',
    });
  });

  it('clamps non-recurring budgets to their configured date range', () => {
    const budget = {
      id: 'b3',
      category: 'Travel',
      spent: 0,
      limit: 800,
      color: 'blue',
      startDate: '2026-04-10',
      endDate: '2026-04-20',
    } as Budget;
    expect(budgetTransactionFilterForMonth(budget, '2026-04')).toEqual({
      kind: 'expense',
      category: 'Travel',
      fromDate: '2026-04-10',
      toDate: '2026-04-20',
    });
  });
});
