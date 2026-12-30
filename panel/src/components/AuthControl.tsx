import { useState } from 'react';
import type { AuthMode } from '../../../shared/types';
import type { Run } from '../App';
import { api } from '../lib/api';

export function AuthControl({ mode, run, onError }: { mode: AuthMode; run: Run; onError: (e: Error) => void }) {
  const [copied, setCopied] = useState(false);

  const change = (next: AuthMode) => {
    if (next === 'none' && !confirm('Remove auth? Anyone with your tunnel URL can read your shared folders and propose changes. Auto-accept is paused while auth is off.')) return;
    run('/auth', 'PUT', { mode: next });
  };

  const copy = async () => {
    try {
      const { token } = await api<{ token: string }>('/token');
      await navigator.clipboard.writeText(mode === 'url' ? `/mcp/${token}` : token);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      onError(e as Error);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select className="rounded-lg border border-slate-300 bg-white p-2 text-sm dark:border-slate-600 dark:bg-slate-800"
        aria-label="Authentication" value={mode} onChange={(e) => change(e.target.value as AuthMode)}>
        <option value="bearer">API key header (Claude)</option>
        <option value="url">Secret URL (ChatGPT)</option>
        <option value="none">No auth (unsafe)</option>
      </select>
      {mode !== 'none' && (
        <button onClick={copy}>{copied ? 'Copied' : mode === 'url' ? 'Copy secret path' : 'Copy API key'}</button>
      )}
    </div>
  );
}
