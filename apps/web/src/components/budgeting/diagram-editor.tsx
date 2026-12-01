import { useState, type FormEvent, type ReactNode } from 'react';
import { apiRequest } from '../../api/client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import type { BudgetData, CustomDiagram } from './data';
import { resolveDiagramDateRange } from './diagrams';

const periods: [CustomDiagram['presetPeriod'], string][] = [
  ['this-month', 'This month'],
  ['last-month', 'Last month'],
  ['this-week', 'This week'],
  ['last-7-days', 'Last 7 days'],
  ['last-30-days', 'Last 30 days'],
  ['last-3-months', 'Last 3 months'],
  ['last-6-months', 'Last 6 months'],
];

export function DiagramEditor({
  diagram,
  data,
  onClose,
  onSaved,
  onDeleted,
  preview,
}: {
  diagram?: CustomDiagram;
  data: BudgetData;
  onClose: () => void;
  onSaved: (id: string) => void;
  onDeleted: () => void;
  preview: (diagram: CustomDiagram) => ReactNode;
}) {
  const [form, setForm] = useState<CustomDiagram>(
    diagram ?? {
      id: '',
      title: '',
      chartType: 'category-breakdown',
      dateMode: 'preset',
      presetPeriod: 'this-month',
      startDate: '',
      endDate: '',
      categories: [],
      accounts: [],
      sortOrder: 0,
    },
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const range = resolveDiagramDateRange(form);
  const categories = [
    ...new Set(
      [
        ...data.transactions.map((t) => t.category || 'Uncategorized'),
        ...data.budgets.map((b) => b.category),
        ...form.categories,
      ].filter(Boolean),
    ),
  ].sort();
  const updateList = (key: 'categories' | 'accounts', value: string) =>
    setForm((current) => ({
      ...current,
      [key]: current[key].includes(value)
        ? current[key].filter((item) => item !== value)
        : [...current[key], value],
    }));
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form.title.trim() || !range) {
      setError('Enter a title and a valid date range.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await apiRequest<{ id: string }>(
        `/api/finance/diagrams${diagram ? `/${diagram.id}` : ''}`,
        {
          method: diagram ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: form.title.trim(),
            chart_type: form.chartType,
            date_mode: form.dateMode,
            preset_period: form.presetPeriod,
            start_date: form.dateMode === 'custom' ? form.startDate : '',
            end_date: form.dateMode === 'custom' ? form.endDate : '',
            categories: form.categories,
            accounts: form.accounts,
            sort_order: form.sortOrder,
          }),
        },
      );
      onSaved(result.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save diagram.');
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!diagram || !window.confirm(`Delete “${diagram.title}”?`)) return;
    setBusy(true);
    setError('');
    try {
      await apiRequest(`/api/finance/diagrams/${diagram.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete diagram.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-[var(--card)] text-[var(--foreground)] sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{diagram ? 'Edit diagram' : 'New diagram'}</DialogTitle>
          <DialogDescription>Choose what to show on your Dashboard.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="grid gap-4">
          <label className="grid gap-1">
            Title
            <input
              className="input"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </label>
          <label className="grid gap-1">
            Chart type
            <select
              className="input"
              value={form.chartType}
              onChange={(e) =>
                setForm({ ...form, chartType: e.target.value as CustomDiagram['chartType'] })
              }
            >
              <option value="category-breakdown">Category spending breakdown</option>
              <option value="category-trend">Category spending over time</option>
              <option value="cash-flow">Cash flow</option>
              <option value="net-worth">Net worth over time</option>
            </select>
          </label>
          <label className="grid gap-1">
            Date range
            <select
              className="input"
              value={form.dateMode === 'custom' ? 'custom' : form.presetPeriod}
              onChange={(e) =>
                setForm({
                  ...form,
                  dateMode: e.target.value === 'custom' ? 'custom' : 'preset',
                  ...(e.target.value === 'custom'
                    ? {}
                    : { presetPeriod: e.target.value as CustomDiagram['presetPeriod'] }),
                })
              }
            >
              {periods.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          </label>
          {form.dateMode === 'custom' && (
            <div className="flex flex-wrap gap-4">
              <label className="grid gap-1">
                Start date
                <input
                  className="input"
                  type="date"
                  required
                  value={form.startDate ?? ''}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                />
              </label>
              <label className="grid gap-1">
                End date
                <input
                  className="input"
                  type="date"
                  required
                  value={form.endDate ?? ''}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                />
              </label>
              {!range && (
                <p role="alert">Enter a valid range with the start on or before the end.</p>
              )}
            </div>
          )}
          <fieldset>
            <legend>Categories (none selected means all)</legend>
            <div className="flex max-h-28 flex-wrap gap-3 overflow-y-auto">
              {categories.map((category) => (
                <label key={category}>
                  <input
                    type="checkbox"
                    checked={form.categories.includes(category)}
                    onChange={() => updateList('categories', category)}
                  />{' '}
                  {category}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>Accounts (none selected means all)</legend>
            <div className="flex max-h-28 flex-wrap gap-3 overflow-y-auto">
              {data.accounts.map((account) => (
                <label key={account.id}>
                  <input
                    type="checkbox"
                    checked={form.accounts.includes(account.id)}
                    onChange={() => updateList('accounts', account.id)}
                  />{' '}
                  {account.name}
                </label>
              ))}
            </div>
          </fieldset>
          <section aria-label="Diagram preview">
            <h3>Preview</h3>
            {preview(form)}
          </section>
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            {diagram && (
              <button
                className="button"
                type="button"
                disabled={busy}
                onClick={() => void remove()}
              >
                Delete diagram
              </button>
            )}
            <button className="button button-primary" type="submit" disabled={busy || !range}>
              Save diagram
            </button>
            <button className="button" type="button" disabled={busy} onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
