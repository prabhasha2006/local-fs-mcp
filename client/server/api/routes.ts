import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { regenerateToken, TOKEN } from '../config.js';
import { allowCommand, reviewCommand, stop } from '../core/commands.js';
import { decide, regenerateLink, reconnectRelay, relayStatus, setRelay, setRelayProfile } from '../core/relay.js';
import { redoLastUndone, review, undoLastAccepted } from '../core/staging.js';
import { save, state } from '../core/store.js';

export const api = Router();

api.get('/state', (_req, res) => void res.json(state));

// Panel only: this router is never mounted on the tunneled MCP port.
api.get('/token', (_req, res) => void res.set('Cache-Control', 'no-store').json({ token: TOKEN }));

api.post('/token', (_req, res) => {
  regenerateToken();
  res.json(state);
});

api.get('/relay', (_req, res) => void res.json(relayStatus()));

api.put('/relay', (req, res) => {
  setRelay(z.object({ enabled: z.boolean() }).parse(req.body).enabled);
  res.json(relayStatus());
});

api.post('/relay/reconnect', (_req, res) => {
  reconnectRelay();
  res.json(relayStatus());
});

api.put('/relay/profile', (req, res) => {
  const profile = z.object({
    name: z.string().trim().max(80),
    email: z.string().trim().max(254).refine((value) => !value || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'Enter a valid email address'),
  }).parse(req.body);
  setRelayProfile(profile.name, profile.email);
  res.json(relayStatus());
});

api.post('/relay/link', (_req, res, next) => {
  regenerateLink().then(() => res.json(relayStatus()), next);
});

api.post('/relay/approvals/:id', (req, res) => {
  decide(String(req.params.id), z.object({ allow: z.boolean() }).parse(req.body).allow);
  res.json(relayStatus());
});

api.get('/browse', (req, res) => {
  const requested = String(req.query.dir || '__drives__');
  if (requested === '__drives__') {
    const folders = process.platform === 'win32'
      ? Array.from('CDEFGHIJKLMNOPQRSTUVWXYZ', (letter) => `${letter}:\\`).filter((drive) => {
          try { return existsSync(drive) && statSync(drive).isDirectory(); } catch { return false; }
        })
      : ['/'];
    return void res.json({ dir: 'This PC', parent: null, folders });
  }
  const dir = path.resolve(requested);
  const folders = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name)).sort();
  res.json({ dir, parent: path.parse(dir).root === dir ? '__drives__' : path.dirname(dir), folders });
});

api.put('/roots', (req, res) => {
  const body = z.object({
    path: z.string().min(1), mode: z.enum(['read', 'propose']), autoAccept: z.boolean().optional(),
    commands: z.boolean().optional(), read: z.boolean().optional(), autoRun: z.boolean().optional(),
    onlyAllowed: z.boolean().optional(),
  }).parse(req.body);
  if (!path.isAbsolute(body.path)) throw new Error('Use an absolute path');
  const full = realpathSync(body.path);
  if (!statSync(full).isDirectory()) throw new Error('Not a folder');
  const commands = body.commands ?? state.roots.find((r) => r.path === full)?.commands ?? false;
  const read = body.read ?? state.roots.find((r) => r.path === full)?.read ?? true;
  const autoRun = commands && (body.autoRun ?? state.roots.find((r) => r.path === full)?.autoRun ?? false);
  const existing = state.roots.find((r) => r.path === full);
  const onlyAllowed = body.onlyAllowed ?? existing?.onlyAllowed ?? false;
  const updated = { path: full, mode: body.mode, read, autoRun, onlyAllowed, allowed: existing?.allowed, autoAccept: body.mode === 'propose' && body.autoAccept === true, commands };
  const existingIndex = state.roots.findIndex((r) => r.path === full);
  if (existingIndex === -1) {
    state.roots = [...state.roots, updated];
  } else {
    state.roots = state.roots.map((r, index) => index === existingIndex ? updated : r);
  }
  save();
  res.json(state);
});

api.delete('/roots', (req, res) => {
  state.roots = state.roots.filter((r) => r.path !== req.body.path);
  save();
  res.json(state);
});

api.put('/tunnel', (req, res) => {
  const { url } = z.object({ url: z.string().trim().max(500) }).parse(req.body);
  if (url) {
    const parsed = URL.canParse(url) ? new URL(url) : null;
    if (parsed?.protocol !== 'https:') throw new Error('Paste a full https:// URL');
    state.tunnelUrl = parsed.origin;
  } else {
    delete state.tunnelUrl;
  }
  save();
  res.json(state);
});

api.put('/auth', (req, res) => {
  state.auth = z.object({ mode: z.enum(['bearer', 'url', 'oauth', 'none']) }).parse(req.body).mode;
  save();
  res.json(state);
});

// Only the versions the panel has shown are accepted: `seen` guards against newer edits.
api.post('/accept-all', (req, res) => {
  const { items } = z.object({ items: z.array(z.object({ id: z.string(), seen: z.number() })) }).parse(req.body);
  const failed: string[] = [];
  for (const { id, seen } of items) {
    const name = path.basename(state.changes.find((c) => c.id === id)?.path ?? id);
    try { review(id, true, seen); } catch (e) { failed.push(`${name}: ${(e as Error).message}`); }
  }
  if (failed.length) throw new Error(`Not accepted: ${failed.join('; ')}`);
  res.json(state);
});

/** Undo only the most recently accepted action, with a disk-content safety check. */
api.post('/changes/undo-last', (_req, res) => {
  undoLastAccepted();
  res.json(state);
});

api.post('/changes/redo-last', (_req, res) => {
  redoLastUndone();
  res.json(state);
});

/** Clears history only; pending proposals and files on disk are untouched. */
api.delete('/changes', (_req, res) => {
  state.changes = state.changes.filter((c) => c.status === 'pending');
  state.commands = state.commands?.filter((c) => c.status === 'pending' || c.status === 'running');
  save();
  res.json(state);
});

api.delete('/allowed', (req, res) => {
  const body = z.object({ root: z.string(), cwd: z.string(), command: z.string() }).parse(req.body);
  const root = state.roots.find((r) => r.path === body.root);
  if (root) root.allowed = root.allowed?.filter((a) => a.cwd !== body.cwd || a.command !== body.command);
  save();
  res.json(state);
});

api.post('/commands/:id', (req, res) => {
  const { accept, remember } = z.object({ accept: z.boolean(), remember: z.boolean().optional() }).parse(req.body);
  if (accept && remember) allowCommand(String(req.params.id));
  else reviewCommand(String(req.params.id), accept);
  res.json(state);
});

api.post('/commands/:id/stop', (req, res) => {
  stop(String(req.params.id));
  res.json(state);
});

/** Clears finished commands only. */
api.delete('/commands', (_req, res) => {
  state.commands = state.commands?.filter((c) => c.status === 'pending' || c.status === 'running');
  save();
  res.json(state);
});

api.post('/changes/:id', (req, res) => {
  const body = z.object({ accept: z.boolean(), seen: z.number(), reason: z.string().optional() }).parse(req.body);
  review(String(req.params.id), body.accept, body.seen, body.reason);
  res.json(state);
});
