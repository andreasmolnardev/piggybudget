import type { RecordModel } from 'pocketbase';
import { apiRequest } from '../../api/client';

export type TransactionKind = 'expense' | 'income' | 'transfer' | 'adjustment';
export type FinanceRecordType = 'transaction' | 'account' | 'budget' | 'asset' | 'goal';
export type FinanceRecordTarget = { type: FinanceRecordType; id: string };

export const budgetColorPalette = [
  { name: 'Sage', value: '#5f8d7e' },
  { name: 'Terracotta', value: '#d68b5e' },
  { name: 'Lavender', value: '#8e82b9' },
  { name: 'Ocean', value: '#6b9ab8' },
  { name: 'Rose', value: '#d27984' },
  { name: 'Amber', value: '#c49a45' },
  { name: 'Teal', value: '#4f9e9a' },
  { name: 'Slate', value: '#7b8793' },
] as const;

export type CustomDiagram = {
  id: string;
  title: string;
  chartType: 'category-breakdown' | 'category-trend' | 'cash-flow' | 'net-worth';
  dateMode: 'preset' | 'custom';
  presetPeriod:
    | 'this-month'
    | 'last-month'
    | 'this-week'
    | 'last-7-days'
    | 'last-30-days'
    | 'last-3-months'
    | 'last-6-months';
  startDate?: string;
  endDate?: string;
  categories: string[];
  accounts: string[];
  sortOrder: number;
};

export type Transaction = {
  id: string;
  merchant: string;
  category: string;
  account: string;
  accountId?: string;
  amount: number;
  signedAmount?: number;
  kind: TransactionKind;
  transferId?: string;
  recurringRuleId?: string;
  splitGroup?: string;
  parentTransactionId?: string;
  subtransactions?: Transaction[];
  date: string;
  budgetId?: string;
  note?: string;
  tags?: string[];
  cleared?: boolean;
  reconciled?: boolean;
  isDraft?: boolean;
  receipt?: string;
  description?: string;
  receivable?: string;
  budgetAmount?: number;
  incomeAmount?: number;
};

export type Obligation = {
  id: string;
  side: 'receivable' | 'payable';
  party: string;
  title: string;
  amount: number;
  outstandingAmount: number;
  sourceTransaction?: string;
  dueDate?: string;
  notes?: string;
  status: 'open' | 'settled';
};

export type ObligationSettlement = {
  id: string;
  obligationId: string;
  transactionId: string;
  amount: number;
  date: string;
  notes?: string;
};

export type RecurringTransaction = {
  id: string;
  merchant: string;
  account: string;
  accountId: string;
  amount: number;
  kind: 'expense' | 'income' | 'adjustment';
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  startDate?: string;
  nextDate: string;
  endDate?: string;
  description?: string;
  category?: string;
  budgetId?: string;
  tags?: string[];
  receivable?: string;
  note?: string;
  active: boolean;
};

export type Account = {
  id: string;
  name: string;
  type: string;
  currency?: string;
  balance: number;
  openingBalance?: number;
  openingBalanceDate?: string;
  alertBelow?: number;
  isDefault?: boolean;
  archived?: boolean;
  notes?: string;
  latestCheckpoint?: number;
  unexplained?: number;
};

export type Checkpoint = {
  id: string;
  accountId: string;
  account: string;
  date: string;
  balance: number;
  note?: string;
};

export type Budget = {
  id: string;
  category: string;
  spent: number;
  limit: number;
  unlimited?: boolean;
  color: string;
  startDate?: string;
  endDate?: string;
  recurringMonthly?: boolean;
  renewalDay?: number;
  archived?: boolean;
  notes?: string;
  surplusAction?: 'none' | 'carry' | 'push';
  surplusTarget?: string;
  deficitAction?: 'none' | 'carry' | 'pull';
  deficitSource?: string;
};

export type BudgetCycle = { start: string; end: string };

function monthOffset(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

function renewalDate(month: string, day: number) {
  const [year, value] = month.split('-').map(Number);
  const last = new Date(Date.UTC(year, value, 0)).getUTCDate();
  return `${month}-${String(Math.min(Math.max(1, day), last)).padStart(2, '0')}`;
}

export function budgetCycleForMonth(budget: Budget, month: string): BudgetCycle {
  const start = renewalDate(month, budget.recurringMonthly ? budget.renewalDay || 1 : 1);
  const next = renewalDate(
    monthOffset(month, 1),
    budget.recurringMonthly ? budget.renewalDay || 1 : 1,
  );
  const endDate = new Date(`${next}T00:00:00Z`);
  endDate.setUTCDate(endDate.getUTCDate() - 1);
  const end = endDate.toISOString().slice(0, 10);
  return {
    start: budget.startDate && budget.startDate > start ? budget.startDate : start,
    end: budget.endDate && budget.endDate < end ? budget.endDate : end,
  };
}

export function activeBudgetCycle(budget: Budget, today: string): BudgetCycle {
  if (!budget.recurringMonthly)
    return { start: budget.startDate || '0000-01-01', end: budget.endDate || '9999-12-31' };
  const month = today.slice(0, 7);
  const cycle = budgetCycleForMonth(budget, month);
  return today < cycle.start ? budgetCycleForMonth(budget, monthOffset(month, -1)) : cycle;
}

export function budgetCycleSpend(budget: Budget, transactions: Transaction[], cycle: BudgetCycle) {
  return transactions
    .filter(
      (transaction) =>
        transaction.kind === 'expense' &&
        !transaction.isDraft &&
        transaction.date >= cycle.start &&
        transaction.date <= cycle.end &&
        (transaction.budgetId
          ? transaction.budgetId === budget.id
          : transaction.category.toLocaleLowerCase() === budget.category.toLocaleLowerCase()),
    )
    .reduce((sum, transaction) => sum + (transaction.budgetAmount ?? transaction.amount), 0);
}

export function budgetCarryoverAdjustments(
  budgets: Budget[],
  transactions: Transaction[],
  month: string,
): Map<string, number> {
  const starts = budgets
    .filter((budget) => !budget.archived && !budget.unlimited && budget.startDate)
    .map((budget) => budget.startDate!.slice(0, 7))
    .filter((start) => start < month)
    .sort();
  let adjustments = new Map<string, number>();
  if (!starts.length) return adjustments;
  for (let current = starts[0]; current < month; current = monthOffset(current, 1)) {
    const next = new Map<string, number>();
    const add = (category: string | undefined, amount: number) => {
      if (category) {
        const key = category.toLocaleLowerCase();
        next.set(key, (next.get(key) ?? 0) + amount);
      }
    };
    budgets
      .filter(
        (budget) =>
          !budget.archived &&
          !budget.unlimited &&
          budget.startDate &&
          (budget.recurringMonthly
            ? budget.startDate.slice(0, 7) <= current
            : budget.startDate.slice(0, 7) === current),
      )
      .forEach((budget) => {
        const cycle = budgetCycleForMonth(budget, current);
        if (cycle.end < cycle.start) return;
        const difference =
          Math.max(0, budget.limit + (adjustments.get(budget.category.toLocaleLowerCase()) ?? 0)) -
          budgetCycleSpend(budget, transactions, cycle);
        if (difference > 0.005) {
          if (budget.surplusAction === 'carry') add(budget.category, difference);
          if (budget.surplusAction === 'push') add(budget.surplusTarget, difference);
        } else if (difference < -0.005) {
          if (budget.deficitAction === 'carry') add(budget.category, difference);
          if (budget.deficitAction === 'pull') {
            add(budget.category, -difference);
            add(budget.deficitSource, difference);
          }
        }
      });
    adjustments = next;
  }
  return adjustments;
}

export function resolveBudgetForCycle(
  budget: Budget,
  transactions: Transaction[],
  budgets: Budget[],
  cycle: BudgetCycle,
): Budget {
  const month = cycle.start.slice(0, 7);
  const adjustment =
    budgetCarryoverAdjustments(budgets, transactions, month).get(
      budget.category.toLocaleLowerCase(),
    ) ?? 0;
  return {
    ...budget,
    startDate: cycle.start,
    endDate: cycle.end,
    spent: budgetCycleSpend(budget, transactions, cycle),
    limit: budget.unlimited ? budget.limit : Math.max(0, budget.limit + adjustment),
  };
}

export function budgetNameForId(budgets: Budget[], budgetId?: string) {
  return budgetId ? budgets.find((budget) => budget.id === budgetId)?.category : undefined;
}

export function categorySpendForRange(
  transactions: Transaction[],
  budgets: Budget[],
  start: string,
  end: string,
) {
  const names = new Set([
    ...budgets.map((budget) => budget.category),
    ...transactions
      .filter(
        (transaction) =>
          transaction.kind === 'expense' &&
          !transaction.isDraft &&
          transaction.date >= start &&
          transaction.date <= end,
      )
      .map((transaction) => transaction.category.trim() || 'Uncategorized'),
  ]);
  return [...names]
    .map((category) => ({
      category,
      spent: transactions
        .filter(
          (transaction) =>
            transaction.kind === 'expense' &&
            !transaction.isDraft &&
            transaction.date >= start &&
            transaction.date <= end &&
            (transaction.category.trim() || 'Uncategorized') === category,
        )
        .reduce((sum, transaction) => sum + (transaction.budgetAmount ?? transaction.amount), 0),
    }))
    .sort((a, b) => a.category.localeCompare(b.category));
}

export type Asset = {
  id: string;
  name: string;
  type: string;
  value: number;
  cost: number;
  costKnown?: boolean;
  color: string;
  purchaseDate?: string;
  asOf?: string;
  targetSalePrice?: number;
  purchasePrice?: number;
  purchaseTransaction?: string;
  assetGroup?: string;
  notes?: string;
};

export type AssetGroup = {
  id: string;
  name: string;
  description?: string;
  currency?: string;
  notes?: string;
  archived: boolean;
};

export type AssetPosition = {
  id: string;
  group: string;
  name: string;
  type: string;
  quantity: number;
  value: number;
  currency?: string;
  purchaseDate?: string;
  purchasePrice: number;
  costKnown?: boolean;
  targetSalePrice: number;
  asOf?: string;
  notes?: string;
  status?: string;
  archived: boolean;
};

export type Goal = {
  id: string;
  name: string;
  current: number;
  target: number;
  deadline: string;
  color: string;
  notes?: string;
  status?: 'active' | 'paused' | 'completed';
  archived?: boolean;
};

export type GoalContribution = {
  id: string;
  goalId: string;
  date: string;
  type: 'contribution' | 'withdrawal';
  amount: number;
  accountId?: string;
  transactionId?: string;
  notes?: string;
};

export type RecurringGoalContribution = {
  id: string;
  goalId: string;
  amount: number;
  accountId?: string;
  frequency: RecurringTransaction['frequency'];
  interval: number;
  nextDate: string;
  endDate?: string;
  active: boolean;
  notes?: string;
};

export type Reconciliation = {
  amount: number;
  actualDelta: number;
  transactionDelta: number;
  fromBalance: number;
  toBalance: number;
  state: 'reconciled' | 'incomplete' | 'invalid';
  account: string;
  accountId: string;
  from: string;
  to: string;
};

export type BudgetData = {
  diagrams: CustomDiagram[];
  transactions: Transaction[];
  checkpoints: Checkpoint[];
  recurringTransactions: RecurringTransaction[];
  obligations: Obligation[];
  settlements: ObligationSettlement[];
  accounts: Account[];
  budgets: Budget[];
  assets: Asset[];
  assetGroups: AssetGroup[];
  assetPositions: AssetPosition[];
  goals: Goal[];
  goalContributions: GoalContribution[];
  recurringGoalContributions: RecurringGoalContribution[];
  reconciliation: Reconciliation | null;
};

export const emptyBudgetData: BudgetData = {
  diagrams: [],
  transactions: [],
  checkpoints: [],
  recurringTransactions: [],
  obligations: [],
  settlements: [],
  accounts: [],
  budgets: [],
  assets: [],
  assetGroups: [],
  assetPositions: [],
  goals: [],
  goalContributions: [],
  recurringGoalContributions: [],
  reconciliation: null,
};

export function historyDatesForDisplay(transactions: Transaction[], checkpoints: Checkpoint[]) {
  return [
    ...new Set([...transactions.map(({ date }) => date), ...checkpoints.map(({ date }) => date)]),
  ].sort((a, b) => b.localeCompare(a));
}

export function checkpointsForTransactionPage(
  pageItems: Transaction[],
  checkpoints: Checkpoint[],
): Checkpoint[] {
  if (!pageItems.length) return [];
  let minDate = pageItems[0].date;
  let maxDate = pageItems[0].date;
  for (const item of pageItems) {
    if (item.date < minDate) minDate = item.date;
    if (item.date > maxDate) maxDate = item.date;
  }
  return checkpoints.filter((cp) => cp.date >= minDate && cp.date <= maxDate);
}

export type CheckpointGapEntry = {
  checkpoint: Checkpoint;
  previousDate: string | null;
  expectedBalance: number;
  gap: number;
};

export function checkpointGaps(
  accounts: Account[],
  transactions: Transaction[],
  checkpoints: Checkpoint[],
): CheckpointGapEntry[] {
  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const byAccount = new Map<string, Checkpoint[]>();
  for (const cp of checkpoints) {
    const key = cp.accountId || cp.account;
    const list = byAccount.get(key) ?? [];
    list.push(cp);
    byAccount.set(key, list);
  }
  const activeTx = transactions.filter((t) => !t.isDraft && !t.parentTransactionId);
  const results: CheckpointGapEntry[] = [];
  for (const [accountKey, list] of byAccount) {
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
    const account = accountById.get(accountKey) ?? accounts.find((a) => a.name === accountKey);
    const accountTx = activeTx.filter(
      (t) =>
        (account && (t.accountId === account.id || t.account === account.name)) ||
        t.accountId === accountKey ||
        t.account === accountKey,
    );
    let prevBalance = account?.openingBalance ?? 0;
    let prevDate: string | null = account?.openingBalanceDate ?? null;
    for (const cp of sorted) {
      const windowSum = accountTx
        .filter((t) => (!prevDate || t.date > prevDate) && t.date <= cp.date)
        .reduce((sum, t) => sum + (t.signedAmount ?? (t.kind === 'income' ? t.amount : -t.amount)), 0);
      const expectedBalance = prevBalance + windowSum;
      const gap = cp.balance - expectedBalance;
      results.push({
        checkpoint: cp,
        previousDate: prevDate,
        expectedBalance,
        gap: Math.abs(gap) < 0.005 ? 0 : gap,
      });
      prevBalance = cp.balance;
      prevDate = cp.date;
    }
  }
  return results.sort(
    (a, b) =>
      b.checkpoint.date.localeCompare(a.checkpoint.date) ||
      b.checkpoint.id.localeCompare(a.checkpoint.id),
  );
}

export function transactionEditId(
  transaction: Transaction | null,
  duplicate: boolean,
  savedTransactionId: string | null,
) {
  return duplicate ? undefined : (transaction?.id ?? savedTransactionId ?? undefined);
}

export function formatTransactionGroupDate(date: string, locale?: string) {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  })
    .format(new Date(`${date}T12:00:00`))
    .replace(',', '');
}

function numberValue(record: RecordModel | undefined, ...keys: string[]) {
  if (!record) return 0;
  for (const key of keys) {
    const value = Number(record[key]);
    if (Number.isFinite(value)) return value;
  }
  return 0;
}

function textValue(record: RecordModel, ...keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value);
  }
  return '';
}

function dateValue(record: RecordModel) {
  const value = textValue(record, 'date', 'transaction_date', 'created');
  return value.slice(0, 10) || new Date().toISOString().slice(0, 10);
}

function optionalDateValue(record: RecordModel, ...keys: string[]) {
  const value = textValue(record, ...keys);
  if (!value) return undefined;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
    ? date
    : undefined;
}

async function getRecords(collection: string): Promise<RecordModel[]> {
  const records = await apiRequest<unknown>(`/api/finance/${collection}`);
  return Array.isArray(records) ? (records as RecordModel[]) : [];
}

function transactionKind(record: RecordModel): TransactionKind {
  const explicit = String(record.type ?? '').toLowerCase();
  if (explicit === 'transfer' || explicit === 'adjustment') return explicit;
  return Number(record.amount ?? 0) < 0 || explicit === 'expense' ? 'expense' : 'income';
}

export async function loadBudgetData(): Promise<{ data: BudgetData; remote: boolean }> {
  const [
    diagrams,
    transactions,
    checkpoints,
    accounts,
    budgets,
    assets,
    assetGroups,
    assetPositions,
    goals,
    recurringTransactions,
    obligations,
    settlements,
  ] = await Promise.all([
    getRecords('diagrams').catch(() => []),
    getRecords('transactions'),
    getRecords('checkpoints'),
    getRecords('accounts'),
    getRecords('budgets'),
    getRecords('assets'),
    getRecords('asset-groups'),
    getRecords('asset-positions'),
    getRecords('goals'),
    getRecords('recurring_transactions'),
    getRecords('obligations'),
    getRecords('settlements'),
  ]);
  const [contributionRecords, recurringGoalContributionRecords] = await Promise.all([
    Promise.all(
      goals.map(async (goal) => {
        const records = await apiRequest<unknown>(`/api/finance/goals/${goal.id}/contributions`);
        return Array.isArray(records) ? (records as RecordModel[]) : [];
      }),
    ),
    Promise.all(
      goals.map(async (goal) => {
        const records = await apiRequest<unknown>(
          `/api/finance/goals/${goal.id}/recurring-contributions`,
        );
        return Array.isArray(records) ? (records as RecordModel[]) : [];
      }),
    ),
  ]);

  const receivableSourceTransactionIds = new Set(
    obligations
      .filter((record) => textValue(record, 'side') !== 'payable')
      .map((record) => textValue(record, 'source_transaction'))
      .filter(Boolean),
  );
  const mappedTransactions: Transaction[] = transactions.map((record) => ({
    id: record.id,
    merchant: textValue(record, 'payee', 'description', 'name') || 'Untitled transaction',
    category: textValue(record, 'category'),
    account: textValue(record, 'account') || 'Unassigned account',
    accountId: textValue(record, 'account'),
    amount: Math.abs(numberValue(record, 'amount', 'value')),
    signedAmount: numberValue(record, 'amount', 'value'),
    kind: transactionKind(record),
    transferId: textValue(record, 'transfer_id') || undefined,
    recurringRuleId: textValue(record, 'recurring_rule') || undefined,
    splitGroup: textValue(record, 'split_group') || undefined,
    parentTransactionId: textValue(record, 'parent_transaction') || undefined,
    date: dateValue(record),
    budgetId: textValue(record, 'budget'),
    note: textValue(record, 'notes', 'note', 'memo'),
    tags: Array.isArray(record.tags) ? record.tags.map(String) : [],
    cleared: Boolean(record.cleared),
    reconciled: Boolean(record.reconciled),
    isDraft: Boolean(record.is_draft),
    receipt: textValue(record, 'receipt'),
    description: textValue(record, 'description'),
    receivable: textValue(record, 'receivable'),
    budgetAmount:
      record.budget_amount === undefined || record.budget_amount === null
        ? undefined
        : numberValue(record, 'budget_amount') ||
          (receivableSourceTransactionIds.has(record.id) ? 0 : undefined),
    incomeAmount:
      record.income_amount === undefined || record.income_amount === null
        ? undefined
        : numberValue(record, 'income_amount'),
  }));
  const remoteData: BudgetData = {
    diagrams: diagrams.map((record) => ({
      id: record.id,
      title: textValue(record, 'title'),
      chartType: textValue(record, 'chart_type') as CustomDiagram['chartType'],
      dateMode: textValue(record, 'date_mode') as CustomDiagram['dateMode'],
      presetPeriod: textValue(record, 'preset_period') as CustomDiagram['presetPeriod'],
      startDate: optionalDateValue(record, 'start_date'),
      endDate: optionalDateValue(record, 'end_date'),
      categories: Array.isArray(record.categories) ? record.categories.map(String) : [],
      accounts: Array.isArray(record.accounts) ? record.accounts.map(String) : [],
      sortOrder: numberValue(record, 'sort_order'),
    })),
    recurringTransactions: recurringTransactions.map((record) => ({
      id: record.id,
      merchant: textValue(record, 'payee') || 'Recurring transaction',
      account: textValue(record, 'account'),
      accountId: textValue(record, 'account'),
      amount: numberValue(record, 'amount'),
      kind: (textValue(record, 'type') || 'expense') as RecurringTransaction['kind'],
      frequency: textValue(record, 'frequency') as RecurringTransaction['frequency'],
      interval: numberValue(record, 'interval') || 1,
      startDate: optionalDateValue(record, 'start_date') || undefined,
      nextDate: optionalDateValue(record, 'next_date') ?? '',
      endDate: optionalDateValue(record, 'end_date') || undefined,
      description: textValue(record, 'description'),
      category: textValue(record, 'category'),
      budgetId: textValue(record, 'budget') || undefined,
      tags: Array.isArray(record.tags) ? record.tags.map(String) : [],
      receivable: textValue(record, 'receivable'),
      note: textValue(record, 'notes'),
      active: Boolean(record.active),
    })),
    obligations: obligations.map((record) => ({
      id: record.id,
      side: textValue(record, 'side') === 'payable' ? 'payable' : 'receivable',
      party: textValue(record, 'party'),
      title: textValue(record, 'title'),
      amount: numberValue(record, 'amount'),
      outstandingAmount: numberValue(record, 'outstanding_amount'),
      sourceTransaction: textValue(record, 'source_transaction') || undefined,
      dueDate: optionalDateValue(record, 'due_date'),
      notes: textValue(record, 'notes') || undefined,
      status: textValue(record, 'status') === 'settled' ? 'settled' : 'open',
    })),
    settlements: settlements.map((record) => ({
      id: record.id,
      obligationId: textValue(record, 'obligation'),
      transactionId: textValue(record, 'transaction'),
      amount: numberValue(record, 'amount'),
      date: dateValue(record),
      notes: textValue(record, 'notes') || undefined,
    })),
    transactions: mappedTransactions,
    checkpoints: checkpoints.map((record) => ({
      id: record.id,
      accountId: textValue(record, 'account'),
      account: textValue(record, 'account'),
      date: dateValue(record),
      balance: numberValue(record, 'balance'),
      note: textValue(record, 'note') || undefined,
    })),
    accounts: accounts.map((record) => ({
      id: record.id,
      name: textValue(record, 'name', 'title') || 'Unnamed account',
      type: textValue(record, 'type', 'account_type') || 'Account',
      currency: textValue(record, 'currency') || 'USD',
      balance: numberValue(record, 'balance', 'current_balance', 'opening_balance'),
      openingBalance: numberValue(record, 'opening_balance'),
      openingBalanceDate: optionalDateValue(record, 'opening_balance_date'),
      alertBelow: numberValue(record, 'alert_below') || undefined,
      isDefault: Boolean(record.is_default),
      archived: Boolean(record.archived),
      notes: textValue(record, 'notes') || undefined,
      latestCheckpoint: numberValue(record.lastCheckpoint as RecordModel | undefined, 'balance'),
      unexplained: numberValue(record, 'reconciliationDifference'),
    })),
    budgets: budgets.map((record, index) => ({
      id: record.id,
      category: textValue(record, 'category', 'name') || 'Other',
      spent: numberValue(record, 'spent', 'used', 'amount_spent'),
      limit: record.unlimited ? 0 : numberValue(record, 'limit', 'amount', 'target') || 1,
      unlimited: record.unlimited,
      color:
        textValue(record, 'color') || budgetColorPalette[index % budgetColorPalette.length].value,
      startDate: optionalDateValue(record, 'start_date') || undefined,
      endDate: optionalDateValue(record, 'end_date') || undefined,
      recurringMonthly: Boolean(record.recurring_monthly),
      renewalDay: numberValue(record, 'renewal_day') || 1,
      archived: Boolean(record.archived),
      notes: textValue(record, 'notes') || undefined,
      surplusAction: (textValue(record, 'surplus_action') as Budget['surplusAction']) || 'none',
      surplusTarget: textValue(record, 'surplus_target') || undefined,
      deficitAction: (textValue(record, 'deficit_action') as Budget['deficitAction']) || 'none',
      deficitSource: textValue(record, 'deficit_source') || undefined,
    })),
    assets: assets.map((record, index) => ({
      id: record.id,
      name: textValue(record, 'name', 'title') || 'Unnamed asset',
      type: textValue(record, 'type', 'asset_type') || 'Asset',
      value: numberValue(record, 'value', 'current_value', 'balance'),
      cost: numberValue(record, 'purchase_price', 'cost', 'basis', 'contributions'),
      costKnown: numberValue(record, 'purchase_price', 'cost', 'basis', 'contributions') > 0,
      color: ['#5f8d7e', '#be8a54', '#8e82b9', '#6b9ab8'][index % 4],
      purchaseDate: textValue(record, 'purchase_date').slice(0, 10),
      asOf: optionalDateValue(record, 'as_of'),
      purchasePrice: numberValue(record, 'purchase_price'),
      purchaseTransaction: textValue(record, 'purchase_transaction'),
      targetSalePrice: numberValue(record, 'target_sale_price'),
      assetGroup: textValue(record, 'asset_group') || undefined,
      notes: textValue(record, 'notes'),
    })),
    assetGroups: assetGroups.map((record) => ({
      id: record.id,
      name: textValue(record, 'name') || 'Unnamed asset group',
      description: textValue(record, 'description') || undefined,
      currency: textValue(record, 'currency') || undefined,
      notes: textValue(record, 'notes') || undefined,
      archived: Boolean(record.archived),
    })),
    assetPositions: assetPositions.map((record) => ({
      id: record.id,
      group: textValue(record, 'group'),
      name: textValue(record, 'name') || 'Unnamed position',
      type: textValue(record, 'type'),
      quantity: numberValue(record, 'quantity'),
      value: numberValue(record, 'value'),
      currency: textValue(record, 'currency') || undefined,
      purchaseDate: optionalDateValue(record, 'purchase_date'),
      purchasePrice: numberValue(record, 'purchase_price'),
      costKnown: numberValue(record, 'purchase_price') > 0,
      targetSalePrice: numberValue(record, 'target_sale_price'),
      asOf: optionalDateValue(record, 'as_of'),
      notes: textValue(record, 'notes') || undefined,
      status: textValue(record, 'status') || undefined,
      archived: Boolean(record.archived),
    })),
    goals: goals.map((record, index) => ({
      id: record.id,
      name: textValue(record, 'name', 'title') || 'Unnamed goal',
      current: numberValue(record, 'current_amount', 'current', 'saved', 'balance'),
      target: numberValue(record, 'target_amount', 'target', 'goal', 'amount') || 1,
      deadline: optionalDateValue(record, 'target_date', 'deadline') || 'No deadline',
      color: ['#5f8d7e', '#d68b5e', '#8e82b9', '#6b9ab8'][index % 4],
      notes: textValue(record, 'notes') || undefined,
      status:
        textValue(record, 'status') === 'paused'
          ? 'paused'
          : record.completed
            ? 'completed'
            : 'active',
      archived: Boolean(record.archived),
    })),
    goalContributions: contributionRecords.flatMap((records) =>
      records.map((record) => ({
        id: record.id,
        goalId: textValue(record, 'goal'),
        date: dateValue(record),
        type:
          textValue(record, 'type') === 'withdrawal'
            ? ('withdrawal' as const)
            : ('contribution' as const),
        amount: numberValue(record, 'amount'),
        accountId: textValue(record, 'account') || undefined,
        transactionId: textValue(record, 'transaction') || undefined,
        notes: textValue(record, 'notes') || undefined,
      })),
    ),
    recurringGoalContributions: recurringGoalContributionRecords.flatMap((records) =>
      records.map((record) => ({
        id: record.id,
        goalId: textValue(record, 'goal'),
        amount: numberValue(record, 'amount'),
        accountId: textValue(record, 'account') || undefined,
        frequency: textValue(record, 'frequency') as RecurringTransaction['frequency'],
        interval: numberValue(record, 'interval') || 1,
        nextDate: optionalDateValue(record, 'next_date') ?? '',
        endDate: optionalDateValue(record, 'end_date') || undefined,
        active: Boolean(record.active),
        notes: textValue(record, 'notes') || undefined,
      })),
    ),
    reconciliation: null,
  };

  const accountNames = new Map(remoteData.accounts.map((account) => [account.id, account.name]));
  remoteData.checkpoints = remoteData.checkpoints.map((checkpoint) => ({
    ...checkpoint,
    account: accountNames.get(checkpoint.accountId) ?? checkpoint.account,
  }));
  remoteData.transactions = remoteData.transactions.map((transaction) => ({
    ...transaction,
    account: accountNames.get(transaction.account) ?? transaction.account,
  }));
  const transactionsById = new Map(
    remoteData.transactions.map((transaction) => [transaction.id, transaction]),
  );
  for (const transaction of remoteData.transactions) {
    if (!transaction.parentTransactionId) continue;
    const parent = transactionsById.get(transaction.parentTransactionId);
    if (!parent) continue;
    parent.subtransactions ??= [];
    parent.subtransactions.push(transaction);
  }
  remoteData.recurringTransactions = remoteData.recurringTransactions.map((rule) => ({
    ...rule,
    account: accountNames.get(rule.accountId) ?? rule.account,
  }));
  const spentByBudget = new Map<string, number>();
  for (const transaction of remoteData.transactions) {
    if (transaction.kind === 'expense' && transaction.budgetId) {
      spentByBudget.set(
        transaction.budgetId,
        (spentByBudget.get(transaction.budgetId) ?? 0) +
          (transaction.budgetAmount ?? transaction.amount),
      );
    }
  }
  remoteData.budgets = remoteData.budgets.map((budget) => ({
    ...budget,
    spent: spentByBudget.get(budget.id) ?? budget.spent,
  }));
  const firstWindow = accounts
    .flatMap((record) => {
      const windows = Array.isArray(record.checkpointWindows) ? record.checkpointWindows : [];
      return windows.map((window) => ({ record, window }));
    })
    .find(({ window }) => window.state !== 'reconciled');
  if (firstWindow) {
    const window = firstWindow.window as RecordModel;
    const account = remoteData.accounts.find((item) => item.id === firstWindow.record.id);
    remoteData.reconciliation = {
      amount: Math.abs(numberValue(window, 'unexplained')),
      actualDelta: numberValue(window, 'actualDelta'),
      transactionDelta: numberValue(window, 'transactionDelta'),
      fromBalance: numberValue(window, 'fromBalance'),
      toBalance: numberValue(window, 'toBalance'),
      state: String(window.state ?? 'incomplete') as 'reconciled' | 'incomplete' | 'invalid',
      account: account?.name ?? 'Account',
      accountId: firstWindow.record.id,
      from: dateValue(window),
      to: textValue(window, 'to', 'endDate').slice(0, 10),
    };
  }
  return { data: remoteData, remote: true };
}

export type BudgetTransactionSort = 'newest' | 'oldest' | 'highest' | 'lowest';

export function shiftMonthValue(monthValue: string, delta: number): string {
  const [year, month] = monthValue.split('-').map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return monthValue;
  const shifted = new Date(Date.UTC(year, month - 1 + delta, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function budgetTransactionFilterForMonth(
  budget: Budget,
  monthValue: string,
): { kind: 'expense'; category: string; fromDate: string; toDate: string } {
  const [year, month] = monthValue.split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const cycle = budget.recurringMonthly
    ? budgetCycleForMonth(budget, monthValue)
    : {
        start: budget.startDate && budget.startDate > start ? budget.startDate : start,
        end: budget.endDate && budget.endDate < end ? budget.endDate : end,
      };
  return {
    kind: 'expense',
    category: budget.category,
    fromDate: cycle.start,
    toDate: cycle.end,
  };
}

export function sortBudgetTransactions(
  transactions: Transaction[],
  sort: BudgetTransactionSort,
  amountOf: (transaction: Transaction) => number = (transaction) => transaction.amount,
): Transaction[] {
  return [...transactions].sort((a, b) => {
    if (sort === 'oldest') return a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
    if (sort === 'highest') {
      return (
        amountOf(b) - amountOf(a) ||
        b.date.localeCompare(a.date) ||
        b.id.localeCompare(a.id)
      );
    }
    if (sort === 'lowest') {
      return (
        amountOf(a) - amountOf(b) ||
        b.date.localeCompare(a.date) ||
        b.id.localeCompare(a.id)
      );
    }
    return b.date.localeCompare(a.date) || b.id.localeCompare(a.id);
  });
}

export function budgetSpendPace(budget: Budget, today = new Date().toISOString().slice(0, 10)) {
  if (budget.recurringMonthly && !budget.endDate) {
    const cycle = activeBudgetCycle(budget, today);
    budget = { ...budget, startDate: cycle.start, endDate: cycle.end };
  }
  if (budget.unlimited || !budget.startDate || !budget.endDate) return null;
  const start = Date.parse(`${budget.startDate.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${budget.endDate.slice(0, 10)}T00:00:00Z`);
  const current = Date.parse(`${today}T00:00:00Z`);
  if (![start, end, current].every(Number.isFinite) || end < start) return null;

  const dayMs = 24 * 60 * 60 * 1000;
  const daysInPeriod = Math.floor((end - start) / dayMs) + 1;
  if (current < start) {
    return {
      availablePerDay: budget.limit / daysInPeriod,
      status: 'Starts later',
      dailyLabel: 'per day',
    };
  }
  if (current > end) {
    return {
      availablePerDay: budget.limit / daysInPeriod,
      status: budget.spent > budget.limit + 0.005 ? 'Over limit' : 'Within limit',
      dailyLabel: 'average per day',
    };
  }
  const elapsedDays = Math.max(
    0,
    Math.min(daysInPeriod, Math.floor((current - start) / dayMs) + 1),
  );
  const daysRemaining = Math.max(1, daysInPeriod - elapsedDays + 1);
  const expectedSpent = budget.limit * (elapsedDays / daysInPeriod);
  const availablePerDay = Math.max(0, budget.limit - budget.spent) / daysRemaining;
  const status =
    budget.spent > budget.limit + 0.005
      ? 'Over limit'
      : budget.spent > expectedSpent + 0.005
        ? 'Above pace'
        : 'On track';

  return { availablePerDay, status, dailyLabel: 'available per day' };
}
