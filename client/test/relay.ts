// Real server + real relay client: sign-in, approval, MCP calls, relay safety rules.
// Run from client/: npx tsx test/relay.ts
import assert from 'node:assert';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const temp = realpathSync(mkdtempSync(path.join(tmpdir(), 'lp-relay-')));
const base = 'http://127.0.0.1:3998';
process.chdir(temp); // the client keeps its data in ./.data
process.env.PORT = '3998';
process.env.DATA_DIR = path.join(temp, 'server-data');
process.env.RELAY_URL = base;
process.env.PUBLIC_URL = ''; // a server/.env must not change the test

const { server } = await import('../../server/src/index.js');
const relay = await import('../server/core/relay.js');
const { state } = await import('../server/core/store.js');

const shared = path.join(temp, 'shared');
mkdirSync(shared);
state.roots = [{ path: shared, mode: 'propose', read: true, autoAccept: true, commands: true, autoRun: true }];

const until = async <T>(get: () => T): Promise<NonNullable<T>> => {
  for (let i = 0; i < 100; i++) {
    const value = get();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out: ${relay.relayStatus().error}`);
};

relay.setRelay(true);
await until(() => relay.relayStatus().online);
const url = relay.relayStatus().url!;

const redirect = 'http://localhost:9/cb';
const client = await (await fetch(`${base}/register`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: [redirect] }),
})).json() as { client_id: string };
const verifier = randomBytes(32).toString('base64url');
const start = await fetch(`${base}/authorize?${new URLSearchParams({
  client_id: client.client_id, redirect_uri: redirect, response_type: 'code', code_challenge_method: 'S256',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'), resource: url,
})}`, { redirect: 'manual' });
const waitUrl = new URL(start.headers.get('location')!, base);
const approval = await until(() => relay.relayStatus().approvals[0]);
assert.match(await (await fetch(waitUrl)).text(), new RegExp(approval.userCode));
relay.decide(approval.id, true);
await new Promise((r) => setTimeout(r, 300));
const done = await fetch(waitUrl, { redirect: 'manual' });
const tokens = await (await fetch(`${base}/token`, {
  method: 'POST',
  body: new URLSearchParams({
    grant_type: 'authorization_code', client_id: client.client_id, redirect_uri: redirect, code_verifier: verifier,
    code: new URL(done.headers.get('location')!).searchParams.get('code')!,
  }),
})).json() as { access_token: string };

const rpc = async (method: string, params: object) => {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${tokens.access_token}`, 'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const text = await res.text();
  assert.equal(res.status, 200, text);
  return text;
};
const tool = (name: string, args: object) => rpc('tools/call', { name, arguments: args });

assert.match(await rpc('initialize', {
  protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' },
}), /localpilot/);
assert.match(await rpc('tools/list', {}), /create_file/);

const target = path.join(shared, 'a.txt');
assert.match(await tool('create_file', { path: target, content: 'hi' }), /Waiting for review/);
assert.equal(existsSync(target), false);
assert.match(await tool('run_command', { cwd: shared, command: 'echo hi' }), /Commands are off over LocalPilot Server/);
assert.equal(state.commands?.length ?? 0, 0);

await relay.regenerateLink();
assert.notEqual(relay.relayStatus().url, url);
const old = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${tokens.access_token}` } });
assert.equal(old.status, 401);
await until(() => relay.relayStatus().online);

relay.setRelay(false);
console.log('PASS');
server.close();
server.closeAllConnections();
process.exit();
