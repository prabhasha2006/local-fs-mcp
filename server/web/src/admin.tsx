import { Eye, FilePlus, FileSymlink, Pencil, SquareTerminal, Terminal, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import './admin.css';

type Row = {
  id: string; link: string; online: boolean; active: number; counts: Record<string, number>;
  rpm: number; rph: number; rpd: number;
};
type View = 'checking' | 'login' | 'live' | 'disabled';

const KINDS = [
  { key: 'edit', label: 'Edit', Icon: Pencil },
  { key: 'create', label: 'Create', Icon: FilePlus },
  { key: 'delete', label: 'Delete', Icon: Trash2 },
  { key: 'rename', label: 'Rename', Icon: FileSymlink },
  { key: 'cmd', label: 'Cmd', Icon: Terminal },
  { key: 'ps', label: 'PS', Icon: SquareTerminal },
  { key: 'read', label: 'Read', Icon: Eye },
];

export function Admin() {
  const [view, setView] = useState<View>('checking');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [ignored, setIgnored] = useState<string[]>([]);

  async function check() {
    try {
      const { status } = await fetch('/api/admin/session');
      if (status === 204) setView('live');
      else if (status === 401) setView('login');
      else if (status === 404) setView('disabled');
      else setTimeout(check, 3000);
    } catch {
      setTimeout(check, 3000);
    }
  }

  useEffect(() => {
    if (view === 'checking') void check();
    if (view !== 'live') return;
    let events: EventSource;
    let retry: ReturnType<typeof setTimeout>;
    const connect = () => {
      events = new EventSource('/api/admin/events');
      events.onopen = () => setConnected(true);
      events.onmessage = (e) => {
        const data = JSON.parse(e.data);
        setRows(data.accounts);
        setIgnored(data.ignored);
      };
      events.onerror = () => {
        setConnected(false);
        if (events.readyState !== EventSource.CLOSED) return; // the browser retries by itself
        retry = setTimeout(async () => {
          const res = await fetch('/api/admin/session').catch(() => null);
          if (res?.status === 401) setView('login');
          else connect();
        }, 3000);
      };
    };
    connect();
    return () => {
      events.close();
      clearTimeout(retry);
    };
  }, [view]);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const passkey = new FormData(e.currentTarget).get('passkey');
    const res = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passkey }),
    }).catch(() => null);
    if (res?.ok) {
      setError('');
      setView('live');
    } else if (res?.status === 401) setError('Wrong passkey.');
    else if (res?.status === 429) setError('Too many attempts. Try again in 15 minutes.');
    else setError('Could not reach the server. Try again.');
  }

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST' });
    setRows(null);
    setView('login');
  }

  if (view === 'checking') return <div className="admin">Loading…</div>;
  if (view === 'disabled') {
    return <div className="admin">The admin panel is off. Set ADMIN_PASSKEY in server/.env and restart the server.</div>;
  }
  if (view === 'login') {
    return (
      <form className="admin admin-login" onSubmit={login}>
        <h1>LocalPilot admin</h1>
        <label>
          Passkey
          <input name="passkey" type="password" autoComplete="current-password" required autoFocus />
        </label>
        <button>Sign in</button>
        <p role="alert">{error}</p>
      </form>
    );
  }

  const list = [...(rows ?? [])].sort((a, b) => Number(b.online) - Number(a.online) || a.id.localeCompare(b.id));
  const active = list.reduce((n, r) => n + r.active, 0);
  return (
    <div className="admin">
      <header>
        <h1>LocalPilot admin</h1>
        <button onClick={logout}>Sign out</button>
      </header>
      <p className="summary">
        <strong>{active}</strong> {active === 1 ? 'request' : 'requests'} in progress,{' '}
        {list.filter((r) => r.online).length} of {list.length} PCs online
      </p>
      {!connected && <p role="status">Reconnecting. The numbers below may be out of date.</p>}
      <ul className="counts totals" aria-label="Commands from all accounts since restart">
        {KINDS.map(({ key, label, Icon }) => (
          <li key={key} title={label}>
            <Icon size={16} role="img" aria-label={label} />
            <b>{list.reduce((n, r) => n + (r.counts[key] ?? 0), 0)}</b>
          </li>
        ))}
      </ul>
      {ignored.length > 0 && <p>RPM, RPH and RPD leave out: {ignored.join(', ')}.</p>}
      {rows && !rows.length && <p>No accounts yet. One appears when a PC turns on the relay.</p>}
      {list.length > 0 && (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Account</th><th>Link</th><th>PC</th><th>In progress</th>
                <th title="Requests in the last minute">RPM</th>
                <th title="Requests in the last hour">RPH</th>
                <th title="Requests in the last 24 hours">RPD</th>
                <th>Commands since restart</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className={r.active ? 'busy' : ''}>
                  <td title={r.id}>{r.id.slice(0, 12)}</td>
                  <td>{r.link}</td>
                  <td><span className={r.online ? 'dot on' : 'dot'} />{r.online ? 'Online' : 'Offline'}</td>
                  <td>
                    <b>{r.active}</b>
                    <span className="lamps" aria-hidden="true">
                      {Array.from({ length: Math.min(r.active, 12) }, (_, i) => <i key={i} />)}
                    </span>
                  </td>
                  <td>{r.rpm}</td>
                  <td>{r.rph}</td>
                  <td>{r.rpd}</td>
                  <td>
                    <ul className="counts">
                      {KINDS.map(({ key, label, Icon }) => (
                        <li key={key} title={label}>
                          <Icon size={14} role="img" aria-label={label} />
                          <b>{r.counts[key] ?? 0}</b>
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
