import type { RequestHandler } from 'express';
import { PANEL_PORT } from '../config.js';

const hosts = [`localhost:${PANEL_PORT}`, `127.0.0.1:${PANEL_PORT}`, 'localhost:5173'];

/** Blocks DNS rebinding and cross-site requests against the panel. */
export const localOnly: RequestHandler = (req, res, next) => {
  const { host = '', origin } = req.headers;
  const badOrigin = origin !== undefined && !hosts.some((h) => origin === `http://${h}`);
  const missingHeader = req.method !== 'GET' && req.headers['x-panel'] !== '1';
  if (!hosts.includes(host) || badOrigin || missingHeader) return void res.status(403).send('Forbidden');
  next();
};
