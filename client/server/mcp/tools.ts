import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { allowed, find, request, stop, wait } from '../core/commands.js';
import { inside, resolveSafe } from '../core/paths.js';
import { current, stage, stageRename, stageUpload } from '../core/staging.js';
import { save, state } from '../core/store.js';

const SKIP = new Set(['node_modules', 'dist', 'build', '.next']);

function list(dir: string) {
  const entries = new Map<string, boolean>(); // name -> is directory
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() || e.isFile()) entries.set(e.name, e.isDirectory());
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  for (const c of state.changes) {
    if (c.status !== 'pending' || !inside(dir, c.path)) continue;
    const [name, ...rest] = path.relative(dir, c.path).split(path.sep);
    if (c.proposed !== null) entries.set(name, rest.length > 0);
    else if (!rest.length) entries.delete(name);
  }
  return [...entries].filter(([name]) => {
    try { resolveSafe(path.join(dir, name), false, true); return true; } catch { return false; }
  });
}

function search(dir: string, query: string) {
  const hits: string[] = [];
  const queue = [dir];
  let scanned = 0;
  while (queue.length && hits.length < 100 && scanned < 3000) {
    const folder = queue.shift()!;
    for (const [name, isDir] of list(folder)) {
      const file = path.join(folder, name);
      if (isDir) { if (!SKIP.has(name)) queue.push(file); continue; }
      scanned++;
      try {
        current(resolveSafe(file))?.split('\n').forEach((line, i) => {
          if (hits.length < 100 && line.includes(query)) hits.push(`${file}:${i + 1}: ${line.slice(0, 200)}`);
        });
      } catch { /* binary or oversized */ }
    }
  }
  const limited = hits.length >= 100 || scanned >= 3000;
  return (hits.join('\n') || 'No matches') + (limited ? '\n(Search limit reached; narrow the folder.)' : '');
}

const reply = (text: string) => ({ content: [{ type: 'text' as const, text }] });

export function registerTools(server: McpServer) {
  const tool = <S extends z.ZodRawShape>(
    name: string, description: string, shape: S, run: (args: z.infer<z.ZodObject<S>>) => string | Promise<string>,
  ) =>
    server.registerTool(name, { description, inputSchema: z.object(shape) }, async (args: unknown) =>
      reply(await run(args as z.infer<z.ZodObject<S>>)));

  const file = z.string().describe('Absolute path');
  const read = (p: string) => {
    const text = current(resolveSafe(p));
    if (text === null) throw new Error(`File not found: ${p}`);
    return text;
  };

  server.registerTool('save_file', {
    description: 'Save an attached or generated file (image, PDF, zip or other binary, up to 25 MB) to a new file in a shared folder. Pass the file itself as "file"; never write it out as text or base64. Give the path the extension that matches the file type. Needs review in the panel unless auto-accept is on.',
    inputSchema: z.object({
      path: file,
      file: z.object({
        download_url: z.string(), file_id: z.string(),
        mime_type: z.string().optional(), file_name: z.string().optional(),
      }),
    }),
    _meta: { 'openai/fileParams': ['file'] }, // ChatGPT fills in "file" with a temporary download link
  }, async (args: { path: string; file: { download_url: string; mime_type?: string } }) => {
    const result = await stageUpload(args.path, args.file.download_url);
    return reply(args.file.mime_type ? `${result}\nType: ${args.file.mime_type}` : result);
  });
  tool('list_roots', 'Folders you may access', {}, () => JSON.stringify(state.roots));
  tool('list_dir', 'List a folder', { path: file }, (a) =>
    list(resolveSafe(a.path)).map(([n, d]) => (d ? n + '/' : n)).sort().join('\n') || '(empty)');
  tool('read_file', 'Read a text file, including your pending edits', { path: file }, (a) => read(a.path));
  tool('search', 'Find exact text under a folder', { path: file, query: z.string().min(1) }, (a) =>
    search(resolveSafe(a.path), a.query));

  tool('create_file', 'Propose a new file', { path: file, content: z.string() }, (a) => {
    const p = resolveSafe(a.path, true);
    if (current(p) !== null) throw new Error('File exists; use patch_file.');
    return stage(p, a.content);
  });
  tool('patch_file', 'Propose replacing text that occurs exactly once',
    { path: file, old_text: z.string().min(1), new_text: z.string() }, (a) => {
      resolveSafe(a.path); // patching needs Read too
      const p = resolveSafe(a.path, true);
      const parts = read(p).split(a.old_text);
      if (parts.length !== 2) throw new Error(`old_text occurs ${parts.length - 1} times; it must occur once.`);
      return stage(p, parts.join(a.new_text));
    });
  tool('delete_file', 'Propose deleting a file', { path: file }, (a) => {
    const p = resolveSafe(a.path, true);
    read(p);
    return stage(p, null);
  });
  tool('rename_file', 'Rename or move a file or folder within shared folders. Works with binary files and folder contents. Requires Write permission on source and destination folders. Changes are proposed for review unless auto-accept is enabled for both locations.',
    { path: file, new_path: file }, (a) => stageRename(a.path, a.new_path));
  const result = async (id: string) => {
    const c = await wait(id);
    allowed(c.cwd);
    return JSON.stringify({ id, status: c.status, exitCode: c.exitCode, output: c.output });
  };
  tool('run_command', 'Run a shell command in a shared folder, e.g. "npm run build". The user must approve it in the panel. Waits up to 45s and returns the output; if status is still pending or running, call command_status. It runs against files on disk, not pending proposals.',
    { cwd: file, command: z.string().trim().min(1).max(2000) }, (a) => result(request(a.cwd, a.command).id));
  tool('run_powershell', 'Run a PowerShell command in a shared folder on Windows (or pwsh on other platforms). Uses the same approval, permissions, history and status system as run_command. The user must approve it unless folder auto-run rules permit it. Waits up to 45s; if still pending or running, call command_status.',
    { cwd: file, command: z.string().trim().min(1).max(2000) }, (a) => result(request(a.cwd, a.command, 'powershell').id));
  tool('command_status', 'Wait up to 45s for a requested command, then return its status and recent output', { id: z.string() }, (a) => {
    allowed(find(a.id).cwd);
    return result(a.id);
  });
  tool('stop_command', 'Stop a running command', { id: z.string() }, (a) => {
    allowed(find(a.id).cwd);
    stop(a.id);
    return 'Stopped';
  });
  tool('list_changes', 'Review status of your proposals, with rejection reasons', {}, () =>
    JSON.stringify(state.changes
      .filter((c) => { try { resolveSafe(c.path, 'any'); return true; } catch { return false; } })
      .slice(-50)
      .map(({ id, path, status, reason }) => ({ id, path, status, reason }))));
  tool('discard_change', 'Withdraw one of your pending proposals', { id: z.string() }, (a) => {
    const c = state.changes.find((x) => x.id === a.id && x.status === 'pending');
    if (!c) throw new Error('No pending change with that id');
    resolveSafe(c.path, true);
    state.changes = state.changes.filter((x) => x !== c);
    save();
    return 'Discarded';
  });
}
