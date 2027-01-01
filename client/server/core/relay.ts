/** Connects this PC to LocalPilot Server: registers, logs in, answers relayed MCP requests. */
import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign, createPrivateKey, createPublicKey } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_MESSAGE_BYTES, PROTOCOL_VERSION, type ClientMessage, type ServerMessage,
} from '../../../protocol/messages.js';
import type { RelayStatus } from '../../shared/types.js';
import { DATA_DIR } from '../config.js';
import { mcp } from '../mcp/server.js';
import { runRelayed } from './context.js';

const server = (process.env.RELAY_URL ?? 'https://localpilot.evelocore.com').replace(/\/+$/, '');
const file = path.join(DATA_DIR, 'relay.json');

type Saved = { enabled: boolean; privateKey?: string; code?: string; deviceId?: string; name?: string; email?: string };
const saved: Saved = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { enabled: false };
const save = () => {
  writeFileSync(file + '.tmp', JSON.stringify(saved), { mode: 0o600 });
  renameSync(file + '.tmp', file);
};

type Approval = RelayStatus['approvals'][number] & { expires: number };
let approvals: Approval[] = [];
let socket: WebSocket | undefined;
let online = false;
let planLevel = 1;
let error = '';
let banned = false;
let rateLimit: RelayStatus['rateLimit'];
let delay = 1000;
let retry: NodeJS.Timeout | undefined;
let watchdog: NodeJS.Timeout | undefined;
let generation = 0; // a newer connect or disconnect cancels older attempts

/** Stable per Windows/Linux install, so reinstalling the app keeps the same account. */
function deviceSecret() {
  const sharedDir = process.platform === 'win32'
    ? path.join(process.env.LOCALAPPDATA ?? os.homedir(), 'LocalPilot')
    : path.join(os.homedir(), '.local', 'share', 'LocalPilot');
  const secretFile = path.join(sharedDir, 'device.secret');
  mkdirSync(sharedDir, { recursive: true });
  if (!existsSync(secretFile)) {
    try { writeFileSync(secretFile, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' }); }
    catch { /* another LocalPilot instance created it concurrently */ }
  }
  return readFileSync(secretFile, 'utf8').trim();
}
/** Creates the account, or gives an existing one a new link. */
async function register(regenerateLink = false) {
  saved.privateKey ??= generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const publicKey = createPublicKey(createPrivateKey(saved.privateKey)).export({ type: 'spki', format: 'pem' });
  const deviceHash = createHash('sha256').update(deviceSecret()).digest('hex');
  const res = await fetch(`${server}/api/device`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ publicKey, deviceHash, ...(regenerateLink ? { regenerateLink: true } : {}) }),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({})) as { code?: string; error?: string };
  if (!res.ok || !data.code) throw new Error(data.error ?? `Server answered ${res.status}`);
  saved.code = data.code;
  save();
}

async function answer(request: Extract<ServerMessage, { type: 'request' }>) {
  const reply = (status: number, body: string, headers: Record<string, string> = {}): ClientMessage =>
    ({ type: 'response', id: request.id, status, headers, body });
  // GET opens a long-lived stream, which the relay cannot carry.
  if (request.method !== 'POST') return reply(405, '');
  let timer: NodeJS.Timeout | undefined;
  try {
    const work = runRelayed(async () => {
      const res = await mcp.fetch(new Request('http://localpilot.relay/mcp', {
        method: 'POST', headers: request.headers, body: request.body,
      }));
      const headers: Record<string, string> = {};
      res.headers.forEach((value, name) => { headers[name] = value; });
      const body = await res.text();
      if (res.status === 429) {
        try {
          const data = JSON.parse(body) as { metric?: 'rpm' | 'rph' | 'rpd'; limit?: number; used?: number };
          if (data.metric && Number.isFinite(data.limit) && Number.isFinite(data.used)) {
            rateLimit = { metric: data.metric, limit: data.limit!, used: data.used!, retryAfter: Math.max(1, Number(res.headers.get('retry-after')) || 60), at: Date.now() };
          }
        } catch { /* ignore a non-JSON rate-limit response */ }
      }
      return reply(res.status, body, headers);
    });
    const timeout = new Promise<ClientMessage>((done) => { timer = setTimeout(() => done(reply(504, '')), 55_000); });
    const result = await Promise.race([work, timeout]);
    if (Buffer.byteLength(JSON.stringify(result)) <= MAX_MESSAGE_BYTES) return result;
    return reply(413, 'Response is too large for LocalPilot Server');
  } catch {
    return reply(500, '');
  } finally {
    clearTimeout(timer);
  }
}

function drop() {
  generation++;
  clearTimeout(retry);
  clearTimeout(watchdog);
  socket?.close();
  socket = undefined;
  online = false;
  approvals = [];
}

function schedule() {
  retry = setTimeout(() => void connect(), delay);
  delay = Math.min(delay * 2, 30_000);
}

async function connect(mayRegister = true) {
  drop();
  if (!saved.enabled) return;
  const mine = generation;
  try {
    if (!saved.code || !saved.privateKey) await register();
  } catch (e) {
    if (mine !== generation) return;
    error = `Could not reach LocalPilot Server: ${(e as Error).message}`;
    return schedule();
  }
  if (mine !== generation) return;

  const ws = new WebSocket(`${server.replace(/^http/, 'ws')}/device`);
  socket = ws;

  const lost = (status: number, reason = '') => {
    if (mine !== generation) return;
    drop();
    if (status === 4002) return void (error = 'Update LocalPilot to use LocalPilot Server.');
    if (status === 4004) return void (error = error || 'Another LocalPilot on this PC took over the connection.');
    if (status === 4003 && mayRegister) {
      saved.code = undefined; // the server no longer knows this link
      return void connect(false);
    }
    error = 'Disconnected. Reconnecting…';
    schedule();
  };
  const watch = () => {
    clearTimeout(watchdog);
    // The server sends an application ping every 30 s. Allow 15 s for network delay.
    watchdog = setTimeout(() => lost(1006), 45_000);
  };
  watch();

  ws.onclose = (event) => lost(event.code, event.reason);
  ws.onerror = () => {}; // close follows
  ws.onmessage = async (event) => {
    if (mine !== generation) return;
    watch();
    try {
      const message = JSON.parse(String(event.data)) as ServerMessage;
      if (message.type === 'challenge') {
        const signature = sign(null, Buffer.from(message.nonce), createPrivateKey(saved.privateKey!)).toString('base64');
        ws.send(JSON.stringify({ type: 'auth', version: PROTOCOL_VERSION, code: saved.code!, signature } satisfies ClientMessage));
      } else if (message.type === 'ready') {
        planLevel = Number.isInteger(message.level) && message.level >= 1 ? message.level : 1;
        online = true;
        banned = false;
        error = '';
        delay = 1000;
        ws.send(JSON.stringify({
          type: 'profile',
          name: saved.name ?? '',
          email: saved.email ?? '',
        } satisfies ClientMessage));
      } else if (message.type === 'plan') {
        if (Number.isInteger(message.level) && message.level >= 1) planLevel = message.level;
      } else if (message.type === 'account-status') {
        banned = !message.active;
        error = banned ? message.reason || 'Your account has been banned.' : '';
      } else if (message.type === 'disconnect') {
        online = false;
        approvals = [];
        error = message.reason || 'Another LocalPilot instance took over this connection.';
        clearTimeout(retry);
        clearTimeout(watchdog);
        ws.close(4004, 'Replaced');
      } else if (message.type === 'approve') {
        const { id, client, returnTo, userCode } = message;
        approvals = [...approvals, { id, client, returnTo, userCode, expires: Date.now() + 120_000 }];
      } else if (message.type === 'request') {
        const result = banned
          ? { type: 'response' as const, id: message.id, status: 403, headers: {}, body: JSON.stringify({ error: 'Account banned', reason: error }) }
          : await answer(message);
        if (mine === generation) ws.send(JSON.stringify(result));
      }
    } catch {
      ws.close();
    }
  };
}

export function relayStatus(): RelayStatus {
  approvals = approvals.filter((a) => a.expires > Date.now());
  return {
    enabled: saved.enabled,
    online,
    error,
    banned,
    url: saved.enabled && saved.code ? `${server}/u/${saved.code}/mcp` : undefined,
    name: saved.name ?? '',
    email: saved.email ?? '',
    deviceId: saved.deviceId ? createHash('sha256').update(saved.deviceId).digest('hex').slice(0, 16) : undefined,
    planLevel,
    rateLimit,
    approvals: approvals.map(({ expires, ...approval }) => approval),
  };
}

export function setRelayProfile(name: string, email: string) {
  saved.name = name.trim().slice(0, 80);
  saved.email = email.trim().slice(0, 254);
  save();
  if (socket && online) {
    socket.send(JSON.stringify({
      type: 'profile',
      name: saved.name,
      email: saved.email,
    } satisfies ClientMessage));
  }
}

export function setRelay(enabled: boolean) {
  saved.enabled = enabled;
  save();
  error = '';
  delay = 1000;
  void connect();
}

/** Restarts only the cloud WebSocket connection, keeping the current account/link. */
export function reconnectRelay() {
  if (!saved.enabled) throw new Error('Enable LocalPilot Server before reconnecting');
  error = 'Reconnecting…';
  delay = 1000;
  void connect();
}

/** A new link. The old one and every AI client signed in through it stop working. */
export async function regenerateLink() {
  await register(true);
  void connect();
}

export function decide(id: string, allow: boolean) {
  if (!approvals.some((a) => a.id === id) || !socket || !online) throw new Error('This request is no longer waiting');
  socket.send(JSON.stringify({ type: 'approval', id, allow } satisfies ClientMessage));
  approvals = approvals.filter((a) => a.id !== id);
}

export const startRelay = () => void connect();
export const stopRelay = () => drop();
