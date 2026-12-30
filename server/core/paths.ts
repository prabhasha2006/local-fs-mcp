import { lstatSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import { state } from './store.js';

const BLOCKED = [/^\.git$/i, /^\.ssh$/i, /^\.aws$/i, /^\.env/i, /^\.data$/i, /\.(pem|key|p12|pfx)$/i, /^id_(rsa|ed25519|ecdsa)/i];

export function inside(parent: string, child: string) {
  const rel = path.relative(parent, child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

/** Follow symlinks, including for paths that do not exist yet. */
function real(target: string): string {
  try {
    lstatSync(target);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    const parent = path.dirname(target);
    return parent === target ? target : path.join(real(parent), path.basename(target));
  }
  return realpathSync(target); // throws on a dangling link
}

export function resolveSafe(input: string, write = false): string {
  if (!path.isAbsolute(input)) throw new Error('Use an absolute path (see list_roots).');
  const full = real(path.resolve(input));
  const root = state.roots
    .filter((r) => inside(r.path, full))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!root) throw new Error(`No access to ${input}`);
  if (write && root.mode !== 'propose') throw new Error(`${root.path} is read-only`);
  const blocked = full.split(path.sep).some((part) => BLOCKED.some((re) => re.test(part)));
  if (blocked || inside(DATA_DIR, full)) throw new Error(`Blocked path: ${input}`);
  return full;
}
