import { Cancel01Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Clock, Square } from 'lucide-react';
import { useState } from 'react';
import type { Command, Root } from '../../../shared/types';
import type { Run } from '../App';

const where = (cwd: string, roots: Root[]) => {
  const root = roots.filter((r) => cwd.startsWith(r.path)).sort((a, b) => b.path.length - a.path.length)[0];
  return root ? cwd.slice(root.path.length).replace(/\\/g, '/') || '/' : cwd;
};
const color = { pending: 'text-amber-300', running: 'text-sky-300', done: 'text-emerald-300', failed: 'text-red-300', rejected: 'text-red-300', stopped: 'text-amber-300' };

export function CommandRow({ c, roots, run }: { c: Command; roots: Root[]; run: Run }) {
  const [open, setOpen] = useState(false);
  const pending = c.status === 'pending';
  const root = roots.filter((r) => c.cwd.startsWith(r.path)).sort((a, b) => b.path.length - a.path.length)[0];
  const canRemember = !!root?.autoRun && !!root.onlyAllowed;
  return (
    <li className="py-1.5">
      <div className="grid min-w-0 grid-cols-[44px_minmax(0,1fr)_64px_68px_20px_100px] items-center gap-3">
        <span className={`w-11 shrink-0 rounded px-1 py-0.5 text-center text-xs font-medium ${c.shell === 'powershell' ? 'bg-sky-400/20 text-sky-300' : 'bg-amber-400/20 text-amber-300'}`}>{c.shell === 'powershell' ? 'PS' : 'Cmd'}</span>
        <span className="min-w-0 truncate font-mono text-[13px]" title={c.cwd}>
          {c.command} <span className="ml-2 text-xs text-[#777]">{where(c.cwd, roots)}</span>
        </span>
        <span className="w-16" />
        <span className="w-[68px] text-right text-[11px] tabular-nums text-[#888]">
          {new Date(c.createdAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
        </span>
        <span className={`flex w-5 items-center justify-center ${color[c.status]}`} title={c.status} aria-label={c.status}>
          {c.status === 'running' ? (
              <span className="flex gap-0.5">
                {[0, 200, 400].map((delay) => <span key={delay} className="size-1 animate-pulse rounded-full bg-current" style={{ animationDelay: `${delay}ms`, animationDuration: '1.2s' }} />)}
              </span>
            )
            : c.status === 'pending' ? <Clock size={17} />
            : c.status === 'stopped' ? <Square size={15} />
            : <HugeiconsIcon icon={c.status === 'done' ? Tick02Icon : Cancel01Icon} size={17} />}
        </span>
        <div className="w-[100px]">
          {c.status === 'running'
            ? <button className="w-full shrink-0 !min-h-8 !border-0 !px-2 !text-xs !text-rose-400 hover:!border-0 focus-visible:!border-0" onClick={() => run(`/commands/${c.id}/stop`, 'POST', undefined)}>Stop</button>
            : !pending && <button className="w-full shrink-0 !min-h-8 !border-0 !px-2 !text-xs hover:!border-0 focus-visible:!border-0" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide output' : 'Show output'}</button>}
        </div>
      </div>
      {pending && (
        <div className="card mt-2 space-y-2 p-3">
          <p className="muted break-all text-xs">{c.cwd}</p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all text-xs">{c.command}{c.script && `\n\n${c.script}`}</pre>
          <div className="flex justify-end gap-2">
            <button onClick={() => run(`/commands/${c.id}`, 'POST', { accept: false })}>Reject</button>
            {canRemember && (
              <button onClick={() => run(`/commands/${c.id}`, 'POST', { accept: true, remember: true })}>Allow this command</button>
            )}
            <button className="primary" onClick={() => run(`/commands/${c.id}`, 'POST', { accept: true })}>Run</button>
          </div>
        </div>
      )}
      {open && !pending && (
        <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all bg-[#0d0d0d] p-3 text-xs">{c.output || '(no output)'}</pre>
      )}
    </li>
  );
}

