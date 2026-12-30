import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';

mkdirSync('.data', { recursive: true });
export const DATA_DIR = realpathSync('.data');

const tokenFile = path.join(DATA_DIR, 'token');
if (!existsSync(tokenFile)) writeFileSync(tokenFile, randomBytes(32).toString('hex'), { mode: 0o600 });

export const TOKEN = process.env.MCP_TOKEN || readFileSync(tokenFile, 'utf8').trim();
export const MCP_PORT = Number(process.env.MCP_PORT ?? 8790);
export const PANEL_PORT = Number(process.env.PANEL_PORT ?? 8788);
export const MAX_BYTES = 1_000_000;
