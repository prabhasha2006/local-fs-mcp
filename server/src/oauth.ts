/**
 * OAuth 2.1 for the relay: dynamic client registration, authorization code + PKCE, refresh tokens.
 * There is no sign-up. The owner proves who they are by allowing the request on their PC.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import express, { type Request, type Response, type Router } from 'express';
import type { ServerMessage } from '../../protocol/messages.js';
import {
  addClient, addGrant, findByCode, findClient, findGrant, removeGrant, type Account, type Client,
} from './db.js';

type Pending = {
  accountId: string; code: string; clientId: string; redirect: string; challenge: string; state: string;
  userCode: string; expires: number; allowed?: boolean;
};
type AuthCode = Pick<Pending, 'accountId' | 'code' | 'clientId' | 'redirect' | 'challenge' | 'expires'>;

const pending = new Map<string, Pending>();
const codes = new Map<string, AuthCode>();
const registered = new Map<string, number>(); // ip+day -> clients

const sha = (s: string) => createHash('sha256').update(s).digest('base64url');
const random = () => randomBytes(32).toString('base64url');
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const USER_CHARS = 'BCDFGHJKLMNPQRSTVWXZ23456789';
const newUserCode = () => {
  const s = Array.from({ length: 8 }, () => USER_CHARS[randomInt(USER_CHARS.length)]).join('');
  return `${s.slice(0, 4)}-${s.slice(4)}`;
};

/** Set PUBLIC_URL on the VPS so links never depend on the Host header. */
export const baseUrl = (req: Request) =>
  process.env.PUBLIC_URL?.replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;

export function validAccess(header: string, account: Account) {
  if (!header.startsWith('Bearer ')) return false;
  const grant = findGrant(sha(header.slice(7)));
  return !!grant && grant.type === 'access' && grant.accountId === account.accountId &&
    grant.code === account.code && grant.expires > Date.now();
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

function page(res: Response, status: number, title: string, body: string, refresh = '') {
  res.status(status).set({
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'`,
  }).type('html').send(`<!doctype html>
<html lang="en">
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${refresh ? `<meta http-equiv="refresh" content="2;url=${escape(refresh)}">` : ''}
<title>LocalPilot</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 16px;
    background: #0b0b0b; color: #f5f5f5; font: 14px/1.5 system-ui, sans-serif; text-align: center; }
  main { max-width: 400px; overflow-wrap: anywhere; }
  p { color: #999; }
  strong { display: block; font-size: 28px; letter-spacing: 0.1em; color: #fff; }
</style>
<main><h1>${escape(title)}</h1>${body}</main>
</html>`);
}

function redirectBack(res: Response, req: Request, p: Pending, params: Record<string, string>) {
  const url = new URL(p.redirect);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set('iss', baseUrl(req));
  if (p.state) url.searchParams.set('state', p.state);
  res.redirect(303, url.toString());
}

function issue(res: Response, clientId: string, accountId: string, code: string) {
  const access = random();
  const refresh = random();
  const grant = { clientId, accountId, code };
  addGrant({ ...grant, hash: sha(access), type: 'access', expires: Date.now() + 3_600_000 });
  addGrant({ ...grant, hash: sha(refresh), type: 'refresh', expires: Date.now() + 30 * 86_400_000 });
  res.set('Cache-Control', 'no-store').json({
    access_token: access, token_type: 'Bearer', expires_in: 3600, refresh_token: refresh,
  });
}

/** `askPc` returns false when the account's PC is offline. */
export function createOauth(askPc: (accountId: string, message: ServerMessage) => boolean) {
  const router: Router = express.Router();

  const answer = (accountId: string, id: string, allow: boolean) => {
    const p = pending.get(id);
    if (p?.accountId === accountId && p.allowed === undefined) p.allowed = allow;
  };

  router.get('/.well-known/oauth-protected-resource/u/:code/mcp', (req, res) => {
    res.json({
      resource: `${baseUrl(req)}/u/${encodeURIComponent(req.params.code)}/mcp`,
      authorization_servers: [baseUrl(req)],
    });
  });

  router.get('/.well-known/oauth-authorization-server', (req, res) => {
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

  router.post('/register', express.json({ limit: '20kb' }), (req, res) => {
    const key = `${req.ip} ${new Date().toISOString().slice(0, 10)}`;
    const count = registered.get(key) ?? 0;
    if (count >= 30) return void res.status(429).json({ error: 'too_many_requests' });
    const { redirect_uris: redirects, client_name: name } = req.body ?? {};
    if (!Array.isArray(redirects) || !redirects.length || redirects.length > 10 ||
        !redirects.every((r) => typeof r === 'string' && r.length <= 500 && safeRedirect(r))) {
      return void res.status(400).json({ error: 'invalid_redirect_uri' });
    }
    const client: Client = {
      clientId: random(), name: String(name || 'An app').slice(0, 80), redirects: JSON.stringify(redirects),
    };
    addClient(client);
    registered.set(key, count + 1);
    res.status(201).json({
      client_id: client.clientId, client_name: client.name, redirect_uris: redirects,
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
  });

  router.get('/authorize', (req, res) => {
    const get = (k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : '');
    const invalid = () => page(res, 400, 'Invalid request', '<p>Start the connection again from your AI client.</p>');
    const client = findClient(get('client_id'));
    const redirect = get('redirect_uri');
    if (!client || !(JSON.parse(client.redirects) as string[]).includes(redirect)) return invalid();
    if (get('response_type') !== 'code' || get('code_challenge_method') !== 'S256' || !get('code_challenge')) {
      return invalid();
    }
    const resource = get('resource');
    const path = URL.canParse(resource) ? new URL(resource).pathname : '';
    const link = /^\/u\/([A-Z0-9]{12})\/mcp$/.exec(path)?.[1];
    const account = link ? findByCode(link) : null;
    if (!account) return invalid();

    for (const [id, p] of pending) if (p.expires < Date.now()) pending.delete(id);
    if ([...pending.values()].filter((p) => p.accountId === account.accountId).length >= 3) {
      return page(res, 429, 'Too many requests', '<p>Wait two minutes, then try again.</p>');
    }
    const id = random();
    const userCode = newUserCode();
    const sent = askPc(account.accountId, {
      type: 'approve', id, client: client.name, returnTo: new URL(redirect).host || new URL(redirect).protocol, userCode,
    });
    if (!sent) return page(res, 503, 'Your PC is offline', '<p>Start LocalPilot, then try again.</p>');
    pending.set(id, {
      accountId: account.accountId, code: account.code, clientId: client.clientId, redirect,
      challenge: get('code_challenge'), state: get('state'), userCode, expires: Date.now() + 120_000,
    });
    res.redirect(303, `/authorize/wait?id=${id}`);
  });

  router.get('/authorize/wait', (req, res) => {
    const id = String(req.query.id);
    const p = pending.get(id);
    if (!p || p.expires < Date.now()) {
      return page(res, 400, 'Request expired', '<p>Start the connection again from your AI client.</p>');
    }
    if (p.allowed === undefined) {
      return page(res, 200, 'Allow this on your PC',
        `<p>Check that LocalPilot shows the same code, then choose Allow.</p><strong>${p.userCode}</strong>`,
        `/authorize/wait?id=${id}`);
    }
    pending.delete(id);
    if (!p.allowed) return redirectBack(res, req, p, { error: 'access_denied' });
    const code = random();
    const { accountId, code: link, clientId, redirect, challenge } = p;
    codes.set(code, { accountId, code: link, clientId, redirect, challenge, expires: Date.now() + 60_000 });
    redirectBack(res, req, p, { code });
  });

  router.post('/token', express.urlencoded({ extended: false, limit: '20kb' }), (req, res) => {
    const body = req.body ?? {};
    const fail = () => void res.status(400).json({ error: 'invalid_grant' });

    if (body.grant_type === 'authorization_code') {
      const c = codes.get(String(body.code));
      codes.delete(String(body.code)); // single use
      if (!c || c.expires < Date.now() || c.clientId !== body.client_id || c.redirect !== body.redirect_uri ||
          sha(String(body.code_verifier)) !== c.challenge || findByCode(c.code)?.accountId !== c.accountId) {
        return fail();
      }
      return issue(res, c.clientId, c.accountId, c.code);
    }

    if (body.grant_type === 'refresh_token') {
      const grant = findGrant(sha(String(body.refresh_token)));
      if (!grant || grant.type !== 'refresh' || grant.clientId !== body.client_id || grant.expires < Date.now() ||
          findByCode(grant.code)?.accountId !== grant.accountId) return fail();
      removeGrant(grant.hash); // rotate
      return issue(res, grant.clientId, grant.accountId, grant.code);
    }

    res.status(400).json({ error: 'unsupported_grant_type' });
  });

  return { router, answer };
}
