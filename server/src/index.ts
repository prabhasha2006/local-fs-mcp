import './env.js';
import { randomBytes, randomUUID, verify } from 'node:crypto';
import { createServer } from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import {
  MAX_MESSAGE_BYTES, PROTOCOL_VERSION, type ClientMessage, type ServerMessage,
} from '../../protocol/messages.js';
import { createAdmin } from './admin.js';
import { findByCode, register, updateAccountProfile } from './db.js';
import { baseUrl, createOauth, validAccess } from './oauth.js';

type Reply = Extract<ClientMessage, { type: 'response' }>;

const online = new Map<string, WebSocket>(); // accountId -> PC
const waiting = new Map<string, { accountId: string; done: (reply: Reply) => void }>();
const created = new Map<string, number>(); // ip+day -> registrations

// Drop old per-IP registration counters so long-running servers stay bounded.
const registrationCleanup = setInterval(() => {
  const today = new Date().toISOString().slice(0, 10);
  for (const key of created.keys()) if (!key.endsWith(` ${today}`)) created.delete(key);
}, 60 * 60_000);
registrationCleanup.unref();

export const app = express();
app.set('trust proxy', 'loopback'); // Caddy runs on the same machine
app.use(express.static(path.join(process.cwd(), 'web/dist')));
const admin = createAdmin(online, waiting);
app.use(admin.router);

const oauth = createOauth((accountId, message) => {
  const pc = online.get(accountId);
  pc?.send(JSON.stringify(message));
  return !!pc;
});
app.use(oauth.router);

/** A PC must not set cookies or serve runnable pages on this domain, where sign-in also lives. */
function relay(res: express.Response, reply: Reply) {
  for (const name of ['content-type', 'mcp-session-id', 'mcp-protocol-version', 'cache-control']) {
    const value = reply.headers?.[name];
    if (typeof value === 'string') res.set(name, value);
  }
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  const ok = Number.isInteger(reply.status) && reply.status >= 200 && reply.status < 600;
  res.status(ok ? reply.status : 502).send(typeof reply.body === 'string' ? reply.body : '');
}

app.post('/api/device', express.json({ limit: '4kb' }), (req, res) => {
  const key = `${req.ip} ${new Date().toISOString().slice(0, 10)}`;
  const count = created.get(key) ?? 0;
  if (count >= 5) return void res.status(429).json({ error: 'Too many accounts today' });
  const { publicKey, deviceHash, regenerateLink } = req.body ?? {};
  if (typeof publicKey !== 'string' || !/^[a-f0-9]{64}$/.test(deviceHash) ||
      (regenerateLink !== undefined && typeof regenerateLink !== 'boolean')) {
    return void res.status(400).json({ error: 'Invalid request' });
  }
  try {
    const result = register(publicKey, deviceHash, regenerateLink === true);
    if (result.keyChanged) {
      const previous = online.get(result.accountId);
      if (previous && previous.readyState === previous.OPEN) {
        previous.send(JSON.stringify({ type: 'disconnect', reason: 'Another LocalPilot instance is taking over this connection.' }));
        previous.close(4004, 'Replaced by a newer instance');
      }
      online.delete(result.accountId);
      for (const [id, job] of waiting) {
        if (job.accountId === result.accountId) {
          waiting.delete(id);
          job.done({ type: 'response', id, status: 503, headers: {}, body: 'Connection replaced by another LocalPilot instance' });
        }
      }
    }
    if (result.isNew) created.set(key, count + 1); // the cap is on new accounts, not new links
    res.json({ code: result.code });
  } catch (error) {
    console.error('[Registration] Failed:', error);
    res.status(400).json({ error: 'Registration failed' });
  }
});

app.all('/u/:code/mcp', express.text({ type: '*/*', limit: MAX_MESSAGE_BYTES }), (req, res) => {
  const account = findByCode(String(req.params.code));
  if (!account || !validAccess(req.get('authorization') ?? '', account)) {
    const metadata = `${baseUrl(req)}/.well-known/oauth-protected-resource/u/${encodeURIComponent(String(req.params.code))}/mcp`;
    return void res.status(401).set('WWW-Authenticate', `Bearer resource_metadata="${metadata}"`)
      .json({ error: 'Sign in required' });
  }
  if (account.active === false) return void res.status(403).json({ error: 'Account banned', reason: account.deactivationReason ?? '' });
  const rate = admin.check(account.accountId, typeof req.body === 'string' ? req.body : '');
  if (!rate.allowed) return void res.status(429).set('Retry-After', '60').json({
    error: 'Rate limit exceeded', metric: rate.metric, limit: rate.limit, used: rate.used,
  });
  const pc = online.get(account.accountId);
  if (!pc) return void res.status(503).json({ error: 'PC is offline' });

  const id = randomUUID();
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    // Never the Authorization header: the PC does not need the token.
    if (typeof value === 'string' && (name === 'accept' || name === 'content-type' || name.startsWith('mcp-'))) {
      headers[name] = value;
    }
  }
  const timer = setTimeout(() => { waiting.delete(id); res.sendStatus(504); }, 60_000);
  waiting.set(id, {
    accountId: account.accountId,
    done: (reply) => { clearTimeout(timer); relay(res, reply); },
  });
  const message: ServerMessage = {
    type: 'request', id, method: req.method, headers, body: typeof req.body === 'string' ? req.body : '',
  };
  pc.send(JSON.stringify(message));
  admin.count(account.accountId, message.body);
});

export const server = createServer(app);
const sockets = new WebSocketServer({ server, path: '/device', maxPayload: MAX_MESSAGE_BYTES });

sockets.on('connection', (socket) => {
  const nonce = randomBytes(32).toString('hex');
  let accountId = '';
  const timer = setTimeout(() => socket.close(4001, 'Login timeout'), 10_000);
  const send = (message: ServerMessage) => socket.send(JSON.stringify(message));
  send({ type: 'challenge', nonce });

  socket.on('error', () => socket.terminate());
  socket.on('message', (data) => {
    try {
      const message = JSON.parse(data.toString()) as ClientMessage;
      if (!accountId) {
        if (message.type !== 'auth' || message.version !== PROTOCOL_VERSION) return socket.close(4002, 'Please update');
        const account = findByCode(String(message.code));
        const valid = account && verify(null, Buffer.from(nonce), account.publicKey, Buffer.from(message.signature, 'base64'));
        if (!account || !valid) return socket.close(4003, 'Login failed');
        clearTimeout(timer);
        accountId = account.accountId;
        const previous = online.get(accountId);
        if (previous && previous !== socket && previous.readyState === previous.OPEN) {
          previous.send(JSON.stringify({ type: 'disconnect', reason: 'Another LocalPilot instance has taken over this connection.' }));
          previous.close(4004, 'Replaced by a newer instance');
        }
        online.set(accountId, socket);
        let alive = true;
        socket.on('pong', () => { alive = true; });
        const heartbeat = setInterval(() => {
          if (!alive) return socket.terminate();
          alive = false;
          socket.ping();
          send({ type: 'ping' });
        }, 30_000);
        socket.on('close', () => clearInterval(heartbeat));
        send({ type: 'ready', level: account.level ?? 1 });
        send({ type: 'account-status', active: account.active !== false, reason: account.active === false ? account.deactivationReason ?? '' : '' });
        return;
      }
      if (message.type === 'profile') {
        const name = typeof message.name === 'string' ? message.name.trim().slice(0, 80) : '';
        const email = typeof message.email === 'string' ? message.email.trim().slice(0, 254) : '';
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
        updateAccountProfile(accountId, name, email);
        return;
      }
      if (message.type === 'approval') return oauth.answer(accountId, String(message.id), message.allow === true);
      if (message.type !== 'response') return;
      const job = waiting.get(message.id);
      if (job?.accountId !== accountId) return; // a PC can only answer its own requests
      waiting.delete(message.id);
      job.done(message);
    } catch {
      socket.close(4000, 'Bad message');
    }
  });
  socket.on('close', () => {
    clearTimeout(timer);
    if (online.get(accountId) === socket) online.delete(accountId);
  });
});

const port = Number(process.env.PORT ?? 3973);
server.listen(port, '0.0.0.0', () => console.log(`LocalPilot Server: http://localhost:${port}`));
