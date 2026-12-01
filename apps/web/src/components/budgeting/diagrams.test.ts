import { describe, expect, it } from 'vitest';
import type { Transaction } from './data';
import {
  categoryBreakdown,
  categoryTrend,
  filterDiagramTransactions,
  resolveDiagramDateRange,
} from './diagrams';

const transaction = (value: Partial<Transaction>): Transaction => ({
  id: '',
  merchant: '',
  category: '',
  account: '',
  amount: 0,
  kind: 'expense',
  date: '2026-02-01',
  ...value,
});

describe('diagram helpers', () => {
  it('resolves presets and validates custom dates', () => {
    const today = new Date(2026, 2, 31);
    expect(
      resolveDiagramDateRange({ dateMode: 'preset', presetPeriod: 'last-month' }, today),
    ).toEqual({ startDate: '2026-02-01', endDate: '2026-02-28' });
    expect(
      resolveDiagramDateRange({ dateMode: 'preset', presetPeriod: 'last-7-days' }, today),
    ).toEqual({ startDate: '2026-03-25', endDate: '2026-03-31' });
    expect(
      resolveDiagramDateRange({
        dateMode: 'custom',
        presetPeriod: 'this-month',
        startDate: '2026-02-30',
        endDate: '2026-03-01',
      }),
    ).toBeNull();
    expect(
      resolveDiagramDateRange({
        dateMode: 'custom',
        presetPeriod: 'this-month',
        startDate: '2026-03-02',
        endDate: '2026-03-01',
      }),
    ).toBeNull();
  });
  it('filters drafts and split parents before aggregating categories', () => {
    const range = { startDate: '2026-01-01', endDate: '2026-03-31' };
    const transactions = [
      transaction({ id: 'parent', accountId: 'a', amount: 100 }),
      transaction({
        id: 'one',
        parentTransactionId: 'parent',
        accountId: 'a',
        category: 'Food',
        amount: 60,
        date: '2026-01-10',
      }),
      transaction({
        id: 'two',
        parentTransactionId: 'parent',
        accountId: 'a',
        category: 'Travel',
        amount: 40,
      }),
      transaction({ id: 'draft', accountId: 'a', category: 'Food', amount: 50, isDraft: true }),
      transaction({ id: 'other', accountId: 'b', category: 'Food', amount: 30 }),
      transaction({
        id: 'outside',
        accountId: 'a',
        category: 'Food',
        amount: 30,
        date: '2025-12-31',
      }),
    ];
    const filtered = filterDiagramTransactions(transactions, range, ['Food'], ['a']);
    expect(filtered.map((t) => t.id)).toEqual(['one']);
    expect(categoryBreakdown(filtered)).toEqual([{ category: 'Food', spent: 60 }]);
    expect(categoryTrend(filtered, range, ['Food', 'Travel'])).toEqual([
      { month: '2026-01', values: { Food: 60, Travel: 0 } },
      { month: '2026-02', values: { Food: 0, Travel: 0 } },
      { month: '2026-03', values: { Food: 0, Travel: 0 } },
    ]);
  });
});
