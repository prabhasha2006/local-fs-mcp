import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR, MAX_BYTES } from '../config.js';
import { inside, resolveSafe } from './paths.js';
import { save, state } from './store.js';

export function readDisk(file: string): string | null {
  let size: number;
  try {
    const info = statSync(file);
    if (!info.isFile()) throw new Error(`Not a file: ${file}`);
    size = info.size;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
  if (size > MAX_BYTES) throw new Error('File is larger than 1 MB');
  const buf = readFileSync(file);
  if (buf.includes(0)) throw new Error('Binary files are not supported');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
}

export const pending = (file: string) =>
  state.changes.find((c) => c.status === 'pending' && c.path === file);

/** The file as Claude sees it: its pending proposal, otherwise the disk. */
export function current(file: string): string | null {
  const change = pending(file);
  return change ? change.proposed : readDisk(file);
}

export function stage(file: string, proposed: string | null) {
  if (proposed !== null && Buffer.byteLength(proposed) > MAX_BYTES) throw new Error('Content is larger than 1 MB');
  let change = pending(file);
  const isNew = !change;
  const base = change ? change.base : readDisk(file);
  if (proposed === base) {
    state.changes = state.changes.filter((c) => c !== change);
    save();
    return 'No difference from the file on disk; nothing pending.';
  }
  if (!change) {
    change = { id: randomUUID(), path: file, base, proposed, status: 'pending', updatedAt: 0 };
    state.changes.push(change);
  }
  change.proposed = proposed;
  change.updatedAt = Math.max(Date.now(), change.updatedAt + 1);
  save();
  // Only brand-new proposals apply themselves, so nothing you haven't reviewed gets carried along.
  if (isNew && autoAccepts(file)) {
    review(change.id, true, change.updatedAt);
    change.auto = true;
    save();
    return `Applied to disk by auto-accept (id ${change.id}).`;
  }
  return `Proposed (id ${change.id}). Waiting for review in the panel.`;
}

/** The server's own folder always needs review, so an edit can't silently change access rules. */
function autoAccepts(file: string) {
  // Never write without review while anyone with the URL can connect.
  if (state.auth === 'none') return false;
  if (inside(DATA_DIR, file)) return false;
  const root = state.roots
    .filter((r) => inside(r.path, file))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return root?.mode === 'propose' && root.autoAccept === true;
}

export function review(id: string, accept: boolean, seen: number, reason?: string) {
  const change = state.changes.find((c) => c.id === id && c.status === 'pending');
  if (!change) throw new Error('Change is no longer pending');
  if (change.updatedAt !== seen) throw new Error('This proposal changed. Review the new diff first.');
  if (accept) {
    const file = resolveSafe(change.path, true);
    if (file !== change.path || readDisk(file) !== change.base) {
      throw new Error('The file changed on disk. Reject this and ask Claude to redo it.');
    }
    if (change.proposed === null) rmSync(file);
    else {
      mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${change.id}.tmp`;
      writeFileSync(tmp, change.proposed, { flag: 'wx' });
      if (change.base !== null) chmodSync(tmp, statSync(file).mode);
      renameSync(tmp, file);
    }
  }
  change.status = accept ? 'accepted' : 'rejected';
  change.reviewedAt = Math.max(Date.now(), ...state.changes.map((item) => (item.reviewedAt ?? 0) + 1));
  change.reason = reason;
  save();
}

/** Reapplies the most recently undone change, but only if the file still matches its reverted version. */
export function redoLastUndone() {
  const change = state.changes
    .filter((item) => item.status === 'undone')
    .sort((a, b) => (b.reviewedAt ?? b.updatedAt) - (a.reviewedAt ?? a.updatedAt))[0];
  if (!change) throw new Error('There is no undone change to redo');
  if (state.changes.some((item) => item.path === change.path && item.status === 'pending')) {
    throw new Error('This file has a pending proposal. Review it before redoing the accepted change.');
  }

  const file = resolveSafe(change.path, true);
  if (file !== change.path || readDisk(file) !== change.base) {
    throw new Error('The file has changed since this action was undone. Redo was cancelled to protect newer changes.');
  }

  if (change.proposed === null) {
    if (existsSync(file)) rmSync(file);
  } else {
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${change.id}.redo.tmp`;
    writeFileSync(tmp, change.proposed, { flag: 'wx' });
    if (existsSync(file)) chmodSync(tmp, statSync(file).mode);
    renameSync(tmp, file);
  }

  change.status = 'accepted';
  change.reviewedAt = Date.now();
  change.reason = undefined;
  save();
  return change;
}

/** Reverts the most recently accepted change, but only if the file still matches its accepted version. */
export function undoLastAccepted() {
  const change = state.changes
    .filter((item) => item.status === 'accepted')
    .sort((a, b) => (b.reviewedAt ?? b.updatedAt) - (a.reviewedAt ?? a.updatedAt))[0];
  if (!change) throw new Error('There is no accepted change to undo');
  if (state.changes.some((item) => item.path === change.path && item.status === 'pending')) {
    throw new Error('This file has a pending proposal. Review it before undoing the accepted change.');
  }

  const file = resolveSafe(change.path, true);
  if (file !== change.path || readDisk(file) !== change.proposed) {
    throw new Error('The file has changed since this action was accepted. Undo was cancelled to protect newer changes.');
  }

  if (change.base === null) {
    rmSync(file);
  } else {
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${change.id}.undo.tmp`;
    writeFileSync(tmp, change.base, { flag: 'wx' });
    if (existsSync(file)) chmodSync(tmp, statSync(file).mode);
    renameSync(tmp, file);
  }

  change.status = 'undone';
  change.reviewedAt = Date.now();
  change.reason = 'Undone';
  save();
  return change;
}
