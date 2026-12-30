import { ArrowUp01Icon, Delete02Icon, Folder01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useRef, useState } from 'react';
import type { AuthMode, Mode, Root } from '../../../shared/types';
import type { Run } from '../App';
import { api } from '../lib/api';

type Listing = { dir: string; parent: string; folders: string[] };
const name = (p: string) => p.split(/[/\\]/).filter(Boolean).pop() ?? p;

export function Folders({ roots, run, onError, auth }: { roots: Root[]; run: Run; onError: (e: Error) => void; auth: AuthMode }) {
  const [dir, setDir] = useState('');
  const [listing, setListing] = useState<Listing>();
  const rootOrder = useRef<string[]>([]);

  for (const root of roots) {
    if (!rootOrder.current.includes(root.path)) rootOrder.current.push(root.path);
  }
  rootOrder.current = rootOrder.current.filter((path) => roots.some((root) => root.path === path));
  const orderedRoots = [...roots].sort(
    (a, b) => rootOrder.current.indexOf(a.path) - rootOrder.current.indexOf(b.path)
  );

  const browse = (target: string) =>
    api<Listing>(`/browse?dir=${encodeURIComponent(target)}`)
      .then((l) => { setListing(l); setDir(l.dir); })
      .catch(onError);
  const share = (path: string, mode: Mode, autoAccept = false) => run('/roots', 'PUT', { path, mode, autoAccept });

  return (
    <aside className="space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="heading">Shared folders</h2>
        <span className="text-xs tabular-nums text-[#666]">{roots.length.toString().padStart(2, '0')}</span>
      </div>
      {!roots.length && <p className="muted">Nothing is shared yet. Add a folder below.</p>}
      {orderedRoots.map((r) => (
        <div key={r.path} className="space-y-2 border-b border-slate-600 pb-3">
          <div className="flex items-start gap-2">
            <HugeiconsIcon icon={Folder01Icon} size={18} fill="#818cf8" className="mt-0.5 shrink-0 text-indigo-500" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{name(r.path)}</p>
            </div>
            <button
              className="!size-8 !min-h-0 shrink-0 !justify-center !rounded-full !p-0"
              aria-label={`Stop sharing ${r.path}`}
              title="Stop sharing"
              onClick={() => run('/roots', 'DELETE', { path: r.path })}
            >
              <HugeiconsIcon icon={Delete02Icon} size={16} />
            </button>
          </div>
          <div className="min-w-0 flex-1">
            <p className="muted break-all text-xs">{r.path}</p>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#0b0b0b]" role="group" aria-label="Folder access">
            <button
              type="button"
              aria-pressed={r.mode === 'read'}
              className={`!min-h-9 !justify-center !rounded-full !border-0 !px-2 !text-xs ${r.mode === 'read' ? '!bg-white/[0.12] !text-white' : '!bg-transparent !text-[#888] hover:!bg-white/[0.05] hover:!text-white'}`}
              onClick={() => r.mode !== 'read' && share(r.path, 'read')}
            >
              Read only
            </button>
            <button
              type="button"
              aria-pressed={r.mode === 'propose'}
              className={`!min-h-9 !justify-center !rounded-full !border-0 !px-2 !text-xs ${r.mode === 'propose' ? '!bg-white/[0.12] !text-white' : '!bg-transparent !text-[#888] hover:!bg-white/[0.05] hover:!text-white'}`}
              onClick={() => r.mode !== 'propose' && share(r.path, 'propose')}
            >
              Read &amp; write
            </button>
          </div>
          {auth !== 'none' && r.mode === 'propose' && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!r.autoAccept}
                onChange={(e) => share(r.path, r.mode, e.target.checked)} />
              Auto-accept changes
            </label>
          )}
          {auth !== 'none' && r.autoAccept && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Edits and deletes apply immediately, with no undo. This server’s own files still need review.
            </p>
          )}
        </div>
      ))}

      <div className="space-y-2">
        <input className="w-full rounded-full" aria-label="Folder path" placeholder="Paste a folder path" value={dir}
          onChange={(e) => setDir(e.target.value)} />
        <div className="flex gap-2">
          <button className="primary flex-1" disabled={!dir.trim()} onClick={() => share(dir, 'read')}>Share read only</button>
          <button className='flex-1' onClick={() => browse(dir)}>Browse</button>
        </div>
        {listing && (
          <ul className="card max-h-72 overflow-auto p-1">
            {[listing.parent, ...listing.folders].map((f, i) => (
              <li key={i + f}>
                <button className="w-full !border-0" onClick={() => browse(f)}>
                  <HugeiconsIcon icon={i === 0 ? ArrowUp01Icon : Folder01Icon} size={16} />
                  {i === 0 ? 'Up one level' : name(f)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
