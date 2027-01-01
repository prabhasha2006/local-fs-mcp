import { Activity, ArrowDownToLine, ArrowUpFromLine, CircleHelp, Command, Eye, FilePlus, FileSymlink, LogOut, Moon, Pencil, Radio, RefreshCw, ShieldCheck, Sun, SquareTerminal, Terminal, Trash2, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';

type Row = {
  id: string; name: string; email: string; deviceId: string; link: string; online: boolean; active: number; counts: Record<string, number>;
  rpm: number; rph: number; rpd: number;
};
type View = 'checking' | 'login' | 'live' | 'disabled';

const KINDS = [
  { key: 'edit', label: 'Edit', Icon: Pencil }, { key: 'create', label: 'Create', Icon: FilePlus },
  { key: 'delete', label: 'Delete', Icon: Trash2 }, { key: 'rename', label: 'Rename', Icon: FileSymlink },
  { key: 'cmd', label: 'Command', Icon: Terminal }, { key: 'ps', label: 'PowerShell', Icon: SquareTerminal },
  { key: 'read', label: 'Read', Icon: Eye },
];
const panel = 'rounded-xl border border-[#e5e5e5] bg-white dark:border-[#292929] dark:bg-[#111]';
const eyebrow = 'font-mono text-[10px] tracking-[.15em] text-[#999] dark:text-[#858580]';
const muted = 'text-[#777] dark:text-[#92928f]';

function ThemeToggle({ dark, onToggle }: { dark: boolean; onToggle: () => void }) {
  return <button type="button" onClick={onToggle} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
    className="inline-flex h-10 items-center gap-2 rounded-full border border-[#ddd] bg-white px-3 text-xs text-[#262626] transition hover:bg-[#f4f4f4] dark:border-[#383838] dark:bg-[#171717] dark:text-[#eee] dark:hover:bg-[#242424]">
    {dark ? <Sun size={15} /> : <Moon size={15} />}<span>{dark ? 'Light' : 'Dark'}</span>
  </button>;
}

function Metric({ label, value, detail, icon: Icon }: { label: string; value: string | number; detail: string; icon: typeof Activity }) {
  return <article className="flex min-h-36 flex-col border-b border-r border-[#e8e8e8] p-5 last:border-r-0 dark:border-[#292929] sm:p-6">
    <div className="flex items-center justify-between gap-3 text-xs text-[#777] dark:text-[#92928f]"><span>{label}</span><Icon size={17} /></div>
    <strong className="mt-5 font-serif text-4xl font-medium tracking-tight text-black dark:text-[#f3f3ef]">{value}</strong>
    <small className="mt-2 text-[11px] text-[#999] dark:text-[#666662]">{detail}</small>
  </article>;
}

export function Admin({ devicesPage = false }: { devicesPage?: boolean }) {
  const [view, setView] = useState<View>('checking');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState('');
  const [ignored, setIgnored] = useState<string[]>([]);
  const [restoring, setRestoring] = useState(false);
  const [dark, setDark] = useState(() => localStorage.getItem('lp-admin-theme') !== 'light');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    localStorage.setItem('lp-admin-theme', dark ? 'dark' : 'light');
  }, [dark]);

  async function check() {
    try {
      const { status } = await fetch('/api/admin/session');
      if (status === 204) setView('live');
      else if (status === 401) setView('login');
      else if (status === 404) setView('disabled');
      else setTimeout(check, 3000);
    } catch { setTimeout(check, 3000); }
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
        if (events.readyState !== EventSource.CLOSED) return;
        retry = setTimeout(async () => {
          const res = await fetch('/api/admin/session').catch(() => null);
          if (res?.status === 401) setView('login');
          else connect();
        }, 3000);
      };
    };
    connect();
    return () => { events.close(); clearTimeout(retry); };
  }, [view]);

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const passkey = new FormData(e.currentTarget).get('passkey');
    const res = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passkey }),
    }).catch(() => null);
    if (res?.ok) { setError(''); setView('live'); }
    else if (res?.status === 401) setError('That passkey was not recognised.');
    else if (res?.status === 429) setError('Too many attempts. Try again in 15 minutes.');
    else setError('Could not reach the server. Try again.');
  }

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST' });
    setRows(null);
    setView('login');
  }

  const list = useMemo(() => [...(rows ?? [])].sort((a, b) => Number(b.online) - Number(a.online) || a.id.localeCompare(b.id)), [rows]);
  const active = list.reduce((n, r) => n + r.active, 0);
  const online = list.filter((r) => r.online).length;
  const requests = list.reduce((n, r) => n + Object.values(r.counts).reduce((sum, count) => sum + count, 0), 0);

  if (view === 'checking') return <div className="dark min-h-screen bg-white text-black dark:bg-[#0b0b0b] dark:text-white"><div className="mx-auto flex min-h-screen max-w-6xl flex-col items-center justify-center gap-4 px-6"><span className={eyebrow}>LOCALPILOT / SERVER</span><div className="h-6 w-6 animate-spin rounded-full border border-[#ccc] border-t-black dark:border-[#444] dark:border-t-white" /><p className={muted}>Establishing secure session</p></div></div>;
  if (view === 'disabled') return <div className={(dark ? 'dark ' : '') + 'flex min-h-screen flex-col items-center justify-center gap-4 bg-white px-6 text-center text-black dark:bg-[#0b0b0b] dark:text-white'}><ShieldCheck size={28} /><h1 className="font-serif text-3xl">Admin access is not enabled.</h1><p className={muted}>Set ADMIN_PASSKEY in server/.env and restart the server.</p><ThemeToggle dark={dark} onToggle={() => setDark(!dark)} /></div>;

  if (view === 'login') return (
    <div className={(dark ? 'dark ' : '') + 'min-h-screen bg-white text-[#0b0b0b] dark:bg-[#0b0b0b] dark:text-[#f3f3ef]'}>
      <header className="flex h-[72px] items-center justify-between border-b border-[#e5e5e5] px-5 dark:border-[#292929] sm:px-10">
        <a className="flex items-center gap-3 text-sm font-semibold tracking-tight text-inherit no-underline" href="/"><span className="grid size-9 place-items-center rounded-xl bg-[#0b0b0b] text-white dark:bg-white dark:text-black"><Command size={18} /></span>localpilot <span className="font-normal text-[#888]">/ server</span></a>
        <ThemeToggle dark={dark} onToggle={() => setDark(!dark)} />
      </header>
      <main className="mx-auto grid min-h-[calc(100vh-72px)] max-w-6xl items-center gap-14 px-6 py-16 md:grid-cols-[1.1fr_.9fr] md:px-12">
        <section className="max-w-xl"><span className={eyebrow}>LOCALPILOT / CONTROL ROOM</span><h1 className="mt-7 font-serif text-6xl leading-[.98] tracking-[-.055em] sm:text-7xl">Clarity over<br />every connection.</h1><p className={'mt-6 max-w-md text-base leading-8 ' + muted}>A quiet place to monitor connected devices, activity and usage.</p><p className={'mt-24 font-mono text-[10px] tracking-[.14em] ' + muted}>SECURE ADMINISTRATION · 2027</p></section>
        <form onSubmit={login} className={panel + ' mx-auto flex w-full max-w-md flex-col p-7 sm:p-9'}>
          <span className={eyebrow}>WELCOME BACK</span><h2 className="mt-3 font-serif text-4xl tracking-tight">Sign in</h2><p className={'mb-8 mt-2 text-sm ' + muted}>Enter your server passkey to continue.</p>
          <label htmlFor="admin-passkey" className="mb-2 text-xs text-[#555] dark:text-[#c6c6c0]">Admin passkey</label>
          <input id="admin-passkey" name="passkey" type="password" autoComplete="current-password" required autoFocus placeholder="Enter your passkey" className="h-12 rounded-lg border border-[#d8d8d8] bg-white px-4 text-sm text-black outline-none placeholder:text-[#aaa] focus:border-[#888] dark:border-[#383838] dark:bg-[#171717] dark:text-white dark:placeholder:text-[#666]" />
          {error && <p className="mt-3 text-xs text-red-600 dark:text-red-300" role="alert">{error}</p>}
          <button className="mt-4 flex h-12 items-center justify-between rounded-lg bg-[#0b0b0b] px-4 text-sm font-semibold text-white transition hover:bg-[#292929] dark:bg-white dark:text-black dark:hover:bg-[#e8e8e8]" type="submit">Continue <ArrowDownToLine size={16} /></button>
          <div className={'mt-6 flex items-center gap-2 text-[11px] ' + muted}><ShieldCheck size={15} /> Your session is protected by the server.</div>
        </form>
      </main>
    </div>
  );

  return (
    <div className={(dark ? 'dark ' : '') + 'min-h-screen bg-white text-[#0b0b0b] transition-colors dark:bg-[#0b0b0b] dark:text-[#f3f3ef]'}>
      <header className="sticky top-0 z-20 flex h-[70px] items-center justify-between border-b border-[#e5e5e5] bg-white/90 px-4 backdrop-blur-xl dark:border-[#292929] dark:bg-[#0b0b0b]/90 sm:px-8 lg:px-12">
        <a className="flex items-center gap-3 text-sm font-semibold tracking-tight text-inherit no-underline" href="/"><span className="grid size-9 place-items-center rounded-xl bg-[#0b0b0b] text-white dark:bg-white dark:text-black"><Command size={18} /></span>localpilot <span className="font-normal text-[#888]">/ server</span></a>
        <div className="flex items-center gap-2 sm:gap-4"><a href={devicesPage ? '/admin' : '/admin/devices'} className="hidden text-xs text-[#666] no-underline hover:text-black dark:text-[#aaa] dark:hover:text-white sm:inline">{devicesPage ? 'Overview' : 'Devices'}</a><span className={'hidden items-center gap-2 font-mono text-[10px] tracking-wider sm:inline-flex ' + muted}><i className={'size-2 rounded-full ' + (connected ? 'bg-emerald-500' : 'bg-amber-500')} />{connected ? 'LIVE CONNECTION' : 'RECONNECTING'}</span><ThemeToggle dark={dark} onToggle={() => setDark(!dark)} /><button onClick={logout} title="Sign out" className="inline-flex h-10 items-center gap-2 rounded-full border border-[#ddd] px-3 text-xs text-[#333] hover:bg-[#f4f4f4] dark:border-[#383838] dark:text-[#ddd] dark:hover:bg-[#202020]"><LogOut size={15} /><span className="hidden sm:inline">Sign out</span></button></div>
      </header>

      <main className="mx-auto w-[min(1280px,calc(100%-32px))] pb-10 sm:w-[min(1280px,calc(100%-64px))]">
        <section className="flex flex-col justify-between gap-6 py-14 sm:flex-row sm:items-end sm:py-20">
          <div><span className={eyebrow}>{devicesPage ? 'ACCOUNTS / 02' : 'OVERVIEW / 01'}</span><h1 className="mt-4 font-serif text-5xl font-medium leading-none tracking-[-.055em] sm:text-7xl">{devicesPage ? 'Connected devices.' : 'Control, at a glance.'}</h1><p className={'mt-5 max-w-xl text-sm leading-7 sm:text-base ' + muted}>{devicesPage ? 'Browse every account linked to this LocalPilot server.' : 'Monitor your connected devices, request activity and server usage in real time.'}</p></div>
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[#e5e5e5] px-4 py-2 font-mono text-[10px] tracking-wider text-[#666] dark:border-[#303030] dark:text-[#aaa]"><i className="size-1.5 rounded-full bg-emerald-500" /> LIVE MONITORING</div>
        </section>

        {!devicesPage && <section className={panel + ' grid grid-cols-1 overflow-hidden sm:grid-cols-2 lg:grid-cols-4'} aria-label="Server overview">
          <Metric label="Connected devices" value={online} detail={'Out of ' + list.length + ' registered accounts'} icon={Users} />
          <Metric label="Active requests" value={active} detail="Requests currently in progress" icon={Activity} />
          <Metric label="Commands handled" value={requests.toLocaleString()} detail="Since the current server session" icon={Terminal} />
          <Metric label="Server status" value={connected ? 'Healthy' : 'Waiting'} detail={connected ? 'Live event stream connected' : 'Waiting for event stream'} icon={Radio} />
        </section>}

        {!devicesPage && <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#e5e5e5] px-5 py-4 dark:border-[#292929]"><div><strong className="text-sm">Connected devices</strong><p className={'mt-1 text-xs ' + muted}>{list.length} registered accounts · {online} online</p></div><a href="/admin/devices" className="inline-flex h-10 items-center gap-2 rounded-full bg-[#0b0b0b] px-4 text-xs font-medium text-white no-underline hover:bg-[#292929] dark:bg-white dark:text-black dark:hover:bg-[#e8e8e8]">View all devices <Users size={14} /></a></div>}

        {devicesPage && <section className="pt-2">
          <div className="mb-6 flex flex-col justify-between gap-5 sm:flex-row sm:items-end"><div><span className={eyebrow}>ACCOUNTS / 02</span><h2 className="mt-3 font-serif text-4xl tracking-tight">Connected devices</h2><p className={'mt-2 text-sm ' + muted}>Accounts linked to this LocalPilot server.</p></div>
            <div className="flex flex-wrap gap-2">
              <button className="inline-flex h-10 items-center gap-2 rounded-full border border-[#d8d8d8] px-4 text-xs hover:bg-[#f4f4f4] dark:border-[#383838] dark:hover:bg-[#202020]" type="button" onClick={() => { window.location.href = '/api/admin/usage.csv'; }}><ArrowDownToLine size={15} /> Export CSV</button>
              <label className={'relative inline-flex h-10 cursor-pointer items-center gap-2 overflow-hidden rounded-full border border-[#d8d8d8] px-4 text-xs hover:bg-[#f4f4f4] dark:border-[#383838] dark:hover:bg-[#202020] ' + (restoring ? 'opacity-50' : '')}><ArrowUpFromLine size={15} />{restoring ? 'Restoring…' : 'Restore CSV'}<input type="file" accept=".csv,text/csv" disabled={restoring} className="absolute inset-0 cursor-pointer opacity-0" onChange={async (event) => {
                const input = event.currentTarget;
                const file = input.files?.[0];
                if (!file) return;
                setRestoring(true);
                try {
                  const response = await fetch('/api/admin/usage.csv', { method: 'POST', headers: { 'content-type': 'text/csv' }, body: await file.text() });
                  if (response.ok) { const result = await response.json(); window.alert('Restored statistics for ' + result.imported + ' accounts.'); }
                  else { const result = await response.json().catch(() => ({ error: 'Restore failed' })); window.alert(result.error ?? 'Restore failed'); }
                } catch { window.alert('Could not reach the server. Restore was not completed.'); }
                finally { input.value = ''; setRestoring(false); }
              }} /></label>
            </div>
          </div>
          {!connected && <div className="mb-4 flex items-center gap-2 rounded-lg border border-[#e5e5e5] px-4 py-3 text-xs text-[#777] dark:border-[#303030] dark:text-[#aaa]"><RefreshCw size={14} /> Reconnecting to the live feed. Displayed figures may be out of date.</div>}
          {ignored.length > 0 && <p className={'mb-4 text-xs ' + muted}>RPM, RPH and RPD exclude: {ignored.join(', ')}.</p>}
          {rows && !rows.length && <div className={panel + ' flex min-h-48 flex-col items-center justify-center gap-2 border-dashed ' + muted}><Users size={22} /><strong className="text-sm text-black dark:text-white">No accounts yet</strong><span className="text-xs">An account will appear when a PC connects to the relay.</span></div>}
          {list.length > 0 && <div className={panel + ' overflow-x-auto'}>
            <table className="w-full min-w-[1150px] border-collapse text-left tabular-nums">
              <thead className="bg-[#f7f7f7] dark:bg-[#171717]"><tr>{['ACCOUNT','PROFILE','DEVICE ID','LINK','CONNECTION','ACTIVE','RPM','RPH','RPD','COMMANDS / SESSION'].map((h) => <th key={h} className="px-4 py-4 font-mono text-[10px] font-normal tracking-wider text-[#777]">{h}</th>)}</tr></thead>
              <tbody>{list.map((r) => <tr key={r.id} className={'border-t border-[#eee] transition hover:bg-[#fafafa] dark:border-[#292929] dark:hover:bg-[#171717] ' + (r.active ? 'bg-[#fafafa] dark:bg-[#141414]' : '')}>
                <td className="px-4 py-4 font-mono text-[11px] text-[#777]" title={r.id}>{r.id.slice(0, 12)}</td>
                <td className="px-4 py-4"><div className="flex flex-col gap-1"><strong className="text-xs font-medium">{r.name || 'Unnamed account'}</strong><span className="text-[11px] text-[#888]">{r.email || 'No email provided'}</span></div></td>
                <td className="px-4 py-4 font-mono text-[11px] text-[#777]" title={r.deviceId}>{r.deviceId || '—'}</td><td className="px-4 py-4 text-xs">{r.link || '—'}</td>
                <td className="px-4 py-4"><span className={'inline-flex items-center gap-2 text-[11px] ' + (r.online ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#888]')}><i className={'size-1.5 rounded-full ' + (r.online ? 'bg-emerald-500' : 'bg-[#aaa]')} />{r.online ? 'Online' : 'Offline'}</span></td>
                <td className="px-4 py-4"><span className="grid size-7 place-items-center rounded-md border border-[#ddd] text-xs dark:border-[#383838]">{r.active}</span></td><td className="px-4 py-4 text-xs">{r.rpm}</td><td className="px-4 py-4 text-xs">{r.rph}</td><td className="px-4 py-4 text-xs">{r.rpd}</td>
                <td className="px-4 py-4"><ul className="flex items-center gap-3 text-[#888]">{KINDS.map(({ key, label, Icon }) => <li key={key} title={label} className="inline-flex items-center gap-1"><Icon size={12} /><b className="text-[10px] font-medium text-[#555] dark:text-[#ccc]">{r.counts[key] ?? 0}</b></li>)}</ul></td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>}

        {!devicesPage && <section className="pt-16 sm:pt-20">
          <div className="mb-6"><span className={eyebrow}>ACTIVITY / 03</span><h2 className="mt-3 font-serif text-4xl tracking-tight">Command activity</h2><p className={'mt-2 text-sm ' + muted}>Aggregated command counts across all accounts since restart.</p></div>
          <div className={panel + ' grid grid-cols-2 overflow-hidden sm:grid-cols-4 lg:grid-cols-7'}>{KINDS.map(({ key, label, Icon }) => <article key={key} className="flex min-h-28 flex-col gap-3 border-b border-r border-[#e8e8e8] p-4 last:border-r-0 dark:border-[#292929]"><Icon size={16} className="text-[#888]" /><span className="text-xs text-[#777] dark:text-[#aaa]">{label}</span><strong className="font-serif text-2xl font-medium">{list.reduce((n, r) => n + (r.counts[key] ?? 0), 0).toLocaleString()}</strong></article>)}</div>
        </section>}

        <footer className="mt-20 flex flex-wrap items-center justify-between gap-4 border-t border-[#e5e5e5] py-6 font-mono text-[10px] tracking-wider text-[#888] dark:border-[#292929]"><span>LOCALPILOT SERVER</span><span className="inline-flex items-center gap-2 font-sans tracking-normal"><CircleHelp size={13} /> Usage windows: RPM · RPH · RPD</span><span>BUILT FOR CONTROL.</span></footer>
      </main>
    </div>
  );
}
