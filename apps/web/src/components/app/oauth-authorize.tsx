import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Landmark, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../api/client';
import { pb } from '../../api/pocketbase';
import { Checkbox } from '../ui/checkbox';

type AuthorizeAccount = {
  id: string;
  name: string;
  type: string;
  currency: string;
  balance: number;
};

type AuthorizeContext = {
  client: {
    client_id: string;
    client_name: string;
  };
  redirect_uri: string;
  accounts: AuthorizeAccount[];
};

type PermissionKey = 'read' | 'write' | 'delete';

const permissionRows: Array<{
  key: PermissionKey;
  label: string;
  description: string;
}> = [
  {
    key: 'read',
    label: 'Read',
    description: 'View selected accounts, balances, and transactions',
  },
  {
    key: 'write',
    label: 'Write',
    description: 'Create and update transactions on selected accounts',
  },
  {
    key: 'delete',
    label: 'Delete',
    description: 'Delete transactions on selected accounts',
  },
];

function parseInitialPermissions(scopeParam: string): Record<PermissionKey, boolean> {
  const tokens = scopeParam
    .split(/[\s,]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) {
    return { read: true, write: false, delete: false };
  }
  return {
    read: tokens.includes('read'),
    write: tokens.includes('write'),
    delete: tokens.includes('delete'),
  };
}

function formatBalance(balance: number, currency: string) {
  const code = currency || 'USD';
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
    }).format(balance);
  } catch {
    return `${balance.toFixed(2)} ${code}`;
  }
}

export function OAuthAuthorizePage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const clientId = params.get('client_id') ?? '';
  const redirectUri = params.get('redirect_uri') ?? '';
  const responseType = params.get('response_type') ?? 'code';
  const codeChallenge = params.get('code_challenge') ?? '';
  const codeChallengeMethod = params.get('code_challenge_method') ?? '';
  const state = params.get('state') ?? '';
  const scopeParam = params.get('scope') ?? '';

  const [context, setContext] = useState<AuthorizeContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [permissions, setPermissions] = useState<Record<PermissionKey, boolean>>(() =>
    parseInitialPermissions(scopeParam),
  );
  const [selectedAccounts, setSelectedAccounts] = useState<Set<string>>(() => new Set());

  const hasValidParams =
    responseType === 'code' &&
    Boolean(clientId) &&
    Boolean(redirectUri) &&
    Boolean(codeChallenge) &&
    codeChallengeMethod.toUpperCase() === 'S256';

  useEffect(() => {
    if (!pb.authStore.isValid) {
      const returnTo = `${window.location.pathname}${window.location.search}`;
      window.location.replace(`/auth/login?redirect=${encodeURIComponent(returnTo)}`);
      return;
    }
    if (!hasValidParams) {
      setError(
        'Invalid authorization request. Expected response_type=code, client_id, redirect_uri, and PKCE S256 code_challenge.',
      );
      setLoading(false);
      return;
    }

    const query = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
    });
    apiRequest<AuthorizeContext>(`/api/oauth/authorize/context?${query.toString()}`)
      .then((result) => {
        setContext(result);
        setSelectedAccounts(new Set(result.accounts.map((account) => account.id)));
      })
      .catch((caught) => {
        setError(
          caught instanceof Error ? caught.message : 'Could not load authorization request.',
        );
      })
      .finally(() => setLoading(false));
  }, [clientId, redirectUri, hasValidParams]);

  const anyPermissionSelected = permissions.read || permissions.write || permissions.delete;
  const accounts = context?.accounts ?? [];
  const allAccountsSelected =
    accounts.length > 0 && accounts.every((account) => selectedAccounts.has(account.id));
  const canApprove =
    Boolean(context) &&
    !submitting &&
    anyPermissionSelected &&
    selectedAccounts.size > 0;

  function togglePermission(key: PermissionKey, checked: boolean) {
    setPermissions((current) => ({ ...current, [key]: checked }));
  }

  function toggleAccount(accountId: string, checked: boolean) {
    setSelectedAccounts((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(accountId);
      } else {
        next.delete(accountId);
      }
      return next;
    });
  }

  function toggleAllAccounts() {
    if (allAccountsSelected) {
      setSelectedAccounts(new Set());
    } else {
      setSelectedAccounts(new Set(accounts.map((account) => account.id)));
    }
  }

  async function approve() {
    if (!canApprove || !context) return;
    setSubmitting(true);
    setError('');
    try {
      const result = await apiRequest<{ redirect_url: string }>('/api/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          redirect_uri: redirectUri,
          code_challenge: codeChallenge,
          code_challenge_method: codeChallengeMethod,
          state,
          can_read: permissions.read,
          can_write: permissions.write,
          can_delete: permissions.delete,
          account_ids: [...selectedAccounts],
        }),
      });
      window.location.assign(result.redirect_url);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not authorize client.');
      setSubmitting(false);
    }
  }

  function deny() {
    if (!redirectUri) return;
    try {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      if (state) target.searchParams.set('state', state);
      window.location.assign(target.toString());
    } catch {
      setError('Invalid redirect URI.');
    }
  }

  return (
    <main className="auth-screen">
      <section className="w-full max-w-[480px] rounded-xl border border-border bg-card p-6 shadow-sm space-y-5">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-foreground">
            <ShieldCheck size={20} />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold leading-tight tracking-tight text-foreground">
              {context ? `Authorize ${context.client.client_name}` : 'Authorize MCP access'}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Choose the permission levels and bank accounts this client can access.
            </p>
          </div>
        </div>

        {loading && <p className="text-sm text-muted-foreground">Loading request…</p>}

        {error && (
          <p role="alert" className="auth-error">
            {error}
          </p>
        )}

        {context && !loading && (
          <div className="space-y-5">
            <fieldset className="space-y-2 border-0 p-0">
              <legend className="mb-2 text-sm font-medium text-foreground">
                Permission level
              </legend>
              <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-background">
                {permissionRows.map((row) => {
                  const id = `oauth-perm-${row.key}`;
                  const checked = permissions[row.key];
                  return (
                    <label
                      key={row.key}
                      htmlFor={id}
                      className="flex cursor-pointer items-center gap-3 px-3.5 py-3 transition-colors hover:bg-muted/60"
                    >
                      <Checkbox
                        id={id}
                        checked={checked}
                        onCheckedChange={(next) => togglePermission(row.key, next === true)}
                        className="shrink-0"
                      />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-sm font-medium leading-tight text-foreground">
                          {row.label}
                        </span>
                        <span className="text-xs leading-snug text-muted-foreground">
                          {row.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="space-y-2 border-0 p-0">
              <div className="flex items-center justify-between">
                <legend className="text-sm font-medium text-foreground">Bank accounts</legend>
                {accounts.length > 1 && (
                  <button
                    type="button"
                    className="text-xs font-medium text-primary hover:underline"
                    onClick={toggleAllAccounts}
                  >
                    {allAccountsSelected ? 'Clear all' : 'Select all'}
                  </button>
                )}
              </div>

              {accounts.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                  No bank accounts found.{' '}
                  <Link to="/" className="font-medium text-primary underline">
                    Create an account
                  </Link>{' '}
                  before authorizing an MCP client.
                </div>
              ) : (
                <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-background">
                  {accounts.map((account) => {
                    const id = `oauth-account-${account.id}`;
                    const checked = selectedAccounts.has(account.id);
                    return (
                      <label
                        key={account.id}
                        htmlFor={id}
                        className="flex cursor-pointer items-center justify-between gap-3 px-3.5 py-3 transition-colors hover:bg-muted/60"
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <Checkbox
                            id={id}
                            checked={checked}
                            onCheckedChange={(next) => toggleAccount(account.id, next === true)}
                            className="shrink-0"
                          />
                          <Landmark size={15} className="shrink-0 text-muted-foreground" />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium leading-tight text-foreground">
                              {account.name}
                            </span>
                            <span className="block text-xs capitalize text-muted-foreground">
                              {account.type || 'Account'}
                              {account.currency ? ` · ${account.currency}` : ''}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-medium tabular-nums text-foreground">
                          {formatBalance(account.balance, account.currency)}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>

            {(!anyPermissionSelected || (accounts.length > 0 && selectedAccounts.size === 0)) && (
              <p className="text-xs text-amber-700 dark:text-amber-400" role="status">
                {!anyPermissionSelected
                  ? 'Select at least one permission level to continue.'
                  : 'Select at least one bank account to continue.'}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
              <button type="button" className="button" onClick={deny} disabled={submitting}>
                Deny
              </button>
              <button
                type="button"
                className="button button-primary"
                onClick={() => void approve()}
                disabled={!canApprove}
              >
                {submitting ? 'Authorizing…' : 'Approve access'}
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
