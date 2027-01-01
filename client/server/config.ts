import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

// Variables already set in the shell win over the file.
if (existsSync('.env')) process.loadEnvFile('.env');

const dataPath = process.env.LOCALPILOT_DATA_DIR ?? (
  process.env.LOCALPILOT_DESKTOP === '1'
    ? path.join(process.env.LOCALAPPDATA ?? process.cwd(), 'LocalPilot', 'data')
    : '.data'
);
mkdirSync(dataPath, { recursive: true });

// When moving from the browser-launched client to the desktop app, preserve
// its existing relay identity instead of silently creating a second account.
if (process.env.LOCALPILOT_DESKTOP === '1') {
  const legacyRelay = path.join(process.cwd(), '.data', 'relay.json');
  const desktopRelay = path.join(dataPath, 'relay.json');
  if (!existsSync(desktopRelay) && existsSync(legacyRelay)) {
    copyFileSync(legacyRelay, desktopRelay);
  }
}

export const DATA_DIR = realpathSync(dataPath);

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
