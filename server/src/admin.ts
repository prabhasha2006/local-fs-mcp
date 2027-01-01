/**
 * Read-only admin panel API: accounts and their in-progress relay requests.
 * Disabled unless ADMIN_PASSKEY is set.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response, type Router } from 'express';
import { listAccounts, type Account } from './db.js';
import { createRates } from './rates.js';

const SESSION_MS = 12 * 3_600_000;
const WINDOW_MS = 15 * 60_000;
const COOKIE = 'lp_admin';

const digest = (value: string) => createHash('sha256').update(value).digest();

/** MCP tool name -> the group it is counted in. Tools not listed (status checks, etc.) are not counted. */
const KINDS: Record<string, string> = {
  patch_file: 'edit', create_file: 'create', save_file: 'create', delete_file: 'delete', rename_file: 'rename',
  run_command: 'cmd', run_powershell: 'ps', read_file: 'read', list_dir: 'read', list_roots: 'read', search: 'read',
};

/** Only the tool name is looked at: arguments and file contents are never kept. */
function kindsIn(body: string): string[] {
  try {
    return [JSON.parse(body)].flat().flatMap((m) => {
      const name = m?.method === 'tools/call' ? m.params?.name : undefined;
      return typeof name === 'string' && Object.hasOwn(KINDS, name) ? [KINDS[name]] : [];
    });
  } catch {
    return [];
  }
}

export function createAdmin(online: Map<string, unknown>, waiting: Map<string, { accountId: string }>) {
  const router: Router = express.Router();
  const sessions = new Map<string, number>(); // token -> expires
  const viewers = new Map<Response, string>(); // stream -> session token
  const totals = new Map<string, Record<string, number>>(); // accountId -> tool calls by kind since start
  const rates = createRates(process.env.RATE_IGNORE ?? '', [...new Set(Object.values(KINDS))]);
  const failures = new Map<string, number>(); // ip -> failed logins in this window
  let allFailures = 0;
  let windowEnds = 0;

  const token = (req: Request) =>
    new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`).exec(req.get('cookie') ?? '')?.[1] ?? '';
  const valid = (t: string) => (sessions.get(t) ?? 0) > Date.now();
  const cookie = (req: Request, value: string, maxAge: number) =>
    `${COOKIE}=${value}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${req.secure ? '; Secure' : ''}`;

  let accounts: Account[] = [];
  let loaded = 0;
  function snapshot() {
    if (Date.now() - loaded > 5_000) {
      accounts = listAccounts();
      loaded = Date.now();
    }
    const active = new Map<string, number>();
    for (const job of waiting.values()) active.set(job.accountId, (active.get(job.accountId) ?? 0) + 1);
    return JSON.stringify({
      ignored: rates.ignored,
      accounts: accounts.map((a) => ({
        ...rates.get(a.accountId),
        id: a.accountId,
        link: `${a.code.slice(0, 4)}••••••••`, // never send the whole link code
        online: online.has(a.accountId),
        active: active.get(a.accountId) ?? 0,
        counts: totals.get(a.accountId) ?? {},
      })),
    });
  }

  let last = '';
  let ticks = 0;
  let timer: NodeJS.Timeout | undefined;
  function tick() {
    for (const [res, t] of viewers) if (!valid(t)) res.end();
    const data = snapshot();
    const beat = ++ticks % 40 === 0; // keeps proxies from closing a quiet stream
    for (const res of viewers.keys()) {
      if (res.writableEnded) continue;
      if (data !== last) res.write(`data: ${data}\n\n`);
      else if (beat) res.write(': ping\n\n');
    }
    last = data;
  }

  router.get('/admin', (_req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    res.sendFile(path.join(import.meta.dirname, '../web/dist/index.html'));
  });

  router.use('/api/admin', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!process.env.ADMIN_PASSKEY) return void res.status(404).json({ error: 'Admin panel is disabled' });
    next();
  });

  router.post('/api/admin/login', express.json({ limit: '1kb' }), (req, res) => {
    if (Date.now() > windowEnds) {
      failures.clear();
      allFailures = 0;
      windowEnds = Date.now() + WINDOW_MS;
    }
    const ip = req.ip ?? '';
    const count = failures.get(ip) ?? 0;
    if (count >= 5 || allFailures >= 30) return void res.status(429).json({ error: 'Too many attempts' });
    const passkey = req.body?.passkey;
    if (typeof passkey !== 'string' || !timingSafeEqual(digest(passkey), digest(process.env.ADMIN_PASSKEY!))) {
      failures.set(ip, count + 1);
      allFailures++;
      return void res.status(401).json({ error: 'Wrong passkey' });
    }
    for (const [t, expires] of sessions) if (expires < Date.now()) sessions.delete(t);
    const t = randomBytes(32).toString('base64url');
    sessions.set(t, Date.now() + SESSION_MS);
    res.set('Set-Cookie', cookie(req, t, SESSION_MS / 1000)).sendStatus(204);
  });

  router.post('/api/admin/logout', (req, res) => {
    sessions.delete(token(req));
    res.set('Set-Cookie', cookie(req, '', 0)).sendStatus(204);
  });

  router.get('/api/admin/session', (req, res) => void res.sendStatus(valid(token(req)) ? 204 : 401));

  router.get('/api/admin/events', (req, res) => {
    const t = token(req);
    if (!valid(t)) return void res.sendStatus(401);
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.write(`data: ${snapshot()}\n\n`);
    viewers.set(res, t);
    timer ??= setInterval(tick, 500);
    res.on('close', () => {
      viewers.delete(res);
      if (!viewers.size) {
        clearInterval(timer);
        timer = undefined;
        last = '';
      }
    });
  });

  /** Call once for each request handed to a PC, with its JSON-RPC body. */
  function count(accountId: string, body: string) {
    for (const kind of kindsIn(body)) {
      const total = totals.get(accountId) ?? {};
      total[kind] = (total[kind] ?? 0) + 1;
      totals.set(accountId, total);
      rates.add(accountId, kind);
    }
  }

  return { router, count };
}
