import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Variables already set in the shell win over the file.
if (existsSync('.env')) process.loadEnvFile('.env');

mkdirSync('.data', { recursive: true });
export const DATA_DIR = realpathSync('.data');

const tokenFile = path.join(DATA_DIR, 'token');
if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(32).toString('hex'), { mode: 0o600 });

export let TOKEN = process.env.MCP_TOKEN || readFileSync(tokenFile, 'utf8').trim();

/** Replaces the key; the old one stops working at once. */
export function regenerateToken() {
  if (process.env.MCP_TOKEN) throw new Error('The key is set by MCP_TOKEN. Change that variable and restart.');
  const next = randomBytes(32).toString('hex');
  writeFileSync(tokenFile, next, { mode: 0o600 });
  TOKEN = next;
}
export const MCP_PORT = Number(process.env.MCP_PORT ?? 8790);
export const PANEL_PORT = Number(process.env.PANEL_PORT ?? 8788);
export const MAX_BYTES = 1_000_000;
