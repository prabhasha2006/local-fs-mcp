import { useCallback, useEffect, useState } from 'react';
import type { Change, Root } from '../../shared/types';
import { CopyKey } from './components/CopyKey';
import { api } from './lib/api';
import { Changes } from './pages/Changes';
import { Folders } from './pages/Folders';

export type State = { roots: Root[]; changes: Change[] };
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
      <header className="border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 p-4">
          <div>
            <h1 className="text-lg font-semibold">Local files</h1>
            <p className="muted">{waiting ? `${waiting} waiting for review` : 'Nothing waiting'}</p>
          </div>
          <CopyKey onError={fail} />
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl items-start gap-6 p-4 md:grid-cols-[20rem_minmax(0,1fr)]">
        {error && <p role="alert" className="rounded-lg bg-red-500/10 p-3 text-sm text-red-600 md:col-span-2">{error}</p>}
        <Folders roots={state.roots} run={run} onError={fail} />
        <Changes changes={state.changes} run={run} />
      </main>
    </>
  );
}
