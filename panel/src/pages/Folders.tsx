import { ArrowLeft, Settings, X } from 'lucide-react';
import { Delete02Icon, Folder01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { useEffect, useRef, useState } from 'react';
import type { AuthMode, Mode, Root } from '../../../shared/types';
import type { Run } from '../App';
import { api } from '../lib/api';

const name = (p: string) => p.split(/[/\\]/).filter(Boolean).pop() ?? p;

export function Folders({ roots, run, onError, auth }: { roots: Root[]; run: Run; onError: (e: Error) => void; auth: AuthMode }) {
  const [dir, setDir] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDir, setPickerDir] = useState('This PC');
  const [pickerParent, setPickerParent] = useState<string | null>(null);
  const [pickerFolders, setPickerFolders] = useState<string[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const rootOrder = useRef<string[]>([]);
  const [allowedFor, setAllowedFor] = useState<string | null>(null);
  const allowedRoot = roots.find((r) => r.path === allowedFor);
  const [expanded, setExpanded] = useState<string[]>([]);
  const toggleSettings = (path: string) =>
    setExpanded((open) => open.includes(path) ? open.filter((p) => p !== path) : [...open, path]);

  // Paths shared when "Share" was last clicked, so only a newly added folder opens (not those loaded on refresh).
  const beforeShare = useRef<string[] | null>(null);
  useEffect(() => {
    const before = beforeShare.current;
    if (!before) return;
    const added = roots.map((r) => r.path).filter((p) => !before.includes(p));
    if (!added.length) return;
    beforeShare.current = null;
    setExpanded((open) => [...new Set([...open, ...added])]);
  }, [roots]);

  for (const root of roots) {
    if (!rootOrder.current.includes(root.path)) rootOrder.current.push(root.path);
  }
  rootOrder.current = rootOrder.current.filter((path) => roots.some((root) => root.path === path));
  const orderedRoots = [...roots].sort(
    (a, b) => rootOrder.current.indexOf(a.path) - rootOrder.current.indexOf(b.path)
  );

  const loadPicker = (folder?: string) => {
    setPickerLoading(true);
    api<{ dir: string; parent: string | null; folders: string[] }>(`/browse?dir=${encodeURIComponent(folder ?? '__drives__')}`)
      .then((result) => {
        setPickerDir(result.dir);
        setPickerParent(result.parent);
        setPickerFolders(result.folders);
      })
      .catch(onError)
      .finally(() => setPickerLoading(false));
  };
  const browse = () => {
    setPickerOpen(true);
    loadPicker();
  };
  const share = (path: string, mode: Mode, autoAccept = false, commands?: boolean, read?: boolean, autoRun?: boolean) =>
    run('/roots', 'PUT', { path, mode, autoAccept, commands, read, autoRun });

  return (
    <aside className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.30] pb-3">
        <h2 className="heading">Shared folders</h2>
        <span className="text-xs tabular-nums text-[#777]">{roots.length.toString().padStart(2, '0')}</span>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto py-3 pr-1">
        {!roots.length && <p className="muted py-3">Nothing is shared yet. Add a folder below.</p>}
        {orderedRoots.map((r) => (
          <div key={r.path} className="space-y-2 border-b border-white/[0.30] pb-3">
            <div className="flex items-start gap-2">
              <HugeiconsIcon icon={Folder01Icon} size={18} fill="currentColor" className="mt-0.5 shrink-0 text-indigo-400" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-[#eee]" title={name(r.path)}>{name(r.path)}</p>
              </div>
              <button
                type="button"
                className="!size-8 !min-h-0 shrink-0 !justify-center !rounded-full !p-0 border-0"
                aria-label={`${expanded.includes(r.path) ? 'Hide' : 'Show'} settings for ${r.path}`}
                aria-expanded={expanded.includes(r.path)}
                title={expanded.includes(r.path) ? 'Hide settings' : 'Settings'}
                onClick={() => toggleSettings(r.path)}
              >
                {expanded.includes(r.path) ? <X size={16} /> : <Settings size={16} />}
              </button>
              <button
                className="!size-8 !min-h-0 shrink-0 !justify-center !rounded-full !p-0 border-0"
                aria-label={`Stop sharing ${r.path}`}
                title="Stop sharing"
                onClick={() => run('/roots', 'DELETE', { path: r.path })}
              >
                <HugeiconsIcon icon={Delete02Icon} size={16} />
              </button>
            </div>
            <p className="muted break-all text-xs">{r.path}</p>
            {expanded.includes(r.path) && (<>
            <div className="grid grid-cols-3 gap-3 rounded-xl bg-[#0b0b0b] py-1" role="group" aria-label="Folder access">
              {([
                ['Read', r.read !== false, () => share(r.path, r.mode, r.autoAccept, undefined, r.read === false)],
                ['Write', r.mode === 'propose', () => share(r.path, r.mode === 'propose' ? 'read' : 'propose', r.autoAccept)],
                ['Cmd', !!r.commands && auth !== 'none', () => share(r.path, r.mode, r.autoAccept, !r.commands)],
              ] as const).map(([label, on, toggle]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={on}
                  disabled={label === 'Cmd' && auth === 'none'}
                  className={`!min-h-8 !justify-center !rounded-full !border-0 !px-2 !text-xs disabled:opacity-30 ${on ? '!bg-slate-300 !text-black' : '!bg-white/[0.1] !text-[#888] hover:!bg-white/[0.12] hover:!text-white'}`}
                  onClick={toggle}
                >
                  {label}
                </button>
              ))}
            </div>
            {auth !== 'none' && r.commands && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-[#aaa]">Auto-run commands</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!r.autoRun}
                  aria-label="Auto-run commands"
                  onClick={() => share(r.path, r.mode, r.autoAccept, undefined, undefined, !r.autoRun)}
                  className={`relative !h-6 !min-h-0 !w-11 !shrink-0 !rounded-full !border-0 !p-0 transition-colors ${r.autoRun ? '!bg-indigo-500' : '!bg-white/15'}`}
                >
                  <span className={`absolute top-1 size-4 rounded-full bg-white shadow-sm transition-transform ${r.autoRun ? 'translate-x-2' : '-translate-x-2'}`} />
                </button>
              </div>
            )}
            {auth !== 'none' && r.autoRun && (
              <div className="flex items-center justify-between gap-3 pl-3">
                <span className="text-sm text-[#aaa]">Only allowed commands</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!r.onlyAllowed}
                  aria-label="Only allowed commands"
                  onClick={() => run('/roots', 'PUT', { path: r.path, mode: r.mode, autoAccept: r.autoAccept, onlyAllowed: !r.onlyAllowed })}
                  className={`relative !h-6 !min-h-0 !w-11 !shrink-0 !rounded-full !border-0 !p-0 transition-colors ${r.onlyAllowed ? '!bg-indigo-500' : '!bg-white/15'}`}
                >
                  <span className={`absolute top-1 size-4 rounded-full bg-white shadow-sm transition-transform ${r.onlyAllowed ? 'translate-x-2' : '-translate-x-2'}`} />
                </button>
              </div>
            )}
            {auth !== 'none' && r.autoRun && r.onlyAllowed && (
              <button type="button" aria-haspopup="dialog" onClick={() => setAllowedFor(r.path)}
                className="!min-h-0 !justify-start !rounded-none !border-0 !bg-transparent !p-0 !pl-3 !text-xs !font-normal !text-[#aaa] underline underline-offset-2 hover:!text-white">
                See allowed commands ({r.allowed?.length ?? 0})
              </button>
            )}
            {auth !== 'none' && r.autoRun && (
              <p className="text-xs text-amber-400">
                {r.onlyAllowed ? 'Allowed commands' : 'Commands'} run immediately with your full user rights, without review.
              </p>
            )}
            {auth !== 'none' && r.mode === 'propose' && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-[#aaa]">Auto-accept changes</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!r.autoAccept}
                  aria-label="Auto-accept changes"
                  title={r.autoAccept ? 'Disable auto-accept' : 'Enable auto-accept'}
                  onClick={() => share(r.path, r.mode, !r.autoAccept)}
                  className={`relative !h-6 !min-h-0 !w-11 !shrink-0 !rounded-full !border-0 !p-0 transition-colors ${r.autoAccept ? '!bg-indigo-500' : '!bg-white/15'}`}
                >
                  <span className={`absolute top-1 size-4 rounded-full bg-white shadow-sm transition-transform ${r.autoAccept ? 'translate-x-2' : '-translate-x-2'}`} />
                </button>
              </div>
            )}
            {auth !== 'none' && r.autoAccept && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                Edits and deletes apply immediately, with no undo. This server’s own files still need review.
              </p>
            )}
            </>)}
          </div>
        ))}
      </div>

      <div className="relative z-10 shrink-0 space-y-0 border-t border-white/[0.08] bg-[#0b0b0b] pt-3">
        <input className="w-full rounded-none rounded-t-2xl" aria-label="Folder path" placeholder="Paste a folder path" value={dir}
          onChange={(e) => setDir(e.target.value)} />
        <div className="flex gap-0">
          <button className="primary rounded-none rounded-bl-2xl flex-1" disabled={!dir.trim()} onClick={() => { beforeShare.current = roots.map((r) => r.path); share(dir, 'read'); }}>Share read only</button>
          <button className="secondary rounded-none rounded-br-2xl flex-1" onClick={browse}>Browse</button>
        </div>
      </div>

      {allowedRoot && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setAllowedFor(null); }}
          onKeyDown={(event) => { if (event.key === 'Escape') setAllowedFor(null); }}>
          <section role="dialog" aria-modal="true" aria-label="Allowed commands"
            className="flex max-h-[min(680px,85dvh)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#111] shadow-2xl">
            <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white">Allowed commands</h3>
                <p className="mt-1 truncate text-xs text-[#888]" title={allowedRoot.path}>{allowedRoot.path}</p>
              </div>
              <button type="button" autoFocus
                className="!size-8 !min-h-0 !justify-center !rounded-full !border-0 !bg-transparent !p-0 !text-[#888] hover:!bg-white/[0.08] hover:!text-white"
                aria-label="Close allowed commands" title="Close" onClick={() => setAllowedFor(null)}>
                <X size={19} />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {allowedRoot.allowed?.length ? (
                <ul className="space-y-2">
                  {allowedRoot.allowed.map((a) => (
                    <li key={`${a.cwd}|${a.command}`} className="flex items-start gap-3 rounded-xl bg-white/[0.05] p-3">
                      <div className="min-w-0 flex-1">
                        <code className="block break-all text-[13px] text-[#eee]">{a.command}</code>
                        <p className="muted mt-1 break-all text-xs">{a.cwd}</p>
                        {a.script && <pre className="muted mt-1 whitespace-pre-wrap break-all text-xs">{a.script}</pre>}
                      </div>
                      <button type="button" className="secondary !min-h-8 shrink-0 !px-3 !text-xs" aria-label={`Remove ${a.command}`}
                        onClick={() => run('/allowed', 'DELETE', { root: allowedRoot.path, cwd: a.cwd, command: a.command })}>Remove</button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-8 text-center text-sm text-[#888]">No allowed commands yet. Choose “Allow this command” on a waiting command.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {pickerOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setPickerOpen(false); }}>
          <section className="flex max-h-[min(680px,85dvh)] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#111] shadow-2xl">
            <header className="flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-white">Select a folder</h3>
                <p className="mt-1 truncate text-xs text-[#888]" title={pickerDir}>{pickerDir}</p>
              </div>
              <button type="button"
                className="!size-8 !min-h-0 !justify-center !rounded-full !border-0 !bg-transparent !p-0 !text-[#888] hover:!bg-white/[0.08] hover:!text-white"
                aria-label="Close folder picker" title="Close" onClick={() => setPickerOpen(false)}>
                <X size={19} />
              </button>
            </header>
            <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.08] px-4 py-3">
              <button type="button" disabled={!pickerParent || pickerLoading}
                className="!size-8 !min-h-0 !shrink-0 !justify-center !rounded-full !p-0 disabled:opacity-30"
                aria-label="Go back" title="Back"
                onClick={() => loadPicker(pickerParent ?? undefined)}>
                <ArrowLeft size={17} />
              </button>
              <button type="button" disabled={pickerDir === 'This PC' || pickerLoading}
                className="!min-h-8 !px-3 !text-xs disabled:opacity-30"
                onClick={() => loadPicker()}>This PC</button>
              <span className="min-w-0 flex-1 truncate text-xs text-[#777]">{pickerDir}</span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              {pickerLoading ? (
                <p className="px-3 py-8 text-center text-sm text-[#888]">Loading folders…</p>
              ) : pickerFolders.length ? (
                <div className="space-y-1">
                  {pickerFolders.map((folder) => (
                    <button key={folder} type="button"
                      className="flex w-full !min-h-11 !items-center !justify-start gap-3 !rounded-xl !border-0 !bg-transparent !px-3 !text-left hover:!bg-white/[0.07]"
                      onClick={() => loadPicker(folder)}>
                      <HugeiconsIcon icon={Folder01Icon} size={19} fill="currentColor" className="shrink-0 text-indigo-400" />
                      <span className="min-w-0 flex-1 truncate text-sm text-[#ddd]">
                        {pickerDir === 'This PC' ? folder : name(folder)}
                      </span>
                      <span className="text-xs text-[#666]">Open</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="px-3 py-8 text-center text-sm text-[#888]">No folders found.</p>
              )}
            </div>
            <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-white/10 px-4 py-3">
              <span className="min-w-0 truncate text-xs text-[#777]">{pickerDir}</span>
              <button type="button" disabled={pickerDir === 'This PC' || pickerLoading}
                className="primary shrink-0" onClick={() => { setDir(pickerDir); setPickerOpen(false); }}>
                Select this folder
              </button>
            </footer>
          </section>
        </div>
      )}
    </aside>
  );
}
