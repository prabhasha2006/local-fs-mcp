import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { TOKEN } from '../config.js';

const hash = (s: string) => createHash('sha256').update(s).digest();

export const requireToken: RequestHandler = (req, res, next) => {
  if (timingSafeEqual(hash(req.headers.authorization ?? ''), hash(`Bearer ${TOKEN}`))) return next();
  res.status(401).json({ error: 'Unauthorized' });
};
