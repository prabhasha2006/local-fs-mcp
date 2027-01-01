import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AuthMode, Change, Command, Root } from '../../shared/types.js';
import { DATA_DIR } from '../config.js';

const file = path.join(DATA_DIR, 'state.json');

const historyFile = path.join(DATA_DIR, 'history.json');
const commandsFile = path.join(DATA_DIR, 'commands.json');

type History = { changes: Change[]; commands?: Command[] };
type State = History & { roots: Root[]; auth?: AuthMode; tunnelUrl?: string };

const readJson = <T>(source: string, fallback: T): T =>
  existsSync(source) ? JSON.parse(readFileSync(source, 'utf8')) : fallback;

// Older versions kept everything in state.json; it is the fallback until the new files exist.
const stored = readJson<Partial<State>>(file, {});
const history = readJson<History>(historyFile, { changes: stored.changes ?? [], commands: stored.commands });
const allowedByRoot = readJson<Record<string, Root['allowed']> | null>(commandsFile, null);

export const state: State = { roots: [], ...stored, ...history };
if (allowedByRoot) for (const root of state.roots) root.allowed = allowedByRoot[root.path];

const MAX_CHANGES = 250;
const MAX_COMMANDS = 50;
const MAX_HISTORY_CHARS = 5_000_000;

/** Drops the oldest finished records. Pending, running and the latest accepted change always stay. */
function prune() {
  const at = (c: Change) => c.reviewedAt ?? c.updatedAt;
  const latest = state.changes.filter((c) => c.status === 'accepted').sort((a, b) => at(b) - at(a))[0];
  const history = [
    ...state.changes.filter((c) => c.status !== 'pending').map((item) => ({
      item, time: at(item), size: (item.base?.length ?? 0) + (item.proposed?.length ?? 0),
    })),
    ...(state.commands ?? []).filter((c) => c.status !== 'pending' && c.status !== 'running').map((item) => ({
      item, time: item.createdAt, size: item.output.length,
    })),
  ].sort((a, b) => b.time - a.time);

  const drop = new Set<Change | Command>();
  let chars = latest ? (latest.base?.length ?? 0) + (latest.proposed?.length ?? 0) : 0;
  let changes = latest ? 1 : 0;
  let commands = 0;
  for (const { item, size } of history) {
    if (item === latest) continue;
    const isCommand = 'command' in item;
    const full = isCommand ? commands >= MAX_COMMANDS : changes >= MAX_CHANGES;
    if (full || chars + size > MAX_HISTORY_CHARS) {
      drop.add(item);
      continue;
    }
    chars += size;
    if (isCommand) commands++;
    else changes++;
  }
  if (!drop.size) return;
  state.changes = state.changes.filter((c) => !drop.has(c));
  state.commands = state.commands?.filter((c) => !drop.has(c));
}

function write(target: string, data: unknown, indent?: number) {
  writeFileSync(target + '.tmp', JSON.stringify(data, null, indent), { mode: 0o600 });
  renameSync(target + '.tmp', target);
}

export function save() {
  prune();
  const { roots, changes, commands, ...rest } = state;
  // state.json goes last, so old data is only removed once the new files are written.
  write(historyFile, { changes, commands });
  write(commandsFile, Object.fromEntries(roots.filter((r) => r.allowed?.length).map((r) => [r.path, r.allowed])), 2);
  write(file, { ...rest, roots: roots.map(({ allowed, ...root }) => root) });
}
