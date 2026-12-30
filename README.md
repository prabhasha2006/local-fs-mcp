# local-fs-mcp

Share chosen folders with Claude over MCP. Edits are proposals until you accept them.

## Run (Node 22+)

    npm install
    npm run build
    npm start

Open http://localhost:8788, share a folder, then tunnel the MCP port only:

    cloudflared tunnel --url http://localhost:8787

In Claude, add a custom connector:

- URL: `https://<tunnel-host>/mcp`
- Authentication: no sign in
- Request header: `Authorization` = `Bearer <token printed at start>`

If your account has no request headers field, this version cannot connect from Claude web (OAuth is not included).

## Develop

    npm run dev         # backend
    npm run dev:panel   # panel on http://localhost:5173
    npm run typecheck

## Limits

UTF-8 text files up to 1 MB. No shell tool, move tool, undo or per-hunk accept yet.
The token is stored in `.data/token`. Delete it and restart to rotate.
Don't share this project's own folder as "read and propose": Claude could propose changes to the server itself.
