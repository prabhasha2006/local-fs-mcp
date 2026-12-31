import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import express from 'express';
import { requireAuth } from '../middleware/auth.js';
import { oauth } from '../middleware/oauth.js';
import { registerTools } from './tools.js';

export function createMcpApp() {
  // A fresh server per request
  const handler = toNodeHandler(createMcpHandler(() => {
    const server = new McpServer({ name: 'localpilot', version: '0.1.0' });
    registerTools(server);
    return server;
  }));
  const app = express();
  app.use(oauth);
  app.all(['/mcp', '/mcp/:key'], requireAuth, express.json({ limit: '3mb' }), (req, res) => void handler(req, res, req.body));
  return app;
}
