/**
 * Minimal single-user OAuth 2.1 server: dynamic client registration, authorization code + PKCE, refresh tokens.
 * The owner proves who they are by pasting the API key from the local panel on the consent page.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { DATA_DIR, TOKEN } from '../config.js';
import { state } from '../core/store.js';

interface Client { id: string; name: string; redirects: string[] }
interface Grant { hash: string; type: 'access' | 'refresh'; client: string; key: string; expires: number }
interface Code { client: string; redirect: string; challenge: string; expires: number }

const file = path.join(DATA_DIR, 'oauth.json');
const db: { clients: Client[]; grants: Grant[] } = existsSync(file)
  ? JSON.parse(readFileSync(file, 'utf8'))
  : { clients: [], grants: [] };
const codes = new Map<string, Code>();

const save = () => {
  writeFileSync(file + '.tmp', JSON.stringify(db), { mode: 0o600 });
  renameSync(file + '.tmp', file);
};
const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const random = () => randomBytes(32).toString('base64url');

/** Set PUBLIC_URL (e.g. https://mcp.example.com) when a tunnel or proxy changes the Host header. */
export const baseUrl = (req: Request) =>
  process.env.PUBLIC_URL?.replace(/\/+$/, '') ??
  `${req.get('x-forwarded-proto') ?? req.protocol}://${req.get('x-forwarded-host') ?? req.get('host')}`;

/** Regenerating the API key changes sha(TOKEN), which disconnects every OAuth client. */
export function validAccess(header: string) {
  if (!header.startsWith('Bearer ')) return false;
  const hash = sha(header.slice(7));
  return db.grants.some((g) => g.hash === hash && g.type === 'access' && g.key === sha(TOKEN) && g.expires > Date.now());
}

function safeRedirect(value: string) {
  try {
    const u = new URL(value);
    if (u.hash) return false;
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return ['cursor:', 'vscode:', 'vscode-insiders:'].includes(u.protocol);
  } catch {
    return false;
  }
}

function issue(res: Response, client: string) {
  const access = random();
  const refresh = random();
  const key = sha(TOKEN);
  db.grants = db.grants.filter((g) => g.expires > Date.now() && g.key === key);
  db.grants.push(
    { hash: sha(access), type: 'access', client, key, expires: Date.now() + 3_600_000 },
    { hash: sha(refresh), type: 'refresh', client, key, expires: Date.now() + 30 * 86_400_000 },
  );
  save();
  res.set('Cache-Control', 'no-store').json({
    access_token: access, token_type: 'Bearer', expires_in: 3600, refresh_token: refresh,
  });
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Returns the client and the checked parameters, or null if the request cannot be trusted. */
function authRequest(q: Record<string, unknown>) {
  const get = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : '');
  const client = db.clients.find((c) => c.id === get('client_id'));
  if (!client || !client.redirects.includes(get('redirect_uri'))) return null;
  if (get('response_type') !== 'code' || get('code_challenge_method') !== 'S256' || !get('code_challenge')) return null;
  const fields = Object.fromEntries(
    ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state'].map((k) => [k, get(k)]),
  );
  return { client, fields };
}

function consent(res: Response, request: NonNullable<ReturnType<typeof authRequest>>, error = '') {
  const hidden = Object.entries(request.fields)
    .map(([k, v]) => `<input type="hidden" name="${k}" value="${escape(v)}">`).join('');
  const target = new URL(request.fields.redirect_uri);
  res.set({
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
  }).type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Connect to local-fs</title>
<body style="font:16px system-ui;max-width:420px;margin:48px auto;padding:0 16px">
<h1 style="font-size:22px">Connect to local-fs</h1>
<p><b>${escape(request.client.name)}</b> wants to use your shared folders. It will send you back to <b>${escape(target.host || target.protocol)}</b>.</p>
<p>Only continue if you started this connection.</p>
<form method="post" action="/authorize">${hidden}
<label>API key (copy it from the local panel)<br><input type="password" name="key" required autofocus style="width:100%;padding:8px;margin:6px 0 12px"></label>
<p style="color:#b00">${escape(error)}</p>
<button style="padding:8px 16px">Allow access</button>
</form>`);
}

export const oauth = express.Router();

oauth.use((req, res, next) => {
  const ours = req.path.startsWith('/.well-known/oauth-') || ['/register', '/authorize', '/token'].includes(req.path);
  if (ours && state.auth !== 'oauth') return void res.status(404).end();
  next();
});

oauth.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (req, res) => {
  res.json({ resource: `${baseUrl(req)}/mcp`, authorization_servers: [baseUrl(req)] });
});

oauth.get('/.well-known/oauth-authorization-server', (req, res) => {
  const base = baseUrl(req);
  res.json({
    issuer: base,
    authorization_endpoint: `${base}/authorize`,
    token_endpoint: `${base}/token`,
    registration_endpoint: `${base}/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    authorization_response_iss_parameter_supported: true,
  });
});

oauth.post('/register', express.json({ limit: '20kb' }), (req, res) => {
  const { redirect_uris: redirects, client_name: name } = req.body ?? {};
  if (!Array.isArray(redirects) || !redirects.length || redirects.length > 10 ||
      !redirects.every((r) => typeof r === 'string' && safeRedirect(r))) {
    return void res.status(400).json({ error: 'invalid_redirect_uri' });
  }
  const client = { id: random(), name: String(name ?? 'An app').slice(0, 80), redirects };
  db.clients = [...db.clients, client].slice(-100);
  save();
  res.status(201).json({
    client_id: client.id, client_name: client.name, redirect_uris: redirects,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
});

oauth.get('/authorize', (req, res) => {
  const request = authRequest(req.query);
  if (!request) return void res.status(400).send('Invalid authorization request');
  consent(res, request);
});

oauth.post('/authorize', express.urlencoded({ extended: false, limit: '20kb' }), (req, res) => {
  const request = authRequest(req.body ?? {});
  if (!request) return void res.status(400).send('Invalid authorization request');
  const key = String(req.body.key ?? '').trim();
  if (!timingSafeEqual(Buffer.from(sha(key)), Buffer.from(sha(TOKEN)))) {
    return consent(res, request, 'That key is not correct.');
  }
  const code = random();
  const { client_id: client, redirect_uri: redirect, code_challenge: challenge, state: opaque } = request.fields;
  codes.set(code, { client, redirect, challenge, expires: Date.now() + 60_000 });
  const url = new URL(redirect);
  url.searchParams.set('code', code);
  url.searchParams.set('iss', baseUrl(req));
  if (opaque) url.searchParams.set('state', opaque);
  res.redirect(303, url.toString());
});

oauth.post('/token', express.urlencoded({ extended: false, limit: '20kb' }), (req, res) => {
  const body = req.body ?? {};
  const fail = () => void res.status(400).json({ error: 'invalid_grant' });

  if (body.grant_type === 'authorization_code') {
    const code = codes.get(String(body.code));
    codes.delete(String(body.code)); // single use
    if (!code || code.expires < Date.now() || code.client !== body.client_id ||
        code.redirect !== body.redirect_uri || sha(String(body.code_verifier)) !== code.challenge) return fail();
    return issue(res, code.client);
  }

  if (body.grant_type === 'refresh_token') {
    const hash = sha(String(body.refresh_token));
    const grant = db.grants.find((g) => g.hash === hash && g.type === 'refresh');
    if (!grant || grant.client !== body.client_id || grant.key !== sha(TOKEN) || grant.expires < Date.now()) return fail();
    db.grants = db.grants.filter((g) => g !== grant); // rotate
    return issue(res, grant.client);
  }

  res.status(400).json({ error: 'unsupported_grant_type' });
});
