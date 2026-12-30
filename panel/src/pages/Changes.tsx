import { Cancel01Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useState } from 'react';
import type { Change } from '../../../shared/types';
import type { Run } from '../App';
import { DiffView } from '../components/DiffView';

const name = (p: string) => p.split(/[/\\]/).pop();
const kind = (c: Change) =>
  c.proposed === null ? ['Delete', 'text-red-600 bg-red-500/10']
  : c.base === null ? ['Create', 'text-emerald-600 bg-emerald-500/10']
  : ['Edit', 'text-indigo-600 dark:text-indigo-300 bg-indigo-500/10'];
const Badge = ({ c }: { c: Change }) =>
  <span className={`rounded px-2 py-0.5 text-xs font-medium ${kind(c)[1]}`}>{kind(c)[0]}</span>;

function Pending({ c, run }: { c: Change; run: Run }) {
  const [reason, setReason] = useState('');
  const review = (accept: boolean) =>
    run(`/changes/${c.id}`, 'POST', { accept, seen: c.updatedAt, reason: (!accept && reason) || undefined });

  return (
    <article className="card overflow-hidden">
      <header className="flex items-start gap-3 p-3">
        <Badge c={c} />
        <div className="min-w-0">
          <h3 className="font-medium">{name(c.path)}</h3>
          <p className="muted break-all text-xs">{c.path}</p>
        </div>
      </header>
      <DiffView before={c.base ?? ''} after={c.proposed ?? ''} />
      <footer className="flex flex-wrap gap-2 p-3">
        <input className="min-w-40 flex-1" aria-label="Reason for rejecting" placeholder="Reason for rejecting (optional)"
          value={reason} onChange={(e) => setReason(e.target.value)} />
        <button onClick={() => review(false)}><HugeiconsIcon icon={Cancel01Icon} size={16} />Reject</button>
        <button className="primary" onClick={() => review(true)}><HugeiconsIcon icon={Tick02Icon} size={16} />Accept</button>
      </footer>
    </article>
  );
}

export function Changes({ changes, run }: { changes: Change[]; run: Run }) {
  const open = changes.filter((c) => c.status === 'pending');
  const done = changes.filter((c) => c.status !== 'pending').reverse();

  const acceptAll = () => {
    const items = open.map((c) => ({ id: c.id, seen: c.updatedAt }));
    if (confirm(`Accept all ${items.length} pending changes?`)) run('/accept-all', 'POST', { items });
  };
  const clear = () => {
    if (confirm('Clear change history? Files and pending changes stay as they are.')) run('/changes', 'DELETE', undefined);
  };

  return (
    <section className="min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="heading">Waiting for review ({open.length})</h2>
        {open.length > 0 && (
          <button className="primary" onClick={acceptAll}><HugeiconsIcon icon={Tick02Icon} size={16} />Accept all</button>
        )}
      </div>
      {!open.length && <p className="card muted p-8 text-center">All caught up. New proposals from Claude appear here.</p>}
      {open.map((c) => <Pending key={c.id} c={c} run={run} />)}

      {done.length > 0 && (
        <div className="flex items-center justify-between gap-3 pt-4">
          <h2 className="heading">History ({done.length})</h2>
          <button onClick={clear}>Clear history</button>
        </div>
      )}
      {done.length > 0 && (
        <ul className="card divide-y divide-slate-200 dark:divide-slate-700">
          {done.map((c) => <History key={c.id} c={c} />)}
        </ul>
      )}
    </section>
  );
}

/** The diff is computed only while the row is open, so a long history stays fast. */
function History({ c }: { c: Change }) {
  const [open, setOpen] = useState(false);

  return (
    <li className="text-sm">
      <button className="!flex w-full !justify-start !border-0 !bg-transparent items-center gap-3 p-2.5 text-left"
        aria-expanded={open} onClick={() => setOpen(!open)}>
        <Badge c={c} />
        <span className="min-w-0 flex-1 truncate" title={c.path}>{name(c.path)}</span>
        <span className="muted">{c.auto ? 'Auto-accepted' : c.status === 'accepted' ? 'Accepted' : 'Rejected'}</span>
        <span className="muted">{open ? 'Hide diff' : 'View diff'}</span>
      </button>
      {open && (
        <>
          <p className="muted break-all px-2.5 pb-2 text-xs">{c.path}{c.reason && ` · Reason: ${c.reason}`}</p>
          <DiffView before={c.base ?? ''} after={c.proposed ?? ''} />
        </>
      )}
    </li>
  );
}
