import { ArrowUp01Icon, Delete02Icon, Folder01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useState } from 'react';
import type { Mode, Root } from '../../../shared/types';
import type { Run } from '../App';
import { api } from '../lib/api';

type Listing = { dir: string; parent: string; folders: string[] };
const name = (p: string) => p.split(/[/\\]/).filter(Boolean).pop() ?? p;

export function Folders({ roots, run, onError }: { roots: Root[]; run: Run; onError: (e: Error) => void }) {
  const [dir, setDir] = useState('');
  const [listing, setListing] = useState<Listing>();

  const browse = (target: string) =>
    api<Listing>(`/browse?dir=${encodeURIComponent(target)}`)
      .then((l) => { setListing(l); setDir(l.dir); })
      .catch(onError);
  const share = (path: string, mode: Mode, autoAccept = false) => run('/roots', 'PUT', { path, mode, autoAccept });

  return (
    <aside className="space-y-4">
      <h2 className="heading">Shared folders</h2>
      {!roots.length && <p className="muted">Nothing is shared yet. Add a folder below.</p>}
      {roots.map((r) => (
        <div key={r.path} className="card space-y-2 p-3">
          <div className="flex items-start gap-2">
            <HugeiconsIcon icon={Folder01Icon} size={18} className="mt-0.5 shrink-0 text-indigo-500" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{name(r.path)}</p>
              <p className="muted break-all text-xs">{r.path}</p>
            </div>
            <button aria-label={`Stop sharing ${r.path}`} onClick={() => run('/roots', 'DELETE', { path: r.path })}>
              <HugeiconsIcon icon={Delete02Icon} size={16} />
            </button>
          </div>
          <select className="w-full" aria-label="Access" value={r.mode}
            onChange={(e) => share(r.path, e.target.value as Mode)}>
            <option value="read">Read only</option>
            <option value="propose">Read and write</option>
          </select>
          {r.mode === 'propose' && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={!!r.autoAccept}
                onChange={(e) => share(r.path, r.mode, e.target.checked)} />
              Auto-accept changes
            </label>
          )}
          {r.autoAccept && (
            <p className="text-xs text-amber-600 dark:text-amber-400">
              Edits and deletes apply immediately, with no undo. This server’s own files still need review.
            </p>
          )}
        </div>
      ))}

      <div className="space-y-2">
        <input className="w-full" aria-label="Folder path" placeholder="Paste a folder path" value={dir}
          onChange={(e) => setDir(e.target.value)} />
        <div className="flex gap-2">
          <button className="primary" disabled={!dir} onClick={() => share(dir, 'read')}>Share read only</button>
          <button onClick={() => browse(dir)}>Browse</button>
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
