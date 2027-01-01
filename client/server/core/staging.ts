import { randomUUID } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MAX_BYTES } from '../config.js';
import { inside, resolveSafe } from './paths.js';
import { save, state } from './store.js';
import { download, hashFile, sha256, stagedPath, UPLOAD_DIR } from './upload.js';
import type { Change } from '../../shared/types.js';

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

function movePath(source: string, target: string) {
  try {
    renameSync(source, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error;
    cpSync(source, target, { recursive: true, errorOnExist: true, force: false });
    rmSync(source, { recursive: true });
  }
}

export const pending = (file: string) =>
  state.changes.find((c) => c.status === 'pending' && c.path === file);

/** The file as Claude sees it: its pending proposal, otherwise the disk. */
export function current(file: string): string | null {
  const change = pending(file);
  return change ? change.proposed : readDisk(file);
}

export function stageRename(sourcePath: string, targetPath: string) {
  const source = resolveSafe(sourcePath, true);
  const target = resolveSafe(targetPath, true);
  if (source === target) throw new Error('Source and destination are the same path.');
  if (state.roots.some((root) => path.resolve(root.path) === source)) {
    throw new Error('A shared root folder cannot be renamed.');
  }
  const info = statSync(source);
  const entityType: 'directory' | 'file' = info.isDirectory() ? 'directory' : 'file';
  if (entityType === 'directory' && inside(source, target)) {
    throw new Error('A folder cannot be moved inside itself.');
  }
  if (existsSync(target)) throw new Error('Destination already exists; choose a different name.');
  if (!statSync(path.dirname(target)).isDirectory()) throw new Error('Destination parent must be an existing folder.');
  if (state.changes.some((change) => change.status === 'pending' &&
    (inside(source, change.path) || inside(source, change.targetPath ?? '') || inside(target, change.path)))) {
    throw new Error('The source or destination has pending changes. Review them first.');
  }
  const change: Change = {
    id: randomUUID(), operation: 'rename', path: source, targetPath: target,
    entityType, base: null, proposed: null, status: 'pending' as const, updatedAt: Date.now(),
  };
  state.changes.push(change);
  save();
  if (autoAccepts(source) && autoAccepts(target)) {
    review(change.id, true, change.updatedAt);
    change.auto = true;
    save();
    return `Renamed ${entityType} immediately by auto-accept (id ${change.id}):\\n${source}\\n→ ${target}`;
  }
  return `Rename proposed (${entityType}):\\n${source}\\n→ ${target}\\nWaiting for review in the panel.`;
}

export function stage(file: string, proposed: string | null) {
  if (proposed !== null && Buffer.byteLength(proposed) > MAX_BYTES) throw new Error('Content is larger than 1 MB');
  let change = pending(file);
  if (change?.operation) throw new Error(`This path has a pending ${change.operation}. Review it first.`);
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

/** Downloads into the data folder; nothing reaches the target until the change is accepted. */
export async function stageUpload(targetPath: string, url: string) {
  const check = () => {
    const target = resolveSafe(targetPath, true);
    if (existsSync(target) || pending(target)) throw new Error('File exists or has a pending change; choose a different name.');
    return target;
  };
  check();
  const data = await download(url);
  const target = check(); // again: things may have changed during the download

  mkdirSync(UPLOAD_DIR, { recursive: true });
  // Remove staged files that no change can still use (discarded or cleared from history).
  const keep = new Set(state.changes.filter((c) => c.status === 'pending' || c.status === 'undone').map((c) => c.id));
  for (const name of readdirSync(UPLOAD_DIR)) if (!keep.has(name)) rmSync(stagedPath(name), { force: true });

  const change: Change = {
    id: randomUUID(), operation: 'upload', path: target, entityType: 'file', size: data.length,
    sha256: sha256(data), base: null, proposed: null, status: 'pending', updatedAt: Date.now(),
  };
  writeFileSync(stagedPath(change.id), data, { flag: 'wx' });
  state.changes.push(change);
  save();
  if (autoAccepts(target)) {
    review(change.id, true, change.updatedAt);
    change.auto = true;
    save();
    return `Saved ${target} (${data.length} bytes) by auto-accept (id ${change.id}).`;
  }
  return `Upload proposed: ${target} (${data.length} bytes, id ${change.id}). Not on disk until accepted in the panel.`;
}

function autoAccepts(file: string) {
  const root = state.roots
    .filter((r) => inside(r.path, file))
    .sort((a, b) => b.path.length - a.path.length)[0];
  return root?.mode === 'propose' && root.autoAccept === true;
}

export function review(id: string, accept: boolean, seen: number, reason?: string) {
  const change = state.changes.find((c) => c.id === id && c.status === 'pending');
  if (!change) throw new Error('Change is no longer pending');
  if (change.updatedAt !== seen) throw new Error('This proposal changed. Review the new diff first.');
  if (change.operation === 'upload') {
    if (!accept) rmSync(stagedPath(change.id), { force: true });
    else {
      const file = resolveSafe(change.path, true);
      if (file !== change.path || existsSync(file)) throw new Error('A file now exists at this path. Reject this upload.');
      mkdirSync(path.dirname(file), { recursive: true });
      movePath(stagedPath(change.id), file);
    }
  } else if (accept && change.operation === 'rename') {
    const source = resolveSafe(change.path, true);
    const target = resolveSafe(change.targetPath ?? '', true);
    if (!existsSync(source)) throw new Error('Rename source no longer exists.');
    if (existsSync(target)) throw new Error('Rename destination already exists.');
    if (statSync(source).isDirectory() !== (change.entityType === 'directory')) {
      throw new Error('Rename source type changed since the proposal.');
    }
    movePath(source, target);
  } else if (accept) {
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
  if (change.operation === 'rename') {
    const target = resolveSafe(change.targetPath ?? '', true);
    if (!existsSync(file) || existsSync(target)) throw new Error('Rename paths changed since undo. Redo was cancelled.');
    movePath(file, target);
  } else if (change.operation === 'upload') {
    if (existsSync(file) || !existsSync(stagedPath(change.id))) throw new Error('Upload paths changed since undo. Redo was cancelled.');
    mkdirSync(path.dirname(file), { recursive: true });
    movePath(stagedPath(change.id), file);
  } else {
    if (file !== change.path || readDisk(file) !== change.base) {
      throw new Error('The file has changed since this action was undone. Redo was cancelled to protect newer changes.');
    }
  }

  if (!change.operation && change.proposed === null) {
    if (existsSync(file)) rmSync(file);
  } else if (!change.operation) {
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${change.id}.redo.tmp`;
    writeFileSync(tmp, change.proposed ?? '', { flag: 'wx' });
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
  if (change.operation === 'rename') {
    const target = resolveSafe(change.targetPath ?? '', true);
    if (existsSync(file) || !existsSync(target)) throw new Error('Rename paths changed since acceptance. Undo was cancelled.');
    movePath(target, file);
  } else if (change.operation === 'upload') {
    if (!existsSync(file) || hashFile(file) !== change.sha256) {
      throw new Error('The file has changed since this action was accepted. Undo was cancelled to protect newer changes.');
    }
    mkdirSync(UPLOAD_DIR, { recursive: true });
    movePath(file, stagedPath(change.id));
  } else if (file !== change.path || readDisk(file) !== change.proposed) {
    throw new Error('The file has changed since this action was accepted. Undo was cancelled to protect newer changes.');
  }

  if (!change.operation && change.base === null) {
    rmSync(file);
  } else if (!change.operation) {
    mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${change.id}.undo.tmp`;
    writeFileSync(tmp, change.base ?? '', { flag: 'wx' });
    if (existsSync(file)) chmodSync(tmp, statSync(file).mode);
    renameSync(tmp, file);
  }

  change.status = 'undone';
  change.reviewedAt = Date.now();
  change.reason = 'Undone';
  save();
  return change;
}
