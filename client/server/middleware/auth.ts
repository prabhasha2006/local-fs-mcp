import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { TOKEN } from '../config.js';
import { state } from '../core/store.js';
import { baseUrl, validAccess } from './oauth.js';

const hash = (s: string) => createHash('sha256').update(s).digest();
const same = (a: string, b: string) => timingSafeEqual(hash(a), hash(b));

/** Checked on every request, so switching modes in the panel applies immediately. */
export const requireAuth: RequestHandler = (req, res, next) => {
  const mode = state.auth ?? 'bearer';
  // With no secret, at least refuse browser pages (DNS rebinding).
  if (mode === 'none' && !req.headers.origin) return next();
  if (mode === 'url' && same(String(req.params.key ?? ''), TOKEN)) return next();
  if (mode === 'bearer' && same(req.headers.authorization ?? '', `Bearer ${TOKEN}`)) return next();
  if (mode === 'oauth') {
    if (validAccess(req.headers.authorization ?? '')) return next();
    // Tells the client where to start the OAuth flow.
    res.set('WWW-Authenticate', `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource"`);
  }
  res.status(401).json({ error: 'Unauthorized' });
};
