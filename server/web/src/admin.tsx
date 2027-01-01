import { Activity, ArrowDownToLine, ArrowUpFromLine, Ban, CircleHelp, Command, Eye, FilePlus, FileSymlink, LogOut, Moon, Monitor, Pencil, Radio, RefreshCw, ShieldCheck, Sun, SquareTerminal, Terminal, Trash2, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';

type Row = {
  id: string; name: string; email: string; deviceId: string; link: string; online: boolean; active: number; counts: Record<string, number>;
  rpm: number; rph: number; rpd: number; level: number; enabled: boolean; deactivationReason: string;
};
type RateMetric = 'rpm' | 'rph' | 'rpd';
type RateLimit = { id: string; metric: RateMetric; value: number; level: number };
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
  const [visibleColumns, setVisibleColumns] = useState({ account: false, email: true, deviceId: false, link: false });
  const [limits, setLimits] = useState<RateLimit[]>([]);
  const [limitMetric, setLimitMetric] = useState<RateMetric>('rpm');
  const [limitValue, setLimitValue] = useState('60');
  const [limitLevel, setLimitLevel] = useState('1');
  const [savingLimits, setSavingLimits] = useState(false);
  const [savingLevel, setSavingLevel] = useState<string | null>(null);
  const [savingAccount, setSavingAccount] = useState<string | null>(null);
  const [banDialog, setBanDialog] = useState<{ row: Row; reason: string; error: string } | null>(null);
  const [limitMessage, setLimitMessage] = useState('');
  const [webUpdate, setWebUpdate] = useState<{ running: boolean; step: string; output: string; error: string; success: boolean } | null>(null);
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
        setLimits(data.limits ?? []);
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

  async function saveLimits(next: RateLimit[]) {
    setSavingLimits(true);
    setLimitMessage('');
    try {
      const response = await fetch('/api/admin/limits', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ limits: next }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Could not save limits');
      setLimits(result.limits);
      setLimitMessage('Limits saved');
    } catch (error) {
      setLimitMessage(error instanceof Error ? error.message : 'Could not save limits');
    } finally { setSavingLimits(false); }
  }

  async function updateLevel(id: string, level: number) {
    setSavingLevel(id);
    try {
      const response = await fetch('/api/admin/accounts/' + encodeURIComponent(id) + '/level', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ level }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Could not update account plan');
      setRows((current) => current?.map((row) => row.id === id ? { ...row, level } : row) ?? null);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not update account plan');
    } finally { setSavingLevel(null); }
  }

  async function setAccountActive(row: Row, active: boolean, reason = '', confirmed = false) {
    if (!active && !confirmed) {
      setBanDialog({ row, reason: '', error: '' });
      return;
    }
    setSavingAccount(row.id);
    try {
      const response = await fetch('/api/admin/accounts/' + encodeURIComponent(row.id) + '/status', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ active, reason, logout: !active }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Could not update account');
      setRows((current) => current?.map((item) => item.id === row.id
        ? { ...item, enabled: active, deactivationReason: active ? '' : reason } : item) ?? null);
      if (!active) setBanDialog(null);
    } catch (error) {
      if (!active) setBanDialog((current) => current ? { ...current, error: error instanceof Error ? error.message : 'Could not update account' } : null);
      else window.alert(error instanceof Error ? error.message : 'Could not update account');
    } finally { setSavingAccount(null); }
  }

  async function confirmBan() {
    if (!banDialog) return;
    const { row, reason } = banDialog;
    await setAccountActive(row, false, reason, true);
  }

  async function removeAccount(row: Row) {
    if (!window.confirm('Permanently delete this account? Its sign-in grants will also be removed. This cannot be undone.')) return;
    setSavingAccount(row.id);
    try {
      const response = await fetch('/api/admin/accounts/' + encodeURIComponent(row.id), { method: 'DELETE' });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error ?? 'Could not delete account');
      }
      setRows((current) => current?.filter((item) => item.id !== row.id) ?? null);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not delete account');
    } finally { setSavingAccount(null); }
  }

  async function dismissWebUpdate() {
    const response = await fetch('/api/admin/update-web/dismiss', { method: 'POST' });
    if (response.ok) setWebUpdate(null);
    else window.alert('Could not dismiss the update status.');
  }

  async function updateWeb() {
    if (webUpdate?.running || !window.confirm('Update the web panel from Git and rebuild it now?')) return;
    try {
      const response = await fetch('/api/admin/update-web', { method: 'POST' });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error ?? 'Could not start web update');
      setWebUpdate(result);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Could not start web update');
    }
  }

  useEffect(() => {
    if (view !== 'live') return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = async () => {
      const response = await fetch('/api/admin/update-web').catch(() => null);
      if (!response?.ok) return;
      const result = await response.json();
      setWebUpdate(result);
      if (!result.running && timer) clearInterval(timer);
    };
    void refresh();
    timer = setInterval(() => void refresh(), 1500);
    return () => { if (timer) clearInterval(timer); };
  }, [view]);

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
        <div className="flex items-center gap-2 sm:gap-4">{!devicesPage && <button type="button" onClick={() => void updateWeb()} disabled={!!webUpdate?.running} className="inline-flex h-10 items-center gap-2 rounded-full border border-[#d8d8d8] px-4 text-xs font-medium hover:bg-[#f4f4f4] disabled:opacity-50 dark:border-[#383838] dark:hover:bg-[#202020]"><RefreshCw size={14} className={webUpdate?.running ? 'animate-spin' : ''} />{webUpdate?.running ? 'Updating…' : 'Update Web'}</button>}<a href={devicesPage ? '/admin' : '/admin/devices'} className="hidden text-xs text-[#666] no-underline hover:text-black dark:text-[#aaa] dark:hover:text-white sm:inline">{devicesPage ? 'Overview' : 'Devices'}</a><ThemeToggle dark={dark} onToggle={() => setDark(!dark)} /><button onClick={logout} title="Sign out" className="inline-flex h-10 items-center gap-2 rounded-full border border-[#ddd] px-3 text-xs text-[#333] hover:bg-[#f4f4f4] dark:border-[#383838] dark:text-[#ddd] dark:hover:bg-[#202020]"><LogOut size={15} /><span className="hidden sm:inline">Sign out</span></button></div>
      </header>

      <main className="mx-auto w-[min(1280px,calc(100%-32px))] pb-10 sm:w-[min(1280px,calc(100%-64px))]">
        <section className="flex flex-col justify-between gap-6 py-14 sm:flex-row sm:items-end sm:py-20">
          <div><span className={eyebrow}>{devicesPage ? 'ACCOUNTS / 02' : 'OVERVIEW / 01'}</span><h1 className="mt-4 font-serif text-5xl font-medium leading-none tracking-[-.055em] sm:text-7xl">{devicesPage ? 'Connected devices.' : 'Control, at a glance.'}</h1><p className={'mt-5 max-w-xl text-sm leading-7 sm:text-base ' + muted}>{devicesPage ? 'Browse every account linked to this LocalPilot server.' : 'Monitor your connected devices, request activity and server usage in real time.'}</p></div>
        </section>

        {!devicesPage && webUpdate && (webUpdate.running || webUpdate.error) && <section className={panel + ' mb-8 p-5 sm:p-6'}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><span className={eyebrow}>WEB DEPLOYMENT</span><p className="mt-2 text-sm font-medium">{webUpdate.step}</p>{webUpdate.error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{webUpdate.error}</p>}{webUpdate.success && <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">The web panel was rebuilt successfully.</p>}</div>
            <div className="flex items-center gap-2"><span className={'rounded-full border px-3 py-1.5 text-[11px] ' + (webUpdate.running ? 'border-amber-500/40 text-amber-700 dark:text-amber-300' : webUpdate.success ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300' : webUpdate.error ? 'border-red-500/40 text-red-700 dark:text-red-300' : 'border-[#ddd] text-[#777] dark:border-[#383838]')}>{webUpdate.running ? 'Running' : webUpdate.success ? 'Complete' : webUpdate.error ? 'Failed' : 'Idle'}</span>{!webUpdate.running && <button type="button" onClick={() => void dismissWebUpdate()} title="Dismiss" aria-label="Dismiss update status" className="grid size-8 place-items-center rounded-full text-[#777] hover:bg-[#f0f0f0] dark:hover:bg-[#242424]"><X size={15} /></button>}</div>
          </div>
          {webUpdate.output && <pre className="mt-4 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[#f5f5f5] p-3 font-mono text-[11px] leading-5 text-[#555] dark:bg-[#171717] dark:text-[#bbb]">{webUpdate.output}</pre>}
        </section>}

        {!devicesPage && <section className={panel + ' grid grid-cols-1 overflow-hidden sm:grid-cols-2 lg:grid-cols-4'} aria-label="Server overview">
          <Metric label="Connected devices" value={online} detail={'Out of ' + list.length + ' registered accounts'} icon={Users} />
          <Metric label="Active requests" value={active} detail="Requests currently in progress" icon={Activity} />
          <Metric label="Commands handled" value={requests.toLocaleString()} detail="Since the current server session" icon={Terminal} />
          <Metric label="Server status" value={connected ? 'Healthy' : 'Waiting'} detail={connected ? 'Live event stream connected' : 'Waiting for event stream'} icon={Radio} />
        </section>}

        {!devicesPage && <section className={panel + ' mt-8 p-5 sm:p-7'}>
          <div className="flex flex-wrap items-start justify-between gap-4"><div><span className={eyebrow}>PLAN CONFIGURATION</span><h2 className="mt-2 font-serif text-3xl tracking-tight">Rate limits</h2><p className={'mt-2 text-sm ' + muted}>Create multiple rate-limit rules and assign each one to an account level.</p></div><span className="rounded-full border border-[#ddd] px-3 py-1.5 text-[11px] text-[#666] dark:border-[#383838] dark:text-[#aaa]">Level 1 · Free Plan</span></div>
          <div className="mt-6 grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <label className="flex flex-col gap-2 text-xs text-[#777] dark:text-[#aaa]">Metric<select value={limitMetric} onChange={(e) => setLimitMetric(e.target.value as RateMetric)} className="h-11 rounded-lg border border-[#ddd] bg-transparent px-3 text-sm text-black outline-none dark:border-[#383838] dark:bg-[#171717] dark:text-white"><option value="rpm">RPM · Requests per minute</option><option value="rph">RPH · Requests per hour</option><option value="rpd">RPD · Requests per day</option></select></label>
            <label className="flex flex-col gap-2 text-xs text-[#777] dark:text-[#aaa]">Maximum requests<input type="number" min="1" max="1000000" value={limitValue} onChange={(e) => setLimitValue(e.target.value)} className="h-11 rounded-lg border border-[#ddd] bg-transparent px-3 text-sm text-black outline-none focus:border-[#888] dark:border-[#383838] dark:text-white" /></label>
            <label className="flex flex-col gap-2 text-xs text-[#777] dark:text-[#aaa]">Account level<select value={limitLevel} onChange={(e) => setLimitLevel(e.target.value)} className="h-11 rounded-lg border border-[#ddd] bg-transparent px-3 text-sm text-black outline-none dark:border-[#383838] dark:text-white dark:bg-[#171717]"><option value="1">Level 1 · Free Plan</option><option value="2">Level 2 · Pro (future)</option><option value="3">Level 3 · Business (future)</option></select></label>
            <button type="button" onClick={() => { const value = Number(limitValue); if (!Number.isInteger(value) || value < 1 || value > 1000000) { setLimitMessage('Enter a valid request limit.'); return; } setLimits((current) => [...current, { id: crypto.randomUUID(), metric: limitMetric, value, level: Number(limitLevel) }]); setLimitMessage('Unsaved changes'); }} className="h-11 self-end rounded-lg bg-[#0b0b0b] px-5 text-xs font-medium text-white hover:bg-[#292929] dark:bg-white dark:text-black dark:hover:bg-[#e8e8e8]">Add limit</button>
          </div>
          <div className="mt-5 divide-y divide-[#eee] dark:divide-[#292929]">{limits.length === 0 ? <p className={'py-5 text-sm ' + muted}>No rate limits configured yet.</p> : limits.map((rule) => <div key={rule.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="flex items-center gap-3"><span className="rounded-md border border-[#ddd] px-2.5 py-1 font-mono text-[10px] dark:border-[#383838]">{rule.metric.toUpperCase()}</span><strong className="text-sm">{rule.value.toLocaleString()} requests / {rule.metric === 'rpm' ? 'minute' : rule.metric === 'rph' ? 'hour' : 'day'}</strong><span className={'text-xs ' + muted}>Level {rule.level} · {rule.level === 1 ? 'Free Plan' : rule.level === 2 ? 'Pro (future)' : 'Business (future)'}</span></div><button type="button" onClick={() => setLimits((current) => current.filter((item) => item.id !== rule.id))} className="text-xs text-red-600 hover:underline dark:text-red-400">Remove</button></div>)}</div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className={'text-xs ' + muted}>{limitMessage || 'Rules are enforced for accounts assigned to the selected level.'}</p><button type="button" disabled={savingLimits} onClick={() => void saveLimits(limits)} className="h-10 rounded-full border border-[#ccc] px-5 text-xs font-medium hover:bg-[#f4f4f4] disabled:opacity-50 dark:border-[#444] dark:hover:bg-[#202020]">{savingLimits ? 'Saving…' : 'Save limits'}</button></div>
        </section>}

        {!devicesPage && <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#e5e5e5] px-5 py-4 dark:border-[#292929]"><div><strong className="text-sm">Connected devices</strong><p className={'mt-1 text-xs ' + muted}>{list.length} registered accounts · {online} online</p></div><a href="/admin/devices" className="inline-flex h-10 items-center gap-2 rounded-full bg-[#0b0b0b] px-4 text-xs font-medium text-white no-underline hover:bg-[#292929] dark:bg-white dark:text-black dark:hover:bg-[#e8e8e8]">View all devices <Users size={14} /></a></div>}

        {devicesPage && <section className="pt-2">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              {([{ key: 'account', label: 'ACCOUNT' }, { key: 'email', label: 'EMAIL' }, { key: 'deviceId', label: 'DEVICE ID' }, { key: 'link', label: 'LINK' }] as const).map(({ key, label }) => <label key={key} className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#666] dark:text-[#aaa]"><input type="checkbox" checked={visibleColumns[key]} onChange={(event) => setVisibleColumns((current) => ({ ...current, [key]: event.target.checked }))} className="size-4 accent-black dark:accent-white" />{label}</label>)}
            </div>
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
              <thead className="bg-[#f7f7f7] dark:bg-[#171717]"><tr>{['ACCOUNT','PROFILE','DEVICE ID','LEVEL','LINK','STATUS','CONNECTION','ACTIVE','RPM','RPH','RPD','COMMANDS / SESSION','ACTIONS'].filter((h) => (h !== 'ACCOUNT' || visibleColumns.account) && (h !== 'DEVICE ID' || visibleColumns.deviceId) && (h !== 'LINK' || visibleColumns.link)).map((h) => <th key={h} className="px-4 py-4 font-mono text-[10px] font-normal tracking-wider text-[#777]">{h}</th>)}</tr></thead>
              <tbody>{list.map((r) => <tr key={r.id} className={'border-t border-[#eee] transition hover:bg-[#fafafa] dark:border-[#292929] dark:hover:bg-[#171717] ' + (r.active ? 'bg-[#fafafa] dark:bg-[#141414]' : '')}>
                {visibleColumns.account && <td className="px-4 py-4 font-mono text-[11px] text-[#777]" title={r.id}>{r.id.slice(0, 12)}</td>}
                <td className="px-4 py-4"><div className="flex flex-col gap-0"><strong className="text-xs font-medium">{r.name || 'Unnamed account'}</strong>{visibleColumns.email && <span className="text-[11px] text-[#888]">{r.email || 'No email provided'}</span>}</div></td>
                {visibleColumns.deviceId && <td className="px-4 py-4 font-mono text-[11px] text-[#777]" title={r.deviceId}>{r.deviceId || '—'}</td>}<td className="px-4 py-4"><select aria-label={'Plan for account ' + r.id} value={r.level ?? 1} disabled={savingLevel === r.id} onChange={(event) => void updateLevel(r.id, Number(event.target.value))} className="h-9 min-w-36 rounded-lg border border-[#ddd] bg-transparent px-2 text-[11px] text-black outline-none disabled:opacity-50 dark:border-[#383838] dark:bg-[#171717] dark:text-white"><option value={1}>Level 1 · Free Plan</option><option value={2}>Level 2 · Pro</option><option value={3}>Level 3 · Business</option></select></td>{visibleColumns.link && <td className="px-4 py-4 text-xs">{r.link || '—'}</td>}
                <td className="px-4 py-4"><div className="flex flex-col gap-0"><span className={'text-[11px] ' + (r.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400')}>{r.enabled ? 'Active' : 'Deactivated'}</span>{!r.enabled && r.deactivationReason && <span className="max-w-48 text-[10px] text-[#888]" title={r.deactivationReason}>{r.deactivationReason}</span>}</div></td>
                <td className="px-4 py-4"><span className={'inline-flex items-center gap-2 text-[11px] ' + (r.online ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#888]')}>{r.online ? <Monitor size={14} className="text-emerald-500" /> : <i className="size-1.5 rounded-full bg-[#aaa]" />}{r.online ? 'Online' : 'Offline'}</span></td>
                <td className="px-4 py-4"><span className="grid size-7 place-items-center rounded-md border border-[#ddd] text-xs dark:border-[#383838]">{r.active}</span></td><td className="px-4 py-4 text-xs">{r.rpm}</td><td className="px-4 py-4 text-xs">{r.rph}</td><td className="px-4 py-4 text-xs">{r.rpd}</td>
                <td className="px-4 py-4"><ul className="flex items-center gap-3 text-[#888]">{KINDS.map(({ key, label, Icon }) => <li key={key} title={label} className="inline-flex items-center gap-1"><Icon size={12} /><b className="text-[10px] font-medium text-[#555] dark:text-[#ccc]">{r.counts[key] ?? 0}</b></li>)}</ul></td>
                <td className="px-4 py-4"><div className="flex items-center gap-2"><button type="button" aria-label={r.enabled ? 'Deactivate account' : 'Activate account'} title={r.enabled ? 'Deactivate account' : 'Activate account'} disabled={savingAccount === r.id} onClick={() => void setAccountActive(r, !r.enabled)} className="inline-flex size-9 aspect-square shrink-0 items-center justify-center rounded-full border border-[#ddd] p-0 text-[#555] hover:bg-[#f4f4f4] disabled:opacity-50 dark:border-[#444] dark:text-[#ccc] dark:hover:bg-[#202020]">{r.enabled ? <Ban size={14} /> : <ShieldCheck size={14} />}</button><button type="button" aria-label="Delete account" title="Delete account" disabled={savingAccount === r.id} onClick={() => void removeAccount(r)} className="inline-flex size-9 items-center justify-center rounded-full border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-900 dark:text-red-400 dark:hover:bg-red-950"><Trash2 size={14} /></button></div></td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>}

        {!devicesPage && <section className="pt-16 sm:pt-20">
          <div className="mb-6"><span className={eyebrow}>ACTIVITY / 03</span><h2 className="mt-3 font-serif text-4xl tracking-tight">Command activity</h2><p className={'mt-2 text-sm ' + muted}>Aggregated command counts across all accounts since restart.</p></div>
          <div className={panel + ' grid grid-cols-2 overflow-hidden sm:grid-cols-4 lg:grid-cols-7'}>{KINDS.map(({ key, label, Icon }) => <article key={key} className="flex min-h-28 flex-col gap-3 border-b border-r border-[#e8e8e8] p-4 last:border-r-0 dark:border-[#292929]"><Icon size={16} className="text-[#888]" /><span className="text-xs text-[#777] dark:text-[#aaa]">{label}</span><strong className="font-serif text-2xl font-medium">{list.reduce((n, r) => n + (r.counts[key] ?? 0), 0).toLocaleString()}</strong></article>)}</div>
        </section>}

        {banDialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setBanDialog(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="ban-title" className="w-full max-w-md rounded-2xl border border-[#e5e5e5] bg-white p-6 shadow-2xl dark:border-[#383838] dark:bg-[#151515]">
            <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400"><ShieldCheck size={19} /></span><div><h2 id="ban-title" className="font-serif text-2xl tracking-tight">Ban account</h2><p className="mt-1 text-xs text-[#777] dark:text-[#aaa]">{banDialog.row.name || 'Unnamed account'} · {banDialog.row.id.slice(0, 12)}</p></div></div>
            <label className="mt-6 block text-xs text-[#555] dark:text-[#ccc]" htmlFor="ban-reason">Reason <span className="text-[#999]">(optional)</span></label>
            <textarea id="ban-reason" autoFocus maxLength={500} value={banDialog.reason} onChange={(event) => setBanDialog((current) => current ? { ...current, reason: event.target.value } : null)} placeholder="Explain why this account is being banned…" rows={3} className="mt-2 w-full resize-y rounded-lg border border-[#ddd] bg-transparent p-3 text-sm text-black outline-none focus:border-[#999] dark:border-[#444] dark:text-white" />
            <p className="mt-4 text-[11px] leading-5 text-[#888]">Connected clients will be logged out when this account is banned.</p>
            {banDialog.error && <p role="alert" className="mt-3 text-xs text-red-600 dark:text-red-400">{banDialog.error}</p>}
            <div className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => setBanDialog(null)} className="h-10 rounded-full border border-[#ddd] px-4 text-xs hover:bg-[#f4f4f4] dark:border-[#444] dark:hover:bg-[#222]">Cancel</button><button type="button" disabled={savingAccount === banDialog.row.id} onClick={() => void confirmBan()} className="h-10 rounded-full bg-red-600 px-5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50">{savingAccount === banDialog.row.id ? 'Banning…' : 'Ban account'}</button></div>
          </section>
        </div>}

        <footer className="mt-20 flex flex-wrap items-center justify-between gap-4 border-t border-[#e5e5e5] py-6 font-mono text-[10px] tracking-wider text-[#888] dark:border-[#292929]"><span>LOCALPILOT SERVER</span><span className="inline-flex items-center gap-2 font-sans tracking-normal"><CircleHelp size={13} /> Usage windows: RPM · RPH · RPD</span><span>BUILT FOR CONTROL.</span></footer>
      </main>
    </div>
  );
}
