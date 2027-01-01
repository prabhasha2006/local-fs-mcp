import { ArrowUp01Icon, Cancel01Icon, Delete02Icon, Tick02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight, Redo2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { diffLines } from 'diff';
import type { Change, Command, Root } from '../../../shared/types';
import { CommandRow } from './Commands';
import type { Run } from '../App';
import { DiffView } from '../components/DiffView';
import { Toggle } from '../components/Toggle';
import Swal from 'sweetalert2';

const name = (p: string) => p.split(/[/\\]/).pop();

const relativePath = (filePath: string, roots: Root[]) => {
  const file = filePath.replace(/\\/g, '/').replace(/\/$/, '');
  const root = [...roots]
    .map((r) => r.path.replace(/\\/g, '/').replace(/\/$/, ''))
    .filter((p) => file.toLowerCase().startsWith(`${p.toLowerCase()}/`) || file.toLowerCase() === p.toLowerCase())
    .sort((a, b) => b.length - a.length)[0];

  return root ? file.slice(root.length) || '/' : filePath;
};
/* const kind2 = (c: Change) =>
  c.proposed === null ? ['Delete', 'border border-red-400/30 bg-red-400/10 text-red-200']
  : c.base === null ? ['Create', 'border border-emerald-400/30 bg-emerald-400/10 text-emerald-200']
  : ['Edit', 'border border-sky-400/30 bg-sky-400/10 text-sky-200']; */
const kind = (c: Change) =>
  c.operation === 'upload' ? ['Create', 'bg-emerald-400/30 text-emerald-300']
    : c.operation === 'rename' ? ['Edit', 'bg-indigo-400/30 text-indigo-300']
    : c.proposed === null ? ['Delete', 'bg-red-400/30 text-red-300']
    : c.base === null ? ['Create', 'bg-emerald-400/30 text-emerald-300']
      : ['Edit', 'bg-indigo-400/30 text-indigo-300'];
const Badge = ({ c }: { c: Change }) =>
  <span className={`w-11 shrink-0 rounded px-1 py-0.5 text-center text-xs font-medium ${kind(c)[1]}`}>{kind(c)[0]}</span>;

function DiffSummary({ c }: { c: Change }) {
  if (c.operation === 'upload') return <span className="text-[11px] tabular-nums text-emerald-300">{Math.ceil((c.size ?? 0) / 1024)} KB</span>;
  const parts = diffLines(c.base ?? '', c.proposed ?? '');
  const count = (value: string) => value ? value.split('\n').length - (value.endsWith('\n') ? 1 : 0) : 0;
  const added = parts.filter((part) => part.added).reduce((total, part) => total + count(part.value), 0);
  const removed = parts.filter((part) => part.removed).reduce((total, part) => total + count(part.value), 0);

  return (
    <div className="flex shrink-0 items-center gap-1 text-[11px] font-medium tabular-nums">
      <span className={`rounded bg-emerald-500/20 px-2 py-0.5 text-emerald-400 ${!added && 'invisible'}`}>+{added}</span>
      <span className={`rounded bg-red-500/20 px-2 py-0.5 text-rose-400 ${!removed && 'invisible'}`}>-{removed}</span>
    </div>
  );
}

function Pending({ c, run }: { c: Change; run: Run }) {
  const [reason, setReason] = useState('');
  const review = (accept: boolean) =>
    run(`/changes/${c.id}`, 'POST', { accept, seen: c.updatedAt, reason: (!accept && reason) || undefined });

  return (
    <article className="card overflow-hidden">
      <header className="flex items-start gap-3 p-3">
        <Badge c={c} />
        <div className="min-w-0">
          <h3 className="font-medium">{c.operation === 'rename' ? <span className="inline-flex min-w-0 items-center gap-1"><span className="truncate">{name(c.path)}</span><ArrowRight size={13} className="shrink-0 text-[#888]" /><span className="truncate">{name(c.targetPath ?? '')}</span></span> : name(c.path)}</h3>
          <p className="muted break-all text-xs">{c.path}</p>
        </div>
        <div className="ml-auto flex items-center gap-1 pr-1">
          <DiffSummary c={c} />
        </div>
      </header>
      {c.operation === 'upload' ? (
        <p className="border-t border-white/[0.08] bg-[#0d0d0d] px-4 py-4 text-sm text-[#999]">New binary file, {c.size?.toLocaleString()} bytes. No text preview.</p>
      ) : c.operation === 'rename' ? (
        <div className="space-y-2 border-t border-white/[0.08] bg-[#0d0d0d] px-4 py-4 text-sm">
          <p className="text-[#999]">Rename {c.entityType === 'directory' ? 'folder' : 'file'}</p>
          <p className="break-all text-[#ddd]">{c.path}</p>
          <p className="text-[#777]">to</p>
          <p className="break-all text-violet-200">{c.targetPath}</p>
        </div>
      ) : <DiffView before={c.base ?? ''} after={c.proposed ?? ''} />}
      <footer className="flex flex-wrap gap-2 p-3">
        <input className="min-w-40 flex-1 border-none" aria-label="Reason for rejecting" placeholder="Reason for rejecting (optional)"
          value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className='border-none' onClick={() => review(false)}><HugeiconsIcon icon={Cancel01Icon} size={16} />Reject</button>
        {!reason && <button className="primary" onClick={() => review(true)}><HugeiconsIcon icon={Tick02Icon} size={16} />Accept</button>}
      </footer>
    </article>
  );
}

export function Changes({ changes, commands, roots, run, onUndo, onRedo, onClearHistory }: { changes: Change[]; commands: Command[]; roots: Root[]; run: Run; onUndo: () => void; onRedo: () => void; onClearHistory: () => void }) {
  const open = changes.filter((c) => c.status === 'pending');
  const done = changes.filter((c) => c.status !== 'pending');
  const asked = commands.filter((c) => c.status === 'pending');
  const ran = commands.filter((c) => c.status !== 'pending');
  const history = [
    ...done.map((c) => ({ time: c.reviewedAt ?? c.updatedAt, row: <History key={c.id} c={c} roots={roots} /> })),
    ...ran.map((c) => ({ time: c.createdAt, row: <CommandRow key={c.id} c={c} roots={roots} run={run} /> })),
  ].sort((a, b) => b.time - a.time);
  const lastAccepted = changes
    .filter((c) => c.status === 'accepted')
    .sort((a, b) => (b.reviewedAt ?? b.updatedAt) - (a.reviewedAt ?? a.updatedAt))[0];
  const lastUndone = changes
    .filter((c) => c.status === 'undone')
    .sort((a, b) => (b.reviewedAt ?? b.updatedAt) - (a.reviewedAt ?? a.updatedAt))[0];

  const acceptAll = async () => {
    const items = open.map((c) => ({ id: c.id, seen: c.updatedAt }));
    const result = await Swal.fire({
      icon: 'question',
      title: 'Accept all pending changes?',
      text: `${items.length} pending changes will be accepted.`,
      showCancelButton: true,
      confirmButtonText: 'Accept all',
      cancelButtonText: 'Cancel',
      background: '#151515',
      color: '#fff',
    });
    if (result.isConfirmed) run('/accept-all', 'POST', { items });
  };
  const undoLast = () => {
    if (lastAccepted) {
      onUndo();
      run('/changes/undo-last', 'POST', undefined);
    }
  }
  const redoLast = () => {
    if (lastUndone) {
      onRedo();
      run('/changes/redo-last', 'POST', undefined);
    }
  };
  const clear = async () => {
    const result = await Swal.fire({
      icon: 'warning',
      title: 'Clear change history?',
      text: 'Files and pending changes will stay as they are.',
      showCancelButton: true,
      confirmButtonText: 'Clear history',
      cancelButtonText: 'Cancel',
      confirmButtonColor: '#dc2626',
      background: '#151515',
      color: '#fff',
    });
    if (result.isConfirmed) {
      onClearHistory();
      run('/changes', 'DELETE', undefined);
    }
  };

  return (
    <section className="h-full min-h-0 min-w-0 space-y-4 overflow-y-auto pr-1">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.3] pb-4">
        <div>
          {/* <p className="eyebrow mb-1">INBOX</p> */}
          <h2 className="heading">Waiting for review <span className="ml-1 text-[#777]">({open.length + asked.length})</span></h2>
        </div>
        {open.length > 0 && (
          <button className="primary" onClick={acceptAll}><HugeiconsIcon icon={Tick02Icon} size={16} />Accept all</button>
        )}
      </div>
      {/* {!open.length && <p className="card muted p-8 text-center">All caught up. New proposals from Claude appear here.</p>} */}
      {asked.length > 0 && <ul>{asked.map((c) => <CommandRow key={c.id} c={c} roots={roots} run={run} />)}</ul>}
      {open.map((c) => <Pending key={c.id} c={c} run={run} />)}

      {history.length > 0 && (
        <section className="mt-10 space-y-3">
          <div className="flex items-end justify-between gap-3 border-b border-white/[0.3] pb-3">
            <div>
              {/* <p className="eyebrow mb-1">ACTIVITY</p> */}
              <h2 className="heading text-base">History <span className="ml-1 text-[#999]">({history.length})</span></h2>
            </div>
            <div className="flex items-center gap-1">
              {lastAccepted && <button className="!min-h-8 !border-0 !px-3 !text-xs hover:!border-0 focus-visible:!border-0" onClick={undoLast}><Undo2 size={15} />Undo</button>}
              {lastUndone && <button className="!min-h-8 !border-0 !px-3 !text-xs hover:!border-0 focus-visible:!border-0" onClick={redoLast}><Redo2 size={15} />Redo</button>}
              <button className="!min-h-8 !border-0 !px-3 !text-xs hover:!border-0 focus-visible:!border-0" onClick={clear}><HugeiconsIcon icon={Delete02Icon} size={15} />Clear</button>
            </div>
          </div>
          <ul className="overflow-hidden">
            {history.map((h) => h.row)}
          </ul>
        </section>
      )}
    </section>
  );
}

/** The diff is computed only while the row is open, so a long history stays fast. */
function History({ c, roots }: { c: Change; roots: Root[] }) {
  const [open, setOpen] = useState(false);
  const [fullCode, setFullCode] = useState(false);

  return (
    <li className={open ? 'bg-white/[0.035]' : 'transition-colors hover:bg-white/[0.025]'}>
      <div className="grid min-w-0 grid-cols-[44px_minmax(0,1fr)_64px_68px_20px_100px] items-center gap-3 py-1.5">
        <Badge c={c} />
        <span className="min-w-0 truncate text-[13px] font-medium text-[#ededed]" title={c.path}>{c.operation === 'rename' ? <span className="inline-flex min-w-0 items-center gap-1"><span className="truncate">{name(c.path)}</span><ArrowRight size={13} className="shrink-0 text-[#888]" /><span className="truncate">{name(c.targetPath ?? '')}</span></span> : name(c.path)} {!open && <span className="ml-2 text-xs text-[#777]">{relativePath(c.path, roots)}</span>}</span>
        <div className="flex w-16 justify-end">{c.operation === 'rename' ? <span className="text-[11px] text-violet-300">{c.entityType}</span> : <DiffSummary c={c} />}</div>
        <span className="w-[68px] text-right text-[11px] tabular-nums text-[#888]" title={new Date(c.reviewedAt ?? c.updatedAt).toLocaleString()}>
          {new Date(c.reviewedAt ?? c.updatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
        </span>
        <span
          className={`flex w-5 items-center justify-center ${c.status === 'accepted' ? 'text-emerald-300' : c.status === 'undone' ? 'text-amber-300' : 'text-red-300'}`}
          title={c.status === 'undone' ? 'Undone' : c.auto ? 'Auto-accepted' : c.status === 'accepted' ? 'Accepted' : 'Rejected'}
          aria-label={c.status === 'undone' ? 'Undone' : c.auto ? 'Auto-accepted' : c.status === 'accepted' ? 'Accepted' : 'Rejected'}
        >
          <HugeiconsIcon icon={c.status === 'accepted' ? Tick02Icon : Cancel01Icon} size={17} />
        </span>
        <button className="w-[100px] shrink-0 !min-h-8 !border-0 !px-2 !text-xs hover:!border-0 focus-visible:!border-0" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide details' : c.operation === 'rename' ? 'Show details' : 'Show diff'}
        </button>
      </div>
      {open && (
        <div className="border-t border-white/[0.08] bg-[#0d0d0d] px-4 py-3">
          <p className="mb-3 break-all text-xs leading-relaxed text-[#aaa]">
            <div className="flex items-end gap-3 break-all">
              <span className="text-[#777]">File</span> {c.path}
              <div className="ml-auto flex items-center gap-2 whitespace-nowrap text-[#999]">
                <span>View full code</span>
                <Toggle checked={fullCode} label="View full code" onChange={() => setFullCode((value) => !value)} />
              </div>
            </div>
            {c.reason && <span className="block mt-1"><span className="text-[#777]">Reason</span> {c.reason}</span>}
          </p>
          {c.operation === 'upload' ? (
            <p className="text-xs text-[#bbb]">Binary file, {c.size?.toLocaleString()} bytes</p>
          ) : c.operation === 'rename' ? (
            <div className="space-y-2 break-all text-xs text-[#bbb]">
              <p><span className="text-[#777]">From</span> {c.path}</p>
              <p><span className="text-[#777]">To</span> {c.targetPath}</p>
              <p className="text-violet-300">{c.entityType === 'directory' ? 'Folder and all its contents' : 'File contents unchanged'}</p>
            </div>
          ) : <DiffView before={c.base ?? ''} after={c.proposed ?? ''} compact={!fullCode} />}
        </div>
      )}
    </li>
  );
}
