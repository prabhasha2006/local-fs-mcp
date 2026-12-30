import { readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { TOKEN } from '../config.js';
import { review } from '../core/staging.js';
import { save, state } from '../core/store.js';

export const api = Router();

api.get('/state', (_req, res) => void res.json(state));

// Panel only: this router is never mounted on the tunneled MCP port.
api.get('/token', (_req, res) => void res.set('Cache-Control', 'no-store').json({ token: TOKEN }));

api.get('/browse', (req, res) => {
  const dir = path.resolve(String(req.query.dir || homedir()));
  const folders = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory()).map((e) => path.join(dir, e.name)).sort();
  res.json({ dir, parent: path.dirname(dir), folders });
});

api.put('/roots', (req, res) => {
  const body = z.object({
    path: z.string().min(1), mode: z.enum(['read', 'propose']), autoAccept: z.boolean().optional(),
  }).parse(req.body);
  if (!path.isAbsolute(body.path)) throw new Error('Use an absolute path');
  const full = realpathSync(body.path);
  if (!statSync(full).isDirectory()) throw new Error('Not a folder');
  state.roots = [...state.roots.filter((r) => r.path !== full), { path: full, mode: body.mode, autoAccept: body.mode === 'propose' && body.autoAccept === true }];
  save();
  res.json(state);
});

api.delete('/roots', (req, res) => {
  state.roots = state.roots.filter((r) => r.path !== req.body.path);
  save();
  res.json(state);
});

api.post('/changes/:id', (req, res) => {
  const body = z.object({ accept: z.boolean(), seen: z.number(), reason: z.string().optional() }).parse(req.body);
  review(String(req.params.id), body.accept, body.seen, body.reason);
  res.json(state);
});
