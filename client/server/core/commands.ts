import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { AllowedCommand, Command } from '../../shared/types.js';
import { inside, resolveSafe } from './paths.js';
import { save, state } from './store.js';

const MAX_OUTPUT = 20_000;
const running = new Map<string, ChildProcess>();

state.commands ??= [];
// Processes do not survive a server restart.
for (const c of state.commands) if (c.status === 'running') c.status = 'stopped';

export function allowed(cwd: string) {
  const full = resolveSafe(cwd, 'any');
  const root = state.roots
    .filter((r) => inside(r.path, full))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!root?.commands) throw new Error(`Commands are off for ${root.path}. Enable them in the panel.`);
  if (state.auth === 'none') throw new Error('Commands are disabled while authentication is off.');
  if (!statSync(full).isDirectory()) throw new Error('cwd must be a folder');
  return full;
}

/** For npm scripts, returns what will actually run, including pre and post hooks. */
function scriptOf(cwd: string, command: string) {
  const name = /^npm\s+(?:run\s+)?([\w:.-]+)/.exec(command)?.[1];
  if (!name) return undefined;
  try {
    const { scripts = {} } = JSON.parse(readFileSync(path.join(cwd, 'package.json'), 'utf8'));
    return [`pre${name}`, name, `post${name}`]
      .filter((key) => Object.hasOwn(scripts, key))
      .map((key) => `${key}: ${scripts[key]}`)
      .join('\n') || undefined;
  } catch {
    return undefined;
  }
}

const rootOf = (dir: string) => state.roots
  .filter((r) => inside(r.path, dir))
  .sort((a, b) => b.path.length - a.path.length)[0];

/** Exact match on folder, command and npm script text, so an edited script asks again. */
const sameAs = (item: Command) => (a: AllowedCommand) =>
  a.cwd === item.cwd && a.command === item.command && (a.shell ?? 'cmd') === (item.shell ?? 'cmd') && a.script === item.script;

/** Runs a pending command and remembers it for this shared folder. */
export function allowCommand(id: string) {
  const item = find(id);
  reviewCommand(id, true);
  const root = rootOf(item.cwd);
  if (!root.allowed?.some(sameAs(item))) {
    // Replaces an older entry whose script has since changed.
    root.allowed = [
      ...(root.allowed ?? []).filter((a) => a.cwd !== item.cwd || a.command !== item.command || (a.shell ?? 'cmd') !== (item.shell ?? 'cmd')),
      { cwd: item.cwd, command: item.command, shell: item.shell ?? 'cmd', script: item.script },
    ];
  }
  save();
}

export function request(cwd: string, command: string, shell: 'cmd' | 'powershell' = 'cmd') {
  const full = allowed(cwd);
  const item: Command = {
    id: randomUUID(), cwd: full, command, shell, script: scriptOf(full, command),
    status: 'pending', output: '', createdAt: Date.now(),
  };
  state.commands!.push(item);
  save();
  const root = rootOf(full);
  // Auto Run is the hard gate for every command, including relayed requests.
  if (root?.autoRun !== true) return item;
  if (!root.onlyAllowed || root.allowed?.some(sameAs(item))) reviewCommand(item.id, true);
  return item;
}

export function find(id: string) {
  const item = state.commands!.find((c) => c.id === id);
  if (!item) throw new Error('No command with that id');
  return item;
}

/** Waits for approval and completion. Gives up before the MCP client times out. */
export async function wait(id: string, ms = 45_000) {
  const end = Date.now() + ms;
  let item = find(id);
  while ((item.status === 'pending' || item.status === 'running') && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    item = find(id);
  }
  return item;
}

export function reviewCommand(id: string, accept: boolean) {
  const item = find(id);
  if (item.status !== 'pending') throw new Error('Command is no longer pending');
  if (!accept) {
    item.status = 'rejected';
    return save();
  }
  const cwd = allowed(item.cwd);
  if (scriptOf(cwd, item.command) !== item.script) {
    throw new Error('package.json changed since this was requested. Reject it and ask again.');
  }

  const env: NodeJS.ProcessEnv = { ...process.env, FORCE_COLOR: '0' };
  delete env.MCP_TOKEN;
  delete env.MCP_PORT;
  delete env.PANEL_PORT;
  const isPowerShell = (item.shell ?? 'cmd') === 'powershell';
  const executable = isPowerShell
    ? process.platform === 'win32'
      ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      : 'pwsh'
    : item.command;
  const args = isPowerShell
    ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(item.command, 'utf16le').toString('base64')]
    : [];
  const child = spawn(executable, args, {
    cwd, env, shell: !isPowerShell, windowsHide: true,
    detached: process.platform !== 'win32', // own process group, so stop() reaches children
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  running.set(id, child);
  item.status = 'running';
  save();

  const log = (data: Buffer | string) => {
    item.output = (item.output + stripVTControlCharacters(String(data))).slice(-MAX_OUTPUT);
  };
  child.stdout.on('data', log);
  child.stderr.on('data', log);
  child.on('error', (e) => log(e.message));
  child.on('close', (code) => {
    running.delete(id);
    item.exitCode = code;
    if (item.status === 'running') item.status = code === 0 ? 'done' : 'failed';
    save();
  });
}

function kill(child: ChildProcess) {
  if (!child.pid) return;
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    else process.kill(-child.pid);
  } catch { /* already exited */ }
}

export function stop(id: string) {
  const item = find(id);
  const child = running.get(id);
  if (!child) throw new Error('Command is not running');
  item.status = 'stopped';
  kill(child);
  save();
}

process.on('exit', () => running.forEach(kill));
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => process.exit());
