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

/** Inline icon: avoids loading a localhost resource from the consent page. */
const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="48" height="48">
  <path d="M 192 390 L 226 390 L 226 472 C 226 490 212 504 194 504 L 170 504 C 150 504 136 490 136 472 C 136 454 150 440 170 440 L 192 440 Z" fill="#FF5CD6" stroke="#E600A9" stroke-width="16" stroke-linejoin="round" stroke-linecap="round" />
  <path d="M 304 390 L 338 390 L 338 472 C 338 490 324 504 306 504 L 282 504 C 262 504 248 490 248 472 C 248 454 262 440 282 440 L 304 440 Z" fill="#FF5CD6" stroke="#E600A9" stroke-width="16" stroke-linejoin="round" stroke-linecap="round" />
  <rect x="16" y="48" width="442" height="300" rx="40" ry="40" fill="#5D68FF" stroke="#4C2EFF" stroke-width="16" stroke-linejoin="round" />
  <rect x="136" y="8" width="264" height="240" rx="38" ry="38" fill="#88FFD1" stroke="#00769E" stroke-width="16" stroke-linejoin="round" />
  <path d="M 16 192 C 16 170 34 152 56 152 L 264 152 C 288 152 300 142 314 130 C 326 120 336 114 358 114 L 456 114 C 478 114 496 132 496 154 L 496 364 C 496 386 478 404 456 404 L 56 404 C 34 404 16 386 16 364 Z" fill="#8096FF" stroke="#4C2EFF" stroke-width="16" stroke-linejoin="round" />
  <circle cx="192" cy="272" r="13" fill="#4C2EFF" />
  <circle cx="320" cy="272" r="13" fill="#4C2EFF" />
  <line x1="226" y1="306" x2="286" y2="306" stroke="#4C2EFF" stroke-width="15" stroke-linecap="round" />
</svg>`;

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
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'`,
  }).type('html').send(`<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Connect to Local files MCP</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px;
    background: #0b0b0b; color: #f5f5f5; font: 14px/1.5 Inter, system-ui, "Segoe UI", sans-serif; }
  main { width: 100%; max-width: 400px; padding: 28px; background: #111; border: 1px solid #ffffff14; border-radius: 20px; }
  img { display: block; object-fit: contain; margin-bottom: 16px; }
  h1 { margin: 0 0 8px; font-size: 19px; letter-spacing: -0.02em; overflow-wrap: anywhere; }
  p { margin: 0; color: #999; }
  dl { margin: 20px 0; padding: 12px 14px; background: #ffffff0d; border-radius: 12px; }
  dt { color: #858585; font-size: 12px; }
  dd { margin: 2px 0 0; overflow-wrap: anywhere; }
  label { display: block; margin-bottom: 6px; }
  input, button { width: 100%; min-height: 42px; border-radius: 999px; font: inherit; }
  input { padding: 8px 14px; background: #151515; color: #ededed; border: 1px solid #ffffff59; }
  button { margin-top: 14px; border: 0; background: #fff; color: #111; font-weight: 600; cursor: pointer; }
  button:hover { background: #ddd; }
  input:focus-visible, button:focus-visible { outline: 2px solid #ffffffb3; outline-offset: 2px; }
  .error { margin-top: 8px; color: #fca5a5; }
  .note { margin-top: 14px; font-size: 12px; text-align: center; }
</style>
<main>
  ${icon}
  <h1>Allow ${escape(request.client.name)} to use your files?</h1>
  <p>It gets the access you set for each shared folder in the local panel.</p>
  <dl><dt>After you allow, you return to</dt><dd>${escape(target.host || target.protocol)}</dd></dl>
  <form method="post" action="/authorize">${hidden}
    <label for="key">API key</label>
    <input id="key" type="password" name="key" required autofocus autocomplete="off" placeholder="Paste from the local panel">
    ${error ? `<p class="error" role="alert">${escape(error)}</p>` : ''}
    <button>Allow access</button>
  </form>
  <p class="note">Close this tab if you didn’t start this connection.</p>
</main>
</html>`);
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
