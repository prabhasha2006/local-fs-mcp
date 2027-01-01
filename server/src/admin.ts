/**
 * Read-only admin panel API: accounts and their in-progress relay requests.
 * Disabled unless ADMIN_PASSKEY is set.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response, type Router } from 'express';
import { deleteAccount, getSetting, listAccounts, setSetting, updateAccountLevel, updateAccountStatus, type Account } from './db.js';
import { createRates } from './rates.js';

const SESSION_MS = 12 * 3_600_000;
const WINDOW_MS = 15 * 60_000;
type RateMetric = 'rpm' | 'rph' | 'rpd';
type RateLimit = { id: string; metric: RateMetric; value: number; level: number };
const LIMITS_KEY = 'rate_limits';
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

export function createAdmin(online: Map<string, { send?: (data: string) => void; close?: (code?: number, reason?: string) => void }>, waiting: Map<string, { accountId: string; done: (reply: { type: 'response'; id: string; status: number; headers: Record<string, string>; body: string }) => void }>) {
  const router: Router = express.Router();
  const sessions = new Map<string, number>(); // token -> expires
  const viewers = new Map<Response, string>(); // stream -> session token
  const totals = new Map<string, Record<string, number>>(); // accountId -> tool calls by kind since start
  const rates = createRates(process.env.RATE_IGNORE ?? '', [...new Set(Object.values(KINDS))]);
  function readLimits(): RateLimit[] {
    try {
      const parsed: unknown = JSON.parse(getSetting(LIMITS_KEY) ?? '[]');
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((item): item is RateLimit => !!item && typeof item === 'object'
        && typeof item.id === 'string' && ['rpm', 'rph', 'rpd'].includes(item.metric)
        && Number.isInteger(item.value) && item.value > 0 && item.value <= 1_000_000
        && Number.isInteger(item.level) && item.level >= 1 && item.level <= 100);
    } catch { return []; }
  }
  let limits = readLimits();
  const kinds = [...new Set(Object.values(KINDS))];
  const failures = new Map<string, number>(); // ip -> failed logins in this window
  let allFailures = 0;
  let windowEnds = 0;

  // Expired admin sessions and login-attempt IPs must not accumulate indefinitely.
  const maintenance = setInterval(() => {
    const now = Date.now();
    for (const [session, expires] of sessions) if (expires <= now) sessions.delete(session);
    if (now >= windowEnds) {
      failures.clear();
      allFailures = 0;
      windowEnds = now + WINDOW_MS;
    }
  }, 60_000);
  maintenance.unref();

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
      limits,
      accounts: accounts.map((a) => ({
        level: a.level ?? 1,
        ...rates.get(a.accountId),
        id: a.accountId,
        name: a.name ?? '',
        email: a.email ?? '',
        enabled: a.active !== false,
        deactivationReason: a.deactivationReason ?? '',
        deviceId: a.deviceHash.slice(0, 16),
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

  router.get(['/admin', '/admin/', '/admin/devices', '/admin/devices/'], (_req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' });
    res.sendFile(path.join(process.cwd(), 'web/dist/index.html'));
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

  let webUpdate = { running: false, step: 'Idle', output: '', error: '', success: false };
  const runUpdateCommand = (command: string, args: string[], cwd: string) => new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { cwd, shell: process.platform === 'win32', windowsHide: true });
    child.stdout.on('data', (data: Buffer) => { webUpdate.output = (webUpdate.output + data.toString()).slice(-20_000); });
    child.stderr.on('data', (data: Buffer) => { webUpdate.output = (webUpdate.output + data.toString()).slice(-20_000); });
    child.on('error', reject);
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code ?? 'unknown'}`)));
  });

  router.get('/api/admin/update-web', (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    res.json(webUpdate);
  });

  router.post('/api/admin/update-web/dismiss', (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    if (webUpdate.running) return void res.status(409).json({ error: 'Cannot dismiss an update while it is running' });
    webUpdate = { running: false, step: 'Idle', output: '', error: '', success: false };
    res.sendStatus(204);
  });

  router.post('/api/admin/update-web', (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    if (webUpdate.running) return void res.status(409).json({ error: 'A web update is already running' });

    webUpdate = { running: true, step: 'Starting update…', output: '', error: '', success: false };
    const root = path.resolve(process.cwd(), '..');
    const web = path.join(process.cwd(), 'web');
    res.status(202).json(webUpdate);

    void (async () => {
      try {
        webUpdate.step = 'Pulling latest changes';
        await runUpdateCommand('git', ['pull'], root);
        webUpdate.step = 'Installing dependencies';
        await runUpdateCommand('npm', ['i'], web);
        webUpdate.step = 'Building web panel';
        await runUpdateCommand('npm', ['run', 'build'], web);
        webUpdate.step = 'Update completed';
        webUpdate.success = true;
      } catch (error) {
        webUpdate.step = 'Update failed';
        webUpdate.error = error instanceof Error ? error.message : 'Update failed';
      } finally {
        webUpdate.running = false;
      }
    })();
  });

  router.put('/api/admin/accounts/:id/level', express.json({ limit: '1kb' }), (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    const level = req.body?.level;
    const accountId = String(req.params.id);
    if (!Number.isInteger(level) || level < 1 || level > 100) return void res.status(400).json({ error: 'Account level must be an integer from 1 to 100' });
    if (!listAccounts().some((account) => account.accountId === accountId)) return void res.status(404).json({ error: 'Account not found' });
    try {
      updateAccountLevel(accountId, level);
      const device = online.get(accountId) as { send?: (data: string) => void } | undefined;
      device?.send?.(JSON.stringify({ type: 'plan', level }));
      loaded = 0;
      last = '';
      res.json({ id: accountId, level });
    } catch { res.status(500).json({ error: 'Could not update account level' }); }
  });

  router.put('/api/admin/accounts/:id/status', express.json({ limit: '2kb' }), (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    const { active, reason, logout = false } = req.body ?? {};
    const accountId = String(req.params.id);
    if (typeof active !== 'boolean' || typeof logout !== 'boolean' || (reason !== undefined && (typeof reason !== 'string' || reason.length > 500))) {
      return void res.status(400).json({ error: 'Provide an active status and an optional reason of up to 500 characters' });
    }
    if (!listAccounts().some((account) => account.accountId === accountId)) return void res.status(404).json({ error: 'Account not found' });
    try {
      updateAccountStatus(accountId, active, reason ?? '');
      const device = online.get(accountId);
      device?.send?.(JSON.stringify({ type: 'account-status', active, reason: active ? '' : reason ?? '' }));
      if (!active && logout && device) {
        device.send?.(JSON.stringify({ type: 'disconnect', reason: 'Your LocalPilot account was deactivated by an administrator.' }));
        online.delete(accountId);
        device.close?.(4004, 'Account deactivated');
      }
      if (!active) {
        for (const [id, job] of waiting) if (job.accountId === accountId) {
          waiting.delete(id);
          job.done({ type: 'response', id, status: 403, headers: {}, body: JSON.stringify({ error: 'Account deactivated' }) });
        }
      }
      loaded = 0;
      last = '';
      res.json({ id: accountId, active, reason: active ? '' : reason ?? '' });
    } catch { res.status(500).json({ error: 'Could not update account status' }); }
  });

  router.delete('/api/admin/accounts/:id', (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    const accountId = String(req.params.id);
    if (!listAccounts().some((account) => account.accountId === accountId)) return void res.status(404).json({ error: 'Account not found' });
    try {
      const device = online.get(accountId);
      device?.send?.(JSON.stringify({ type: 'disconnect', reason: 'Your LocalPilot account was deleted by an administrator.' }));
      online.delete(accountId);
      device?.close?.(4004, 'Account deleted');
      for (const [id, job] of waiting) if (job.accountId === accountId) {
        waiting.delete(id);
        job.done({ type: 'response', id, status: 403, headers: {}, body: JSON.stringify({ error: 'Account deleted' }) });
      }
      deleteAccount(accountId);
      totals.delete(accountId);
      loaded = 0;
      last = '';
      res.sendStatus(204);
    } catch { res.status(500).json({ error: 'Could not delete account' }); }
  });

  router.get('/api/admin/limits', (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    res.json({ limits, levels: [{ level: 1, name: 'Free Plan' }] });
  });

  router.put('/api/admin/limits', express.json({ limit: '32kb' }), (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    const input = req.body?.limits;
    if (!Array.isArray(input) || input.length > 100) return void res.status(400).json({ error: 'Provide up to 100 limit rules' });
    const next: RateLimit[] = [];
    for (const item of input) {
      if (!item || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(item.id)
        || !['rpm', 'rph', 'rpd'].includes(item.metric) || !Number.isInteger(item.value) || item.value < 1 || item.value > 1_000_000
        || !Number.isInteger(item.level) || item.level < 1 || item.level > 100) {
        return void res.status(400).json({ error: 'Each rule needs a valid ID, metric, value and account level' });
      }
      if (next.some((rule) => rule.id === item.id)) return void res.status(400).json({ error: 'Limit IDs must be unique' });
      next.push({ id: item.id, metric: item.metric, value: item.value, level: item.level });
    }
    try {
      setSetting(LIMITS_KEY, JSON.stringify(next));
      limits = next;
      last = '';
      res.json({ limits });
    } catch { res.status(500).json({ error: 'Could not save limits' }); }
  });

  // CSV is a portable backup of rolling rate windows and command totals.
  router.get('/api/admin/usage.csv', (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    const header = [
      'accountId', 'rpmStart', 'rpmCurrent', 'rpmPrevious',
      'rphStart', 'rphCurrent', 'rphPrevious',
      'rpdStart', 'rpdCurrent', 'rpdPrevious',
      ...kinds.map((kind) => `count_${kind}`),
    ];
    const exportedRates = new Map(rates.exportState().map((item) => [item.accountId, item]));
    const rows = listAccounts().map((account) => {
      const rate = exportedRates.get(account.accountId);
      const empty = { start: 0, current: 0, previous: 0 };
      const windows = rate ?? { rpm: empty, rph: empty, rpd: empty };
      const counts = totals.get(account.accountId) ?? {};
      return [
        account.accountId,
        windows.rpm.start, windows.rpm.current, windows.rpm.previous,
        windows.rph.start, windows.rph.current, windows.rph.previous,
        windows.rpd.start, windows.rpd.current, windows.rpd.previous,
        ...kinds.map((kind) => counts[kind] ?? 0),
      ].join(',');
    });
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="localpilot-usage-backup.csv"',
    }).send([header.join(','), ...rows].join('\\r\\n'));
  });

  router.post('/api/admin/usage.csv', express.text({ type: ['text/csv', 'text/plain'], limit: '2mb' }), (req, res) => {
    if (!valid(token(req))) return void res.sendStatus(401);
    if (typeof req.body !== 'string' || !req.body.trim()) return void res.status(400).json({ error: 'CSV file is empty' });
    const lines = req.body.replace(/^\\uFEFF/, '').trim().split(/\\r?\\n/);
    const header = lines.shift()?.split(',') ?? [];
    const expected = [
      'accountId', 'rpmStart', 'rpmCurrent', 'rpmPrevious',
      'rphStart', 'rphCurrent', 'rphPrevious',
      'rpdStart', 'rpdCurrent', 'rpdPrevious',
      ...kinds.map((kind) => `count_${kind}`),
    ];
    if (header.join(',') !== expected.join(',')) return void res.status(400).json({ error: 'CSV format does not match this LocalPilot version' });
    const known = new Set(listAccounts().map((account) => account.accountId));
    const rateRows: unknown[] = [];
    const importedTotals = new Map<string, Record<string, number>>();
    for (const line of lines) {
      if (!line.trim()) continue;
      const cells = line.split(',');
      if (cells.length !== expected.length || !known.has(cells[0])) return void res.status(400).json({ error: 'CSV contains an invalid or unknown account row' });
      const nums = cells.slice(1).map(Number);
      if (nums.some((n) => !Number.isFinite(n) || n < 0)) return void res.status(400).json({ error: 'CSV contains invalid numeric values' });
      rateRows.push({
        accountId: cells[0],
        rpm: { start: nums[0], current: nums[1], previous: nums[2] },
        rph: { start: nums[3], current: nums[4], previous: nums[5] },
        rpd: { start: nums[6], current: nums[7], previous: nums[8] },
      });
      importedTotals.set(cells[0], Object.fromEntries(kinds.map((kind, index) => [kind, nums[9 + index]])));
    }
    rates.importState(rateRows);
    totals.clear();
    for (const [accountId, counts] of importedTotals) totals.set(accountId, counts);
    last = '';
    res.json({ imported: rateRows.length });
  });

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

  /** Check account-level rate caps before forwarding a request to its PC. */
  function check(accountId: string, body: string): { allowed: boolean; metric?: RateMetric; limit?: number; used?: number } {
    const account = accounts.find((item) => item.accountId === accountId) ?? listAccounts().find((item) => item.accountId === accountId);
    const level = account?.level ?? 1;
    const applicable = limits.filter((rule) => rule.level === level);
    const requested = kindsIn(body).filter((kind) => !rates.ignored.includes(kind)).length;
    if (!applicable.length || requested === 0) return { allowed: true };
    const usage = rates.get(accountId);
    for (const metric of ['rpm', 'rph', 'rpd'] as const) {
      const rules = applicable.filter((rule) => rule.metric === metric);
      if (!rules.length) continue;
      const cap = Math.min(...rules.map((rule) => rule.value));
      if (usage[metric] + requested > cap) return { allowed: false, metric, limit: cap, used: usage[metric] };
    }
    return { allowed: true };
  }

  /** Call once for each request handed to a PC, with its JSON-RPC body. */
  function count(accountId: string, body: string) {
    for (const kind of kindsIn(body)) {
      const total = totals.get(accountId) ?? {};
      total[kind] = (total[kind] ?? 0) + 1;
      totals.set(accountId, total);
      rates.add(accountId, kind);
    }
  }

  return { router, count, check };
}
