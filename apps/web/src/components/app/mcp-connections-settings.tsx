import { useEffect, useState } from 'react';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { apiRequest } from '../../api/client';

type ConnectedToken = {
  id: string;
  client_id: string;
  client_name: string;
  can_read: boolean;
  can_write: boolean;
  can_delete: boolean;
  account_ids: string[];
  last_used_at?: string;
  created?: string;
};

type AccountRef = {
  id: string;
  name: string;
};

export function McpConnectionsSettings({
  accounts,
  onMessage,
}: {
  accounts: AccountRef[];
  onMessage: (message: string) => void;
}) {
  const [tokens, setTokens] = useState<ConnectedToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revokingId, setRevokingId] = useState('');

  const accountNames = new Map(accounts.map((account) => [account.id, account.name]));

  useEffect(() => {
    let active = true;
    apiRequest<ConnectedToken[]>('/api/oauth/tokens')
      .then((rows) => {
        if (active) setTokens(rows);
      })
      .catch(() => {
        if (active) setError('Could not load connected MCP clients.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function revoke(id: string) {
    setRevokingId(id);
    setError('');
    try {
      await apiRequest(`/api/oauth/tokens/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setTokens((current) => current.filter((token) => token.id !== id));
      onMessage('MCP client access revoked.');
    } catch {
      setError('Could not revoke MCP client.');
    } finally {
      setRevokingId('');
    }
  }

  const mcpEndpoint = `${window.location.origin}/mcp`;

  return (
    <article className="panel settings-card">
      <div className="small-panel-icon">
        <ShieldCheck size={17} />
      </div>
      <div className="min-w-0 flex-1 space-y-3">
        <div>
          <h3>Connected MCP clients</h3>
          <p>
            External AI tools can connect to <code>{mcpEndpoint}</code> with OAuth 2.1 and
            per-account permissions.
          </p>
        </div>

        {loading && <p className="text-sm text-muted-foreground">Loading connections…</p>}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        {!loading && tokens.length === 0 && !error && (
          <p className="text-sm text-muted-foreground">No MCP clients are connected yet.</p>
        )}

        {tokens.length > 0 && (
          <div className="divide-y rounded-lg border border-border">
            {tokens.map((token) => {
              const perms = [
                token.can_read && 'Read',
                token.can_write && 'Write',
                token.can_delete && 'Delete',
              ].filter(Boolean) as string[];
              const scopedNames = token.account_ids
                .map((id) => accountNames.get(id) ?? id)
                .join(', ');
              return (
                <div
                  key={token.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm font-medium text-foreground">
                        {token.client_name || 'MCP Client'}
                      </strong>
                      {perms.map((perm) => (
                        <span
                          key={perm}
                          className="rounded border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          {perm}
                        </span>
                      ))}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      Accounts: {scopedNames || 'None'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="button"
                    disabled={revokingId === token.id}
                    onClick={() => void revoke(token.id)}
                  >
                    <Trash2 size={14} /> {revokingId === token.id ? 'Revoking…' : 'Revoke'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );
}
