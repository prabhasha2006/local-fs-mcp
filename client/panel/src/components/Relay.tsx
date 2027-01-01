import { useEffect, useState } from 'react';
import type { RelayStatus } from '../../../shared/types';
import type { Run } from '../App';

/** The LocalPilot Server tab of the connection popup. */
export function RelayOption({ relay, run }: { relay: RelayStatus; run: Run }) {
  const [name, setName] = useState(relay.name ?? '');
  const [email, setEmail] = useState(relay.email ?? '');
  const status = !relay.enabled ? 'Off' : relay.online ? 'Connected' : relay.error || 'Connecting…';
  useEffect(() => {
    setName(relay.name ?? '');
    setEmail(relay.email ?? '');
  }, [relay.name, relay.email]);
  return (
    <div className="space-y-3">
      <p>No tunnel needed. Requests and file contents pass through the LocalPilot Server.</p>
      <p className="text-[#777]">Limits: 2 MB per message.</p>
      <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
        <span className={relay.online ? 'inline-flex items-center gap-2 text-emerald-400' : 'inline-flex items-center gap-2 text-amber-400'}>
          {/* <span className={relay.online ? 'h-2 w-2 rounded-full bg-emerald-400' : 'h-2 w-2 rounded-full bg-amber-400'} /> */}
          <span className="text-white">Status: <b className={relay.online ? 'text-emerald-400' : ''}>{status}</b></span>
        </span>
        {relay.enabled && !relay.online && (
          <button type="button" className="secondary" onClick={() => run('/relay/reconnect', 'POST', {})}>
            Reconnect
          </button>
        )}
      </div>
      {relay.url && <p className="break-all rounded-lg border border-white/10 px-3 py-2 text-white">{relay.url}</p>}
      <form
        className="space-y-2 rounded-lg border border-white/10 p-3"
        onSubmit={(event) => {
          event.preventDefault();
          run('/relay/profile', 'PUT', { name: name.trim(), email: email.trim() });
        }}
      >
        <p className="font-medium text-white">Optional account details</p>
        <input
          className="w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-white"
          aria-label="Account name"
          placeholder="Name (optional)"
          maxLength={80}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <input
          className="w-full rounded-lg border border-white/10 bg-transparent px-3 py-2 text-white"
          aria-label="Account email"
          placeholder="Email (optional)"
          type="email"
          maxLength={254}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <button type="submit" className="secondary">Save details</button>
        <p className="text-xs text-[#777]">Both fields are optional. Stored with your LocalPilot Server account and can be changed or cleared at any time.</p>
        {relay.deviceId && <p className="break-all text-xs text-[#777]">Device ID: {relay.deviceId}</p>}
      </form>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => run('/relay', 'PUT', { enabled: !relay.enabled })}>
          {relay.enabled ? 'Disconnect' : 'Connect'}
        </button>
        {relay.url && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              if (confirm('Make a new link? The old link stops working and all AI clients using it are signed out.')) {
                run('/relay/link', 'POST', {});
              }
            }}
          >
            New link
          </button>
        )}
      </div>
    </div>
  );
}

/** Shown whenever an AI client is signing in, whatever else is open. */
export function RelayApproval({ relay, run }: { relay: RelayStatus; run: Run }) {
  const request = relay.approvals[0];
  useEffect(() => {
    if (!request) return;
    const audio = new Audio('/audio/auth.mp3');
    void audio.play().catch(() => {});

    // Notify even when the panel is in the background, if browser permission allows it.
    if ('Notification' in window) {
      const showNotification = () => {
        if (Notification.permission !== 'granted') return;
        const notification = new Notification('LocalPilot authorization request', {
          body: `${request.client} is requesting access. Verification code: ${request.userCode}`,
          tag: `localpilot-auth-${request.id}`,
          requireInteraction: true,
        });
        notification.onclick = () => {
          window.focus();
          notification.close();
        };
      };
      if (Notification.permission === 'granted') {
        showNotification();
      } else if (Notification.permission === 'default') {
        void Notification.requestPermission().then(showNotification).catch(() => {});
      }
    }

    return () => {
      audio.pause();
      audio.currentTime = 0;
    };
  }, [request?.id]);
  if (!request) return null;
  const decide = (allow: boolean) => run(`/relay/approvals/${encodeURIComponent(request.id)}`, 'POST', { allow });
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
      <div role="alertdialog" aria-modal="true" aria-label="Allow this client?" className="w-full max-w-sm space-y-4 rounded-xl border border-white/10 bg-[#111] p-5 text-center text-sm text-[#bbb]">
        <h2 className="text-base font-semibold text-white break-words">Allow {request.client}?</h2>
        <p>Allow only if the sign-in page shows this code:</p>
        <p className="text-2xl font-semibold tracking-widest text-white">{request.userCode}</p>
        <p className="break-all text-[#777]">Returns to {request.returnTo}</p>
        <div className="flex justify-center gap-2">
          <button type="button" className="secondary" onClick={() => decide(false)}>Deny</button>
          <button type="button" className="bg-white text-black hover:bg-gray-200" onClick={() => decide(true)}>Allow</button>
        </div>
      </div>
    </div>
  );
}
