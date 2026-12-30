import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AuthMode, Change, Command, Root } from '../../shared/types.js';
import { DATA_DIR } from '../config.js';

const file = path.join(DATA_DIR, 'state.json');

export const state: { roots: Root[]; changes: Change[]; commands?: Command[]; auth?: AuthMode } = existsSync(file)
  ? JSON.parse(readFileSync(file, 'utf8'))
  : { roots: [], changes: [] };

export function save() {
  writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
  renameSync(file + '.tmp', file);
}
