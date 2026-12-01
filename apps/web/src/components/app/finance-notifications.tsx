import { useEffect, useState } from 'react';
import { AlertTriangle, Bell, Check, X } from 'lucide-react';
import type { SidebarTab } from '../sidebar';
import { checkpointGaps, type BudgetData } from '../budgeting/data';
import { formatMoney } from '../budgeting/budgeting-dashboard';
import { apiFetch } from '../../api/client';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';

type ServerNotification = {
  id: string;
  title: string;
  body?: string;
  targetKind?: string;
  targetId?: string;
  read: boolean;
};

type NotificationState = { read: string[]; dismissed: string[] };

function storageKey(userId: string) {
  return `piggybudget:notifications:${userId}`;
}

function readState(userId: string): NotificationState {
  try {
    const saved = localStorage.getItem(storageKey(userId));
    if (saved) {
      const parsed = JSON.parse(saved) as Partial<NotificationState>;
      return {
        read: Array.isArray(parsed.read) ? parsed.read : [],
        dismissed: Array.isArray(parsed.dismissed) ? parsed.dismissed : [],
      };
    }
  } catch {
    // Ignore unavailable or invalid browser storage.
  }
  return { read: [], dismissed: [] };
}

export function FinanceNotifications({
  data,
  userId,
  onNavigate,
  openRequest = 0,
}: {
  data: BudgetData;
  userId: string;
  onNavigate: (tab: SidebarTab) => void;
  openRequest?: number;
}) {
  const reconciliation = data.reconciliation;
  const issue =
    reconciliation && reconciliation.state !== 'reconciled'
      ? {
          id: `checkpoint-${reconciliation.account}-${reconciliation.from}-${reconciliation.to}-${reconciliation.state}-${reconciliation.amount}`,
          title:
            reconciliation.state === 'invalid'
              ? 'Checkpoint mismatch needs review'
              : 'Checkpoint has an unexplained gap',
          detail: `${reconciliation.account} · ${reconciliation.from}${reconciliation.to ? ` to ${reconciliation.to}` : ''} · ${formatMoney(reconciliation.amount)}`,
        }
      : null;
  const [state, setState] = useState<NotificationState>(() => readState(userId));
  const [serverNotifications, setServerNotifications] = useState<ServerNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [checkpointsModalOpen, setCheckpointsModalOpen] = useState(false);
  const checkpointEntries = checkpointGaps(data.accounts, data.transactions, data.checkpoints);

  useEffect(() => setState(readState(userId)), [userId]);
  useEffect(() => {
    if (!openRequest) return;
    setClosing(false);
    setOpen(true);
  }, [openRequest]);
  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const response = await apiFetch('/api/notifications');
        if (!response.ok) throw new Error('Could not load notifications.');
        const records = (await response.json()) as ServerNotification[];
        if (!cancelled) setServerNotifications(records);
      } catch {
        if (!cancelled) setServerNotifications([]);
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [userId]);
  useEffect(() => {
    if (!closing) return;
    const timeout = window.setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 140);
    return () => window.clearTimeout(timeout);
  }, [closing]);
  const toggle = () => {
    if (open) setClosing(true);
    else {
      setClosing(false);
      setOpen(true);
    }
  };
  useEffect(() => {
    try {
      localStorage.setItem(storageKey(userId), JSON.stringify(state));
    } catch {
      // Notifications still work for this session when storage is unavailable.
    }
  }, [state, userId]);

  const visibleIssue = issue && !state.dismissed.includes(issue.id) ? issue : null;
  const unread =
    Number(Boolean(visibleIssue && !state.read.includes(visibleIssue.id))) +
    serverNotifications.filter((notification) => !notification.read).length;
  const markRead = () => {
    if (issue && !state.read.includes(issue.id))
      setState((current) => ({ ...current, read: [...current.read, issue.id] }));
  };
  const dismiss = () => {
    if (issue) setState((current) => ({ ...current, dismissed: [...current.dismissed, issue.id] }));
  };
  const updateServerNotification = async (
    notification: ServerNotification,
    action: 'read' | 'dismiss',
  ) => {
    const response = await apiFetch(`/api/notifications/${notification.id}/${action}`, {
      method: action === 'read' ? 'PATCH' : 'POST',
    });
    if (!response.ok) return;
    setServerNotifications((items) =>
      action === 'dismiss'
        ? items.filter((item) => item.id !== notification.id)
        : items.map((item) => (item.id === notification.id ? { ...item, read: true } : item)),
    );
  };
  const markAllRead = async () => {
    markRead();
    const response = await apiFetch('/api/notifications/read-all', { method: 'POST' });
    if (response.ok) {
      setServerNotifications((items) => items.map((item) => ({ ...item, read: true })));
    }
  };

  return (
    <div className="popover-wrap">
      <button
        className={`icon-button topbar-icon ${open ? 'is-active' : ''}`}
        type="button"
        onClick={toggle}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
      >
        <Bell size={17} />
        {unread > 0 && <span className="notification-dot" />}
      </button>
      {open && (
        <div className={`topbar-popover notification-popover ${closing ? 'is-closing' : ''}`}>
          <div className="popover-heading">
            <strong>Notifications</strong>
            {unread > 0 && (
              <button className="text-button" type="button" onClick={() => void markAllRead()}>
                Mark all read
              </button>
            )}
          </div>
          {visibleIssue ? (
            <div className="notification-item">
              <span className="notification-symbol warm">
                <AlertTriangle size={14} />
              </span>
              <div className="finance-notification-copy">
                <strong>{visibleIssue.title}</strong>
                <small>{visibleIssue.detail}</small>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    markRead();
                    setClosing(true);
                    setCheckpointsModalOpen(true);
                  }}
                >
                  Review checkpoints
                </button>
              </div>
              <button
                className="finance-notification-dismiss"
                type="button"
                onClick={dismiss}
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          ) : null}
          {serverNotifications.map((notification) => (
            <div className="notification-item" key={notification.id}>
              <span className="notification-symbol">
                <Bell size={14} />
              </span>
              <div className="finance-notification-copy">
                <strong>{notification.title}</strong>
                {notification.body && <small>{notification.body}</small>}
                {['receivable', 'budget', 'goal', 'account'].includes(
                  notification.targetKind ?? '',
                ) && (
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      void updateServerNotification(notification, 'read');
                      onNavigate(
                        notification.targetKind === 'receivable'
                          ? 'transactions'
                          : notification.targetKind === 'budget'
                            ? 'budgets'
                            : notification.targetKind === 'goal'
                              ? 'goals'
                              : 'settings',
                      );
                    }}
                  >
                    {notification.targetKind === 'receivable'
                      ? 'Review Money Lent'
                      : notification.targetKind === 'budget'
                        ? 'Review budget'
                        : notification.targetKind === 'goal'
                          ? 'Review goal'
                          : 'Review account'}
                  </button>
                )}
              </div>
              {!notification.read && (
                <button
                  className="text-button"
                  type="button"
                  onClick={() => void updateServerNotification(notification, 'read')}
                >
                  Mark read
                </button>
              )}
              <button
                className="finance-notification-dismiss"
                type="button"
                onClick={() => void updateServerNotification(notification, 'dismiss')}
                aria-label="Dismiss notification"
              >
                <X size={14} />
              </button>
            </div>
          ))}
          {!visibleIssue && !serverNotifications.length && (
            <div className="notification-item">
              <span className="notification-symbol">
                <Check size={14} />
              </span>
              <div>
                <strong>Nothing needs your attention</strong>
                <small>Unresolved reconciliation alerts and due reminders will show here.</small>
              </div>
            </div>
          )}
        </div>
      )}
      <Dialog open={checkpointsModalOpen} onOpenChange={setCheckpointsModalOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto bg-[var(--card)] text-[var(--foreground)] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Checkpoint mismatches</DialogTitle>
            <DialogDescription>
              Recorded account checkpoints and the unexplained gap between consecutive checkpoints.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {checkpointEntries.length ? (
              checkpointEntries.map((entry) => {
                const hasGap = Math.abs(entry.gap) >= 0.005;
                return (
                  <div
                    key={entry.checkpoint.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--soft)] px-3 py-2.5 text-sm"
                  >
                    <div>
                      <div className="font-medium">
                        {entry.checkpoint.account} · {entry.checkpoint.date}
                      </div>
                      <div className="text-xs text-[var(--muted)]">
                        {entry.previousDate
                          ? `Since ${entry.previousDate}`
                          : 'Since opening balance'}{' '}
                        · Expected {formatMoney(entry.expectedBalance)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-semibold">
                        {formatMoney(entry.checkpoint.balance)}
                      </div>
                      <div
                        className={
                          hasGap
                            ? 'text-xs font-medium text-[var(--danger)]'
                            : 'text-xs text-[var(--muted)]'
                        }
                      >
                        {hasGap
                          ? `Gap ${entry.gap > 0 ? '+' : '-'}${formatMoney(Math.abs(entry.gap))}`
                          : 'Reconciled'}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-sm text-[var(--muted)]">No checkpoints recorded yet.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
