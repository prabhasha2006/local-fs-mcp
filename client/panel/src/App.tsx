import { useCallback, useEffect, useRef, useState } from 'react';
import { VolumeHighIcon, VolumeMute02Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import Swal from 'sweetalert2';
import type { AuthMode, Change, Command, RelayStatus, Root } from '../../shared/types';
import { AuthControl } from './components/AuthControl';
import { WindowButtons } from './components/WindowButtons';
import { AccountDetails, RelayApproval } from './components/Relay';
import { TunnelControl } from './components/TunnelControl';
import { api } from './lib/api';
import { Changes } from './pages/Changes';
import { Folders } from './pages/Folders';

export type State = { roots: Root[]; changes: Change[]; commands?: Command[]; auth?: AuthMode; tunnelUrl?: string };
export type Run = (url: string, method: string, body: unknown) => void;

const TAGLINES = [
  'Bring AI to your local workspace',
  'Your AI. Your Files. Your Control.',
  'Connect AI websites to your computer',
  'Let AI work with your local files',
  'Your local files, now AI-accessible',
  'Bridge the gap between AI and your PC',
  'AI from the cloud. Files from your computer.',
  'Make your local workspace AI-powered',
  'Chat with AI. Work with local files.',
  'No desktop client. Just connect.',
  'Your favourite AI, connected to your files',
  'Give AI a connection to your workspace',
  'From AI conversations to real file operations',
  'Unlock your computer for cloud AI',
  'One connection. Your entire workflow.',
];

export function App() {
  const [state, setState] = useState<State>({ roots: [], changes: [] });
  const [muted, setMuted] = useState(() => localStorage.getItem('notification-sounds-muted') === 'true');
  const [taglineIndex, setTaglineIndex] = useState(0);
  useEffect(() => {
    const interval = window.setInterval(() => {
      setTaglineIndex((index) => (index + 1) % TAGLINES.length);
    }, 3200);
    return () => window.clearInterval(interval);
  }, []);
  const previousChanges = useRef<Map<string, Change> | null>(null);
  const previousCommands = useRef<Map<string, Command> | null>(null);
  const fail = (e: Error) => {
    void Swal.fire({
      toast: true,
      position: 'bottom-end',
      icon: 'error',
      title: 'Something went wrong',
      text: e.message || 'An unexpected error occurred.',
      background: '#151515',
      color: '#fff',
      showConfirmButton: false,
      timer: 4500,
      timerProgressBar: true,
    });
  };
  const playSound = useCallback((file: string) => {
    if (muted) return;
    const audio = new Audio(`/audio/${file}`);
    audio.play().catch(() => { });
  }, [muted]);

  useEffect(() => {
    localStorage.setItem('notification-sounds-muted', String(muted));
  }, [muted]);

  useEffect(() => {
    const previous = previousChanges.current;
    const current = new Map(state.changes.map((change) => [change.id, change]));

    if (previous) {
      for (const change of current.values()) {
        const old = previous.get(change.id);
        if (!old) {
          if (change.status === 'pending') playSound('waiting.mp3');
          else if (change.status === 'accepted' && change.auto) playSound('accepted.mp3');
          continue;
        }

        if (old.status === 'pending' && change.status === 'accepted') playSound('accepted.mp3');
        else if (old.status === 'pending' && change.status === 'rejected') playSound('rejected.mp3');
      }
    }

    previousChanges.current = current;
  }, [state.changes, playSound]);

  const connectionLost = useRef(false);

  const refresh = useCallback(() => {
    api<State>('/state')
      .then((nextState) => {
        setState(nextState);
        if (connectionLost.current) {
          connectionLost.current = false;
          void Swal.fire({
            toast: true,
            position: 'bottom-end',
            icon: 'success',
            title: 'Connection restored',
            background: '#151515',
            color: '#fff',
            showConfirmButton: false,
            timer: 1800,
            timerProgressBar: true,
          });
        }
      })
      .catch(() => {
        if (connectionLost.current) return;
        connectionLost.current = true;
        void Swal.fire({
          toast: true,
          position: 'bottom-end',
          icon: 'warning',
          title: 'Connection lost',
          text: 'Trying to reconnect…',
          background: '#151515',
          color: '#fff',
          showConfirmButton: false,
          timer: 3000,
          timerProgressBar: true,
        });
      });
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [refresh]);

  const run: Run = (url, method, body) => {
    api<State>(url, method, body).then(setState).catch(fail);
  };

  useEffect(() => {
    const previous = previousCommands.current;
    const current = new Map((state.commands ?? []).map((command) => [command.id, command]));

    if (previous) {
      for (const command of current.values()) {
        const old = previous.get(command.id);
        if (!old) {
          if (command.status === 'pending') playSound('waiting.mp3');
          else if (command.status === 'running' || command.status === 'done') playSound('command.mp3');
          else if (command.status === 'rejected' || command.status === 'failed' || command.status === 'stopped') playSound('rejected.mp3');
          continue;
        }

        if (old.status === 'pending' && (command.status === 'running' || command.status === 'done')) playSound('command.mp3');
        else if (old.status === 'pending' && command.status === 'rejected') playSound('rejected.mp3');
        else if (old.status === 'running' && (command.status === 'failed' || command.status === 'stopped')) playSound('rejected.mp3');
      }
    }

    previousCommands.current = current;
  }, [state.commands, playSound]);

  const waiting = state.changes.filter((c) => c.status === 'pending').length;

  const [relay, setRelay] = useState<RelayStatus>();
  useEffect(() => {
    const load = () => api<RelayStatus>('/relay').then(setRelay).catch(() => { });
    load();
    const timer = setInterval(load, 2000);
    return () => clearInterval(timer);
  }, []);
  const runRelay: Run = (url, method, body) => {
    if (url === '/relay' && method === 'PUT' && (body as { enabled?: boolean }).enabled === false) {
      setRelay((current) => current ? { ...current, enabled: false, online: false, error: '' } : current);
    }
    api<RelayStatus>(url, method, body).then(setRelay).catch(fail);
  };
  const approvalId = relay?.approvals[0]?.id;
  const lastRateLimitNotice = useRef(0);
  useEffect(() => {
    const notice = relay?.rateLimit;
    if (!notice || notice.at === lastRateLimitNotice.current) return;
    lastRateLimitNotice.current = notice.at;
    const period = notice.metric === 'rpm' ? 'minute' : notice.metric === 'rph' ? 'hour' : 'day';
    void Swal.fire({ icon: 'warning', title: 'Rate limit reached', text: 'Limit: ' + notice.limit + ' requests per ' + period + '. Try again in about ' + notice.retryAfter + ' seconds.', confirmButtonText: 'Got it', background: '#151515', color: '#fff' });
  }, [relay?.rateLimit?.at]);
  useEffect(() => {
    if (approvalId) playSound('waiting.mp3');
  }, [approvalId]);

  return (
    <div className="flex h-dvh flex-col overflow-hidden px-6">
      {relay && <RelayApproval relay={relay} run={runRelay} />}
      <header
        className="shrink-0 border-b border-white/[0.08] bg-[#0b0b0b] py-3"
        onMouseDown={(event) => {
          if (event.button !== 0 || (event.target as HTMLElement).closest('button, a, input, select, textarea')) return;
          (window as Window & { chrome?: { webview?: { postMessage: (message: unknown) => void } } })
            .chrome?.webview?.postMessage({ type: 'window-action', action: 'drag' });
        }}
      >
        <div className="mx-auto flex w-full flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center"><img src="/icon.svg" alt="Local Pilot" className="size-10 object-contain" /></div>
            <div>
              <h1 className="text-[15px] font-semibold tracking-[-0.03em] text-white">Local Pilot</h1>
              <p className="mt-0.2 h-4 overflow-hidden text-xs text-[#777]" aria-live="polite">
                {waiting ? `${waiting} changes need your review` : (
                  <span key={taglineIndex} className="min-w-[16rem] tagline-swap block truncate">{TAGLINES[taglineIndex]}</span>
                )}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="!size-9 !min-h-0 !justify-center !rounded-full !p-0 secondary"
              title={muted ? 'Unmute notification sounds' : 'Mute notification sounds'}
              aria-label={muted ? 'Unmute notification sounds' : 'Mute notification sounds'}
              aria-pressed={!muted}
              onClick={() => setMuted((value) => !value)}
            >
              <HugeiconsIcon icon={muted ? VolumeMute02Icon : VolumeHighIcon} size={18} />
            </button>
            <TunnelControl url={state.tunnelUrl} run={run} onError={fail} relay={relay} runRelay={runRelay} />
            {relay?.enabled && relay.online && <AccountDetails relay={relay} />}
            <AuthControl mode={state.auth ?? 'oauth'} run={run} onError={fail} />
          </div>
          <WindowButtons />
        </div>
      </header>
      <main className="mx-auto grid min-h-0 w-full w-full flex-1 items-stretch gap-6 overflow-hidden py-5 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-10">
        <Folders roots={state.roots} run={run} onError={fail} auth={state.auth ?? 'oauth'} />
        <Changes changes={state.changes} commands={state.commands ?? []} roots={state.roots} run={run} onUndo={() => playSound('rejected.mp3')} onRedo={() => playSound('accepted.mp3')} onClearHistory={() => playSound('rejected.mp3')} />
      </main>
    </div>
  );
}
