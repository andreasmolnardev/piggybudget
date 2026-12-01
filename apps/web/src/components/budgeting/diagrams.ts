import type { CustomDiagram, Transaction } from './data';

type Range = { startDate: string; endDate: string };
type DateConfig = Pick<CustomDiagram, 'dateMode' | 'presetPeriod' | 'startDate' | 'endDate'>;
const format = (date: Date) => date.toISOString().slice(0, 10);

function validDate(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && format(date) === value;
}

export function resolveDiagramDateRange(config: DateConfig, today = new Date()): Range | null {
  if (config.dateMode === 'custom') {
    if (
      !validDate(config.startDate) ||
      !validDate(config.endDate) ||
      config.startDate > config.endDate
    )
      return null;
    return { startDate: config.startDate, endDate: config.endDate };
  }
  const end = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  const start = new Date(end);
  switch (config.presetPeriod) {
    case 'this-month':
      start.setUTCDate(1);
      break;
    case 'last-month':
      start.setUTCDate(1);
      start.setUTCMonth(start.getUTCMonth() - 1);
      end.setUTCDate(0);
      break;
    case 'this-week':
      start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
      break;
    case 'last-7-days':
      start.setUTCDate(start.getUTCDate() - 6);
      break;
    case 'last-30-days':
      start.setUTCDate(start.getUTCDate() - 29);
      break;
    case 'last-3-months':
      start.setUTCDate(1);
      start.setUTCMonth(start.getUTCMonth() - 2);
      break;
    case 'last-6-months':
      start.setUTCDate(1);
      start.setUTCMonth(start.getUTCMonth() - 5);
      break;
    default:
      return null;
  }
  return { startDate: format(start), endDate: format(end) };
}

export function filterDiagramTransactions(
  transactions: Transaction[],
  range: Range,
  categories: string[] = [],
  accounts: string[] = [],
): Transaction[] {
  const draftParents = new Set(transactions.filter((t) => t.isDraft).map((t) => t.id));
  const parents = new Set(
    transactions.filter((t) => t.parentTransactionId).map((t) => t.parentTransactionId),
  );
  return transactions.filter(
    (t) =>
      !t.isDraft &&
      !draftParents.has(t.parentTransactionId ?? '') &&
      !parents.has(t.id) &&
      t.date.slice(0, 10) >= range.startDate &&
      t.date.slice(0, 10) <= range.endDate &&
      (!accounts.length || accounts.includes(t.accountId ?? '')) &&
      (!categories.length || categories.includes(t.category || 'Uncategorized')),
  );
}

export function categoryBreakdown(
  transactions: Transaction[],
): { category: string; spent: number }[] {
  const totals = new Map<string, number>();
  for (const t of transactions) {
    if (t.kind !== 'expense') continue;
    const category = t.category || 'Uncategorized';
    totals.set(category, (totals.get(category) ?? 0) + (t.budgetAmount ?? t.amount));
  }
  return [...totals]
    .map(([category, spent]) => ({ category, spent }))
    .sort((a, b) => a.category.localeCompare(b.category));
}

export function categoryTrend(
  transactions: Transaction[],
  range: Range,
  categories: string[] = [],
): { month: string; values: Record<string, number> }[] {
  const names = categories.length
    ? categories
    : [
        ...new Set(
          transactions
            .filter((t) => t.kind === 'expense')
            .map((t) => t.category || 'Uncategorized'),
        ),
      ].sort();
  const result: { month: string; values: Record<string, number> }[] = [];
  const date = new Date(`${range.startDate.slice(0, 7)}-01T00:00:00Z`);
  const end = range.endDate.slice(0, 7);
  while (format(date).slice(0, 7) <= end) {
    const month = format(date).slice(0, 7);
    const values = Object.fromEntries(names.map((name) => [name, 0]));
    for (const item of categoryBreakdown(
      transactions.filter((t) => t.date.slice(0, 7) === month),
    )) {
      if (item.category in values) values[item.category] = item.spent;
    }
    result.push({ month, values });
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return result;
}
