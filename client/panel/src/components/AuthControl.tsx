import { Key01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import type { AuthMode } from '../../../shared/types';
import type { Run } from '../App';
import { api } from '../lib/api';

export function AuthControl({ mode, run, onError, hideCopy = false }: { mode: AuthMode; run: Run; onError: (e: Error) => void; hideCopy?: boolean }) {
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
      <div className="pr-3 flex items-center rounded-full secondary">
        <span className="pl-2 flex size-9 shrink-0 items-center justify-center" title="Authentication" aria-label="Authentication">
          <HugeiconsIcon icon={Key01Icon} size={17} />
        </span>
        <select className="cursor-pointer h-9.5 min-w-[190px] bg-transparent border-0 pl-0" aria-label="Authentication" value={mode} onChange={(e) => change(e.target.value as AuthMode)}>
          <option value="oauth">OAuth sign-in</option>
          <option value="bearer">API key header</option>
          <option value="url">Secret URL</option>
          {/* <option value="none">No auth (unsafe)</option> */}
        </select>
      </div>
      {mode !== 'none' && !hideCopy && (
        <button className='secondary' onClick={() => {
          if (confirm('Regenerate the key? Connected clients stop working until you give them the new one.')) run('/token', 'POST', undefined);
        }}><RefreshCw size={15} />Regenerate</button>
      )}
      {mode !== 'none' && !hideCopy && (
        <button className='secondary' onClick={copy}>{copied ? 'Copied' : mode === 'url' ? 'Copy secret path' : 'Copy API key'}</button>
      )}
    </div>
  );
}
