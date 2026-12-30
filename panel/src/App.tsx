import { useCallback, useEffect, useState } from 'react';
import type { AuthMode, Change, Root } from '../../shared/types';
import { AuthControl } from './components/AuthControl';
import { api } from './lib/api';
import { Changes } from './pages/Changes';
import { Folders } from './pages/Folders';

export type State = { roots: Root[]; changes: Change[]; auth?: AuthMode };
export type Run = (url: string, method: string, body: unknown) => void;

export function App() {
  const [state, setState] = useState<State>({ roots: [], changes: [] });
  const [error, setError] = useState('');
  const fail = (e: Error) => setError(e.message);
  const refresh = useCallback(() => api<State>('/state').then(setState).catch(fail), []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [refresh]);

  const run: Run = (url, method, body) => {
    setError('');
    api<State>(url, method, body).then(setState).catch(fail);
  };

  const waiting = state.changes.filter((c) => c.status === 'pending').length;

  return (
    <>
      <header className="border-b border-white/[0.08] bg-[#0b0b0b] px-16 py-3">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center"><img src="/data-sharing.png" alt="Local files" className="size-8 object-contain" /></div>
            <div>
              <h1 className="text-[15px] font-semibold tracking-[-0.03em] text-white">Local files</h1>
              <p className="mt-0.5 text-xs text-[#777]">{waiting ? `${waiting} changes need your review` : 'Everything is up to date'}</p>
            </div>
          </div>
          <AuthControl mode={state.auth ?? 'bearer'} run={run} onError={fail} />
        </div>
      </header>
      <main className="mx-auto grid max-w-[1440px] items-start gap-10 px-6 py-8 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-12">
        {error && <p role="alert" className="rounded-lg border border-red-400/20 bg-red-400/[0.07] p-3 text-sm text-red-200 lg:col-span-2">{error}</p>}
        <Folders roots={state.roots} run={run} onError={fail} auth={state.auth ?? 'bearer'} />
        <Changes changes={state.changes} roots={state.roots} run={run} />
      </main>
    </>
  );
}
