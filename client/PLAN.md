# LocalPilot plan

Let AI clients reach files on a user's PC through any tunnel, or through the LocalPilot Server.

## Layout

```
localpilot/
  client/        app on the user's PC (local MCP server and panel)
  server/        website and relay on the VPS
    web/         Vite + React + TypeScript landing page
    src/         relay, OAuth, db.ts (EveloDB)
    data/        database files (never committed or served)
  protocol/      message types and protocol version
```

## Connection options (panel header button, popup)

| Option | How | URL |
|---|---|---|
| Dev tunnels | Desktop app: forward port 8797; `npm start`: forward port 8790 | Stable if the tunnel is reused |
| ngrok | Run it, paste the URL | Stable with the free dev domain |
| Cloudflare | cloudflared, paste the URL | Quick Tunnel is temporary, testing only |
| LocalPilot Server (limited) | Select it, connects automatically | localpilot.evelocore.com/u/CODE/mcp |

The desktop app uses panel port 8789 and MCP port 8797. The panel port is fixed and is never exposed through a tunnel. When running `npm start`, the defaults remain panel port 8788 and MCP port 8790. Forward only the MCP port.

## LocalPilot Server

### Identity (no sign-up)
- First run: create a key pair. The private key stays on the PC. The server keeps the public key.
- `accountId`: permanent, used only by the server.
- `code`: 12 capital letters and numbers, shown in the link, can be regenerated.
- One account per device, checked with a hashed device ID. It can be faked, so it never proves identity.
- App reinstall: same account, new key, AI connections revoked.
- Daily cap on new accounts per IP.

### Connecting an AI client
1. User copies the link from the panel into the AI client.
2. The sign-in page shows a short code.
3. The panel asks "Allow this client?" with the same code.
4. The client gets a token that works only for that account.

Regenerating the code kills the old link and signs out all clients.

### Routes
| Path | Purpose |
|---|---|
| `/` | Landing page |
| `/.well-known/*`, `/register`, `/authorize`, `/token` | OAuth |
| `/u/:code/mcp` | MCP requests, token required |
| `/api/device` | Create account, get login challenge |
| `/device` | WebSocket from the PC |

Relay and OAuth routes come before the React catch-all.

### Starting limits
60 requests a minute, 2 MB per message, 1 GB a month, one connected PC per account.

### Safety
- Never log file contents.
- Command running and auto-accept are off in relay mode.
- Folder permissions are enforced on the PC.
- The token's account must match the code in the URL.
- A PC can only answer its own requests.
- Admin can block an account or stop the relay.
- Landing page states what passes through the server, what is stored and for how long.

### Stack
Node.js, TypeScript, WebSockets, EveloDB (pinned version), Caddy, one Node process.

## Stages
- [x] 1. Tunnel popup: header button, options, paste URL, Copy URL
- [x] 2. Server setup: `server/web`, Node server, `protocol/`
- [x] 3. Relay: accounts, device login, WebSocket, OAuth, approval
- [x] 4. Client integration: LocalPilot option, auto-reconnect, regenerate code
- [ ] 5. Limits and admin
- [ ] 6. Landing page, privacy policy, terms

## Open questions
- VPS size and expected number of users?
- How long to keep IP addresses and device hashes?
- What happens after a Windows reinstall (new device ID)?
