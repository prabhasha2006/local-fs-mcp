import { useState } from 'react';
import { Ban, X } from 'lucide-react';
import Swal from 'sweetalert2';
import type { RelayStatus } from '../../../shared/types';
import type { Run } from '../App';
import { api } from '../lib/api';
import { RelayOption } from './Relay';

type Props = {
  url?: string; run: Run; onError: (e: Error) => void; relay?: RelayStatus; runRelay: Run;
};

const OPTIONS = {
  devtunnels: {
    label: 'Dev tunnels',
    note: 'The URL stays the same if you reuse the tunnel.',
    placeholder: 'https://xxxx-8797.asse.devtunnels.ms',
    steps: [
      'In VS Code, open the Ports panel.',
      'Forward port 8797.',
      'Set its visibility to Public so AI clients can reach it.',
      'Copy the forwarded address and paste it below.',
    ],
  },
  ngrok: {
    label: 'ngrok',
    note: 'The URL stays the same with the free dev domain.',
    placeholder: 'https://xxxx.ngrok-free.dev',
    steps: [
      'Install ngrok and add your authtoken.',
      'Run: ngrok http 8797 (never the panel port).',
      'Copy the forwarding address and paste it below.',
    ],
  },
  cloudflare: {
    label: 'Cloudflare',
    note: 'Quick Tunnel URLs are temporary. Use them for testing only.',
    placeholder: 'https://xxxx.trycloudflare.com',
    steps: [
      'Install cloudflared.',
      'Run: cloudflared tunnel --url http://localhost:8797 (never the panel port).',
      'Copy the trycloudflare.com address and paste it below.',
    ],
  },
};

type Option = keyof typeof OPTIONS;

export function TunnelControl({ url, run, onError, relay, runRelay }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [option, setOption] = useState<Option | 'localpilot'>('localpilot');
  const selected = OPTIONS[option === 'localpilot' ? 'devtunnels' : option];


  const show = () => {
    setDraft(url ?? '');
    setOption('localpilot');
    setOpen(true);
  };


  const copyApiKey = async () => {
    try {
      const { token } = await api<{ token: string }>('/token');
      await navigator.clipboard.writeText(token);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2000);
    } catch (e) {
      onError(e as Error);
    }
  };

  const copyTunnelUrl = async () => {
    try {
      const baseUrl = draft.trim().replace(/\/+$/, '');
      if (!baseUrl) throw new Error('Enter the tunnel URL first.');
      await navigator.clipboard.writeText(`${baseUrl}/mcp`);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch (e) {
      onError(e as Error);
    }
  };









  return (
    <>
      {relay?.banned && <button type="button" className="secondary !min-h-0 !justify-center !rounded-full bg-rose-500" aria-label="Account banned" title="Account banned" onClick={() => void Swal.fire({ icon: 'error', title: 'Account banned', text: relay.error || 'Your account has been deactivated.', confirmButtonText: 'OK', background: '#151515', color: '#fff' })}>
        <Ban size={18} />
        Deactivated
      </button>}
      <button type="button" className="secondary group inline-flex items-center gap-2" onClick={show}>
        {relay && !relay.banned && (
          <span
            className={relay.enabled && relay.online ? 'text-emerald-400' : relay.enabled ? 'text-amber-400' : 'text-red-400'}
            role="img"
            aria-label={`Cloud connection: ${!relay.enabled ? 'Disconnected' : relay.online ? 'Connected' : relay.error || 'Reconnecting…'}`}
            title={`Cloud connection: ${!relay.enabled ? 'Disconnected' : relay.online ? 'Connected' : relay.error || 'Reconnecting…'}`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M6.5 19h11a4.5 4.5 0 0 0 .6-8.96A6.5 6.5 0 0 0 5.7 8.2 5.5 5.5 0 0 0 6.5 19Z" />
            </svg>
          </span>
        )}
        Tunnel
        {!relay?.banned && relay?.enabled && relay.online && <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300 transition-colors group-hover:border-emerald-400 group-hover:bg-emerald-400 group-hover:text-emerald-950">{relay.planLevel === 2 ? 'Pro Plan' : relay.planLevel === 3 ? 'Business Plan' : 'Free Plan'}</span>}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-md" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tunnel"
            className="glow flex w-full min-h-[30rem] max-w-lg flex-col space-y-4 rounded-xl border border-white/[0.12] bg-[#101010]/95 p-5 text-sm text-[#bbb] shadow-2xl shadow-black/60 backdrop-blur-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Connection</h2>
              <button type="button" className="secondary !size-8 !min-h-0 !justify-center !rounded-full !p-0" aria-label="Close connection" title="Close" onClick={() => setOpen(false)}>
                <X size={17} />
              </button>
            </div>
            <div className="flex flex-nowrap gap-2">
              <button
                type="button"
                className={option === 'localpilot' ? '!bg-white !text-black !border-white hover:!bg-white' : 'secondary'}
                aria-pressed={option === 'localpilot'}
                disabled={!relay}
                onClick={() => setOption('localpilot')}
              >
                LocalPilot Server
              </button>
              {(Object.keys(OPTIONS) as Option[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  className={key === option ? '!bg-white !text-black !border-white hover:!bg-white' : 'secondary'}
                  aria-pressed={key === option}
                  onClick={() => setOption(key)}
                >
                  {OPTIONS[key].label}
                </button>
              ))}
            </div>
            {option === 'localpilot' && relay ? (
              <>
                <RelayOption relay={relay} run={runRelay} />

              </>
            ) : (
              <>
                <ol className="list-decimal space-y-1 pl-5">
                  {selected.steps.map((step) => <li key={step}>{step}</li>)}
                </ol>
                <p className="text-[#777]">{selected.note}</p>
                <input
                  className="w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-white"
                  placeholder={selected.placeholder}
                  aria-label="Tunnel URL"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <div className="mt-auto flex justify-end gap-2">

                  <button
                    type="button"
                    className="secondary"
                    onClick={async () => {
                      if ((await Swal.fire({ icon: 'warning', title: 'Regenerate API key?', text: 'Connected clients using the old key will stop working until you give them the new one.', showCancelButton: true, confirmButtonText: 'Regenerate', cancelButtonText: 'Cancel', confirmButtonColor: '#dc2626', background: '#151515', color: '#fff' })).isConfirmed) {
                        run('/token', 'POST', undefined);
                      }
                    }}
                  >
                    Regenerate API
                  </button>
                  <button type="button" className="secondary" onClick={copyApiKey}>{copiedKey ? 'Copied' : 'Copy API Key'}</button>
                  <button type="button" className="secondary" onClick={copyTunnelUrl}>{copiedUrl ? 'Copied' : 'Copy URL'}</button>
                  <button type="button" onClick={() => { run('/tunnel', 'PUT', { url: draft }); setOpen(false); }}>Save</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
