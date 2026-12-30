import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AuthMode, Change, Command, Root } from '../../shared/types.js';
import { DATA_DIR } from '../config.js';

const file = path.join(DATA_DIR, 'state.json');

export const state: { roots: Root[]; changes: Change[]; commands?: Command[]; auth?: AuthMode } = existsSync(file)
  ? JSON.parse(readFileSync(file, 'utf8'))
  : { roots: [], changes: [] };

const MAX_CHANGES = 100;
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

export function save() {
  prune();
  writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
  renameSync(file + '.tmp', file);
}
