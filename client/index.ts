import path from 'node:path';
import express, { type ErrorRequestHandler } from 'express';
import { api } from './server/api/routes.js';
import { MCP_PORT, PANEL_PORT } from './server/config.js';
import { startRelay } from './server/core/relay.js';
import { createMcpApp } from './server/mcp/server.js';
import { localOnly } from './server/middleware/localOnly.js';

const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  res.status(400).json({ error: err instanceof Error ? err.message : 'Request failed' });
};

const panel = express();
panel.use(localOnly);
panel.use('/api', express.json(), api);
panel.use(express.static(path.resolve(process.cwd(), 'panel/dist')));
panel.use(onError);

panel.listen(PANEL_PORT, '127.0.0.1', () => console.log(`Panel: http://localhost:${PANEL_PORT}`));
createMcpApp().listen(MCP_PORT, '127.0.0.1', () => {
  console.log(`MCP:   http://localhost:${MCP_PORT}/mcp (tunnel only this port)`);
  console.log('Auth mode and API key: see the panel.');
});
startRelay(); // does nothing until LocalPilot Server is turned on in the panel
