// End-to-end check: register, log in, sign in with approval on the PC, relay, revoke.
import assert from 'node:assert';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'lp-'));
process.env.PORT = '3999';
process.env.PUBLIC_URL = ''; // a server/.env must not change the test
process.env.ADMIN_PASSKEY = 'smoke-test-passkey';
process.env.RATE_IGNORE = 'read';
const { server } = await import('../src/index.js');
const base = 'http://127.0.0.1:3999';
const json = { 'content-type': 'application/json' };

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const register = async (deviceHash: string) => {
  const res = await fetch(`${base}/api/device`, {
    method: 'POST', headers: json,
    body: JSON.stringify({ publicKey: publicKey.export({ type: 'spki', format: 'pem' }), deviceHash }),
  });
  return (await res.json() as { code: string }).code;
};
const device = randomBytes(32).toString('hex');
const code = await register(device);
assert.match(code, /^[A-Z0-9]{12}$/);

let allow = true;
const pc = new WebSocket('ws://127.0.0.1:3999/device');
await new Promise<void>((ready, fail) => {
  pc.on('error', fail);
  pc.on('close', (status) => fail(new Error(`closed ${status}`)));
  pc.on('message', (data) => {
    const m = JSON.parse(data.toString());
    if (m.type === 'challenge') {
      const signature = sign(null, Buffer.from(m.nonce), privateKey).toString('base64');
      pc.send(JSON.stringify({ type: 'auth', version: 1, code, signature }));
    } else if (m.type === 'ready') ready();
    else if (m.type === 'approve') pc.send(JSON.stringify({ type: 'approval', id: m.id, allow }));
    else pc.send(JSON.stringify({
      type: 'response', id: m.id, status: 200,
      headers: { 'content-type': 'text/plain', 'set-cookie': 'a=b' }, body: `echo:${m.body}`,
    }));
  });
});

const call = (link: string, token = '', body = 'hello') => fetch(`${base}/u/${link}/mcp`, {
  method: 'POST', body, headers: token ? { authorization: `Bearer ${token}` } : {},
});
const denied = await call(code);
assert.equal(denied.status, 401);
assert.match(denied.headers.get('www-authenticate')!, /resource_metadata=/);

const redirect = 'http://localhost:9/cb';
const client = await (await fetch(`${base}/register`, {
  method: 'POST', headers: json, body: JSON.stringify({ redirect_uris: [redirect], client_name: 'Test' }),
})).json() as { client_id: string };

const verifier = randomBytes(32).toString('base64url');
const signIn = async () => {
  const query = new URLSearchParams({
    client_id: client.client_id, redirect_uri: redirect, response_type: 'code', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), resource: `${base}/u/${code}/mcp`,
  });
  const start = await fetch(`${base}/authorize?${query}`, { redirect: 'manual' });
  assert.equal(start.status, 303);
  await new Promise((r) => setTimeout(r, 200));
  const done = await fetch(new URL(start.headers.get('location')!, base), { redirect: 'manual' });
  return new URL(done.headers.get('location')!).searchParams;
};
const token = (body: Record<string, string>) => fetch(`${base}/token`, {
  method: 'POST', body: new URLSearchParams({ client_id: client.client_id, ...body }),
});

allow = false;
assert.equal((await signIn()).get('error'), 'access_denied');
allow = true;
const grant = {
  grant_type: 'authorization_code', code: (await signIn()).get('code')!, redirect_uri: redirect, code_verifier: verifier,
};
const tokens = await (await token(grant)).json() as { access_token: string; refresh_token: string };
assert.equal((await token(grant)).status, 400); // single use

const reply = await call(code, tokens.access_token);
assert.equal(await reply.text(), 'echo:hello');
assert.equal(reply.headers.get('set-cookie'), null);

const other = await register(randomBytes(32).toString('hex'));
assert.equal((await call(other, tokens.access_token)).status, 401);

const renew = { grant_type: 'refresh_token', refresh_token: tokens.refresh_token };
const renewed = await (await token(renew)).json() as { access_token: string; refresh_token: string };
assert.equal((await token(renew)).status, 400); // rotated
assert.equal((await call(code, renewed.access_token)).status, 200);
for (const name of ['patch_file', 'run_powershell', 'read_file', 'command_status']) {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: {} } });
  assert.equal((await call(code, renewed.access_token, body)).status, 200);
}

const replaced = await register(device);
assert.equal((await call(replaced, renewed.access_token)).status, 401);
assert.equal((await token({ grant_type: 'refresh_token', refresh_token: renewed.refresh_token })).status, 400);

// Admin panel: passkey login, then the first live snapshot.
assert.equal((await fetch(`${base}/api/admin/events`)).status, 401);
const login = (passkey: string) => fetch(`${base}/api/admin/login`, {
  method: 'POST', headers: json, body: JSON.stringify({ passkey }),
});
assert.equal((await login('wrong')).status, 401);
const session = (await login(process.env.ADMIN_PASSKEY!)).headers.get('set-cookie')!.split(';')[0];
const events = (await fetch(`${base}/api/admin/events`, { headers: { cookie: session } })).body!.getReader();
const first = new TextDecoder().decode((await events.read()).value);
const { accounts, ignored } = JSON.parse(first.slice('data: '.length)) as {
  ignored: string[];
  accounts: { active: number; counts: Record<string, number>; rpm: number; rph: number; rpd: number }[];
};
assert.equal(accounts.length, 2);
assert.deepEqual(accounts.map((a) => a.counts).filter((c) => Object.keys(c).length), [{ edit: 1, ps: 1, read: 1 }]);
assert.deepEqual(ignored, ['read']);
assert.equal(Math.max(...accounts.map((a) => a.rph)), 2); // edit and ps; read is ignored

// Sliding window: 15 s into a minute, three quarters of the previous minute still counts.
const { createRates } = await import('../src/rates.js');
const rates = createRates('read', ['read', 'edit']);
for (let i = 0; i < 40; i++) rates.add('a', 'edit', 30_000);
for (let i = 0; i < 10; i++) rates.add('a', 'edit', 70_000);
rates.add('a', 'read', 70_000);
assert.equal(rates.get('a', 75_000).rpm, 40);
assert.equal(rates.get('a', 75_000).rph, 50);
assert.equal(rates.get('a', 200_000).rpm, 0);
assert.equal(accounts.reduce((n, a) => n + a.active, 0), 0);
assert.ok(!first.includes(replaced));
await events.cancel();

console.log('PASS');
pc.removeAllListeners('close');
pc.close();
server.close();
server.closeAllConnections();
