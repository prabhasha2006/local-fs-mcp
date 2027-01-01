import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../config.js';
import { state } from './store.js';

const BLOCKED = [/^\.git$/i, /^\.ssh$/i, /^\.aws$/i, /^\.data$/i, /\.(pem|key|p12|pfx)$/i, /^id_(rsa|ed25519|ecdsa)/i];

const ignoreFile = path.join(DATA_DIR, 'ignore.json');
if (!existsSync(ignoreFile)) writeFileSync(ignoreFile, JSON.stringify(['node_modules', '.env*'], null, 2));

/** Names (with optional *) from ignore.json. Read on every call so edits apply at once; a broken file denies access. */
function isIgnored(names: string[]) {
  const patterns = (JSON.parse(readFileSync(ignoreFile, 'utf8')) as string[]).map(
    (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i'));
  return names.some((name) => patterns.some((re) => re.test(name)));
}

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

/** write: true needs Write, false needs Read, 'any' only needs the folder to be shared.
 *  listing: only asks whether the name may be shown, so an ignored entry stays visible. */
export function resolveSafe(input: string, write: boolean | 'any' = false, listing = false): string {
  if (!path.isAbsolute(input)) throw new Error('Use an absolute path (see list_roots).');
  const full = real(path.resolve(input));
  const root = state.roots
    .filter((r) => inside(r.path, full))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!root) throw new Error(`No access to ${input}`);
  if (write === true && root.mode !== 'propose') throw new Error(`Write is off for ${root.path}`);
  if (write === false && root.read === false) throw new Error(`Read is off for ${root.path}`);
  const blocked = full.split(path.sep).some((part) => BLOCKED.some((re) => re.test(part)));
  if (blocked || inside(DATA_DIR, full)) throw new Error(`Blocked path: ${input}`);
  const parts = path.relative(root.path, full).split(path.sep);
  if (isIgnored(listing ? parts.slice(0, -1) : parts)) throw new Error(`Ignored by ignore.json: ${input}`);
  return full;
}
