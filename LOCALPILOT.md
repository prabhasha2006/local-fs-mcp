# LocalPilot — Project Guide

## Purpose

LocalPilot lets AI clients work with files and run commands on a user's own computer through an MCP server. A local web panel controls shared folders, permissions, proposed file changes, command approvals and remote connections.

The repository has three main parts:

- `client/`: application running on the user's PC; hosts the local MCP endpoint and control panel.
- `server/`: hosted LocalPilot Server; provides the optional relay, device/OAuth services and public website.
- `protocol/`: shared, versioned messages between the PC client and hosted server.

AI agents should read this file before working on the project. Source code is authoritative if this guide becomes outdated.

## Repository structure

```
localpilot/
  LOCALPILOT.md
  client/
    index.ts
    server/
      api/             Local panel HTTP API
      core/            Folder access, staged changes, commands, state and relay
      mcp/             MCP server and tool registrations
      middleware/      Authentication and local-only protection
      config.ts        Ports, token and local data directory
    panel/
      src/             React control panel
      public/audio/    Notification sound files
    shared/            Types shared within the client
    scripts/
    PLAN.md             Earlier design/implementation plan
  protocol/
    messages.ts         Versioned relay protocol
  server/
    src/                Hosted relay, OAuth, database and environment
    web/                Public website
    data/               Private runtime database data
```

## Local client

### Startup and ports

Entry point: `client/index.ts`.

The client starts:
- Panel: `127.0.0.1:8788` by default.
- MCP: `127.0.0.1:8790` by default.
- Optional connection to LocalPilot Server relay.

Environment variables can override `MCP_PORT`, `PANEL_PORT`, `MCP_TOKEN`, `RELAY_URL` and `LOCALPILOT_DATA_DIR`. The private runtime directory is `.data/` under the client working directory for a normal launch. When `LOCALPILOT_DESKTOP=1`, it defaults to `%LOCALAPPDATA%/LocalPilot/data` on Windows (or the equivalent `LOCALAPPDATA`-based path). `LOCALPILOT_DATA_DIR` overrides either default. Never commit or expose runtime contents.

**Expose only the MCP port (8790) through a tunnel. Never expose the panel port (8788).** The panel is protected by local-only middleware.

### MCP server and tools

Files: `client/server/mcp/server.ts`, `client/server/mcp/tools.ts`.

The MCP server identifies itself as `localpilot` and registers tools to:
- List shared roots and directory contents.
- Read files and search exact text.
- Propose file creation, patching, deletion and rename.
- Save supported attachments into shared folders.
- Request shell or PowerShell commands.
- Check command status and stop running commands.
- List change history and discard pending proposals.

The MCP endpoint uses authentication middleware. Direct tunnel requests and relayed requests use the same MCP tools and local permission checks.

### Folder permissions and path safety

Each shared root has settings for:
- Read permission.
- Write mode: `read` or `propose`.
- Auto Accept for proposed file operations.
- Commands permission.
- Auto Run for commands.
- Only Allowed Commands, which limits automatic execution to remembered exact command entries.

Paths must be absolute and inside a shared root. The path resolver follows real paths to prevent symlink escapes. Sensitive locations and private key/certificate files are blocked.

The runtime `.data/ignore.json` defines ignored names/patterns. Its initial entries are `node_modules` and `.env*`. An ignored directory can appear in a listing, but its contents cannot be read or changed. Do not weaken these checks to work around a denied operation.

### Staged file changes

Implementation: `client/server/core/staging.ts`.

File operations are staged as proposals when review is required. A change stores the original content (`base`), proposed content (`proposed`), path, status and review metadata. The panel lets the user accept or reject changes. Auto Accept may apply proposals immediately when enabled for that root.

Important:
- A pending proposal is not a disk change.
- Reads may show the proposed version while it is pending.
- Only an explicit applied/accepted result confirms that disk content changed.
- Undo/redo use disk-content safety checks.

### Command execution

Implementation: `client/server/core/commands.ts`.

Commands require the root's Commands permission and are disabled when authentication mode is `none`. Requests are recorded and normally wait for panel approval.

Auto Run is a separate hard gate:
- Auto Run off: command remains pending for review.
- Auto Run on + Only Allowed Commands off: command can run automatically.
- Auto Run on + Only Allowed Commands on: only an exact remembered entry can run automatically; other commands remain pending.

Remembered entries match folder, command, shell and relevant npm script text. If an npm script changes, it must be approved again. PowerShell requests use PowerShell; ordinary command requests use the default command shell. Output is bounded and running child processes can be stopped. After restart, commands that were running are marked stopped.

Do not infer that a command was auto-run merely because its final status is `done`; it may have been manually approved.

### State and history

Implementation: `client/server/core/store.ts`.

Runtime files in private `.data/`:
- `state.json`: shared roots and general settings.
- `history.json`: file changes and command records.
- `commands.json`: remembered allowed-command entries by root.
- Other files hold the MCP token, relay identity and staged upload data.

Current source limits:
- 250 file change records.
- 50 completed command records.
- 5,000,000 combined history characters, based on change content and command output.

Oldest finished records are pruned first. Pending file changes and pending/running commands are preserved, as is the latest accepted file change. Clearing history does not undo or delete files on disk and preserves pending work.

## Local control panel

The React panel is in `client/panel/`. `App.tsx` loads state from the local API and refreshes periodically. It provides shared-folder settings, file/command review and history, authentication settings, tunnel and relay controls, authorization approval, and notification sound controls.

The local panel API is in `client/server/api/routes.ts`. It is mounted only on the panel server, not the tunneled MCP port.

Files under `client/panel/public/` are served from the web root. For example, `public/audio/auth.mp3` is addressed in browser code as `/audio/auth.mp3`.

## Connection options

### Direct tunnel

A tunnel exposes the local MCP port to an AI client using an HTTPS URL. The panel stores the tunnel origin. Expose only port 8790, never port 8788.

Supported local authentication modes are `bearer`, `url`, `oauth` and `none`. Use authentication for remote access. Command execution is blocked when auth mode is `none`.

### LocalPilot Server relay

The optional hosted relay avoids directly tunnelling the PC's MCP port.

Important files:
- `client/server/core/relay.ts`: device registration, key-based authentication, WebSocket connection, reconnect logic and approval handling.
- `client/server/core/context.ts`: marks requests handled through the relay.
- `client/server/api/routes.ts`: panel endpoints for relay enable/disable, link regeneration and client approval.
- `protocol/messages.ts`: versioned messages exchanged between PC and hosted service.

The PC creates an Ed25519 key pair. The private key stays in the client's private data directory; the public key is registered with the hosted service. The service assigns a link code. The PC authenticates its WebSocket connection by signing a server challenge.

When an AI client signs in:
1. The hosted service sends an approval request to the connected PC.
2. The local panel displays the client and a short user code.
3. The user compares it with the code on the sign-in page.
4. The user allows or denies the request.
5. If allowed, the OAuth flow can issue a token for that account/link.

Regenerating the link invalidates the old link and signs out connected AI clients. Relay requests still execute locally through the same MCP tools and local permission checks. Never assume the hosted server is a substitute for local authorization.

#### Device identity and account-link recovery

- The PC stores its Ed25519 private key and assigned link code in the private runtime file `relay.json`. The private key must remain on that PC and must not be copied into logs, source control or support messages.
- Normal device registration is idempotent: when the server recognizes the device hash and the same public key, it returns the existing link code instead of rotating it.
- A matching machine/device hash is not enough to replace a signing key. If the server has a device record but the client has lost or replaced its private key, registration fails rather than silently taking over the existing account. Restore the original LocalPilot data (including `relay.json`) to recover that identity.
- A new link is a separate, explicit operation. It rotates only the account link code; it does not create a second account. The old link and grants associated with it become invalid.
- For the Windows desktop app (`LOCALPILOT_DESKTOP=1`), runtime data defaults to `%LOCALAPPDATA%\\LocalPilot\\data`. On first desktop launch, if that location has no `relay.json` and the legacy working-directory `.data/relay.json` exists, the client copies it to the desktop data directory. This preserves the existing signing identity when migrating from a browser-launched client. Do not delete either data directory until the app has successfully reconnected.

#### Relay controls in the panel

- **Reconnect** calls the local `POST /relay/reconnect` endpoint. It restarts the cloud WebSocket connection while keeping the current account and link code. The button shows a spinner and “Reconnecting…” while the request is in progress, is disabled during that request, and reports an error if the request fails.
- **New Link** calls `POST /relay/link`. It first asks for confirmation because the old link stops working and AI clients signed in through it are signed out. While the request is in progress, the button shows a spinner and “Creating…”, is disabled, and reports an error if link creation fails.
- These actions are separate: reconnect does not rotate the link; New Link does.

The current protocol is version 1 with a 2 MB message limit. The client defaults to `https://localpilot.evelocore.com` unless `RELAY_URL` is set.

## Hosted server

The `server/` directory is deployed separately:
- `server/src/index.ts`: service entry point.
- `server/src/oauth.ts`: OAuth endpoints/flow.
- `server/src/db.ts`: database access.
- `server/src/rates.ts`: per-account RPM/RPH/RPD (sliding window counters, in memory, shown in `/admin`; nothing is blocked yet). `RATE_IGNORE` leaves types out, comma separated: `edit`, `create`, `delete`, `rename`, `cmd`, `ps`, `read`.
- `server/src/env.ts`: environment configuration.
- `server/src/admin.ts`: read-only admin API at `/api/admin` and the `/admin` page: accounts, PC online state and in-progress relay requests, streamed with server-sent events. Disabled unless `ADMIN_PASSKEY` is set. Sessions and request totals are held in memory and reset on restart.
- `server/web/`: public React/Vite website.
- `server/data/`: private runtime database files; do not commit or serve publicly.

The hosted service handles device accounts, relay connections and OAuth. It should not gain unrestricted access to PC files; file operations are performed by the local client after a valid relayed MCP request.

## Development commands

Client package: `client/package.json`. Requires Node.js 22 or newer. Run from `client/`:

```powershell
npm run dev          # watch local server
npm run dev:panel    # Vite panel development server
npm run typecheck    # TypeScript check
npm run build-panel  # build panel into panel/dist
npm run build        # bundle local server into dist/index.js
npm start            # start built server
```

Production startup serves the built panel from `client/panel/dist`. Build the panel after panel source changes and build the server after server source changes.

Hosted server has its own package under `server/`:

```powershell
npm run typecheck
npm run dev
npm run build
```

Check the hosted package scripts before assuming its build bundles the Node service; its current build script builds the web app.

## Rules for AI agents and contributors

1. Read this guide and relevant source files before changing behavior.
2. Treat source code as authoritative; update this guide when architecture or behavior changes.
3. Keep the local panel API separate from the remotely exposed MCP endpoint.
4. Never expose the panel port through a tunnel.
5. Never bypass folder permissions, ignored paths, authentication or command approval.
6. Never report a pending proposal as an applied disk change. Verify its accepted/applied status.
7. Distinguish command states: pending, running, done, failed, rejected and stopped.
8. Do not assume a completed command was auto-run; it may have been manually approved.
9. Keep tokens, private keys, `.env` files and runtime data out of source control, logs and user-facing output.
10. Keep direct-tunnel and relay paths using the same MCP tools and local permission enforcement.
11. Typecheck and build the affected package after meaningful changes when permitted.
12. Avoid unrelated refactors and follow existing TypeScript/React conventions.
13. Do not claim unfinished items in `client/PLAN.md` are implemented without verifying source.

## Keeping this guide current

Update this file when project structure, ports, tools, permissions, protocol, storage, security rules, history limits or build commands change. Keep documentation aligned with implementation.
