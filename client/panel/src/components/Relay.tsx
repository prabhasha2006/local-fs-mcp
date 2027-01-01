import { useEffect, useState } from 'react';
import { X, Cloud, LoaderCircle } from 'lucide-react';
import Swal from 'sweetalert2';
import type { RelayStatus } from '../../../shared/types';
import type { Run } from '../App';
import { api } from '../lib/api';

/** The LocalPilot Server tab of the connection popup. */
export function RelayOption({ relay, run }: { relay: RelayStatus; run: Run }) {
  const [copied, setCopied] = useState(false);
  const [creatingLink, setCreatingLink] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const reconnect = async () => {
    if (reconnecting) return;
    setReconnecting(true);
    try {
      await api<RelayStatus>('/relay/reconnect', 'POST', {});
    } catch (error) {
      void Swal.fire({ icon: 'error', title: 'Could not reconnect', text: error instanceof Error ? error.message : 'Please try again.', background: '#151515', color: '#fff' });
    } finally {
      setReconnecting(false);
    }
  };
  const createLink = async () => {
    if (creatingLink) return;
    setCreatingLink(true);
    try {
      await api<RelayStatus>('/relay/link', 'POST', {});
    } catch (error) {
      void Swal.fire({ icon: 'error', title: 'Could not create link', text: error instanceof Error ? error.message : 'Please try again.', background: '#151515', color: '#fff' });
    } finally {
      setCreatingLink(false);
    }
  };
  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(relay.url ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      void Swal.fire({ icon: 'error', title: 'Copy failed', text: error instanceof Error ? error.message : 'Could not copy URL.', background: '#151515', color: '#fff' });
    }
  };
  const status = relay.banned ? 'Banned' : !relay.enabled ? 'Off' : relay.online ? 'Connected' : relay.error || 'Connecting…';
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <p>No tunnel needed. Requests and file contents pass through the LocalPilot Server.</p>
      <p className="text-[#777]">Limits: 2 MB per message.</p>
      <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
        <span className={relay.banned ? 'inline-flex items-center gap-2 text-red-400' : relay.online ? 'inline-flex items-center gap-2 text-emerald-400' : 'inline-flex items-center gap-2 text-amber-400'}>
          {/* <span className={relay.online ? 'h-2 w-2 rounded-full bg-emerald-400' : 'h-2 w-2 rounded-full bg-amber-400'} /> */}
          <span className={`flex items-center gap-2 ${relay.banned ? 'text-red-400' : relay.online ? 'text-emerald-400' : 'text-white'}`}><Cloud size={18} strokeWidth={2.25} /> <b>{status}</b></span>
        </span>
        {relay.enabled && !relay.online && (
          <button type="button" className="secondary" disabled={reconnecting} onClick={() => void reconnect()}>
            {reconnecting && <LoaderCircle size={15} className="animate-spin" />}
            {reconnecting ? 'Reconnecting…' : 'Reconnect'}
          </button>
        )}
      </div>
      {relay.banned && <p className="rounded-lg border border-red-400/20 bg-red-400/5 px-3 py-2 text-red-300">{relay.error || 'Your account has been banned.'}</p>}
      {relay.url && <p className="break-all rounded-lg border border-white/10 px-3 py-2 text-white">{relay.url}</p>}
      <div className="mt-auto flex flex-wrap gap-2">
        <button type="button" onClick={() => run('/relay', 'PUT', { enabled: !relay.enabled })}>
          {relay.enabled ? 'Disconnect' : 'Connect'}
        </button>
        {relay.url && (
          <>
            <button
              type="button"
              className="secondary"
              disabled={creatingLink}
              onClick={async () => {
                const result = await Swal.fire({
                  icon: 'warning',
                  title: 'Create a new link?',
                  text: 'The old link stops working and all AI clients using it are signed out.',
                  showCancelButton: true,
                  confirmButtonText: 'Create new link',
                  cancelButtonText: 'Cancel',
                  confirmButtonColor: '#dc2626',
                  background: '#151515',
                  color: '#fff',
                });
                if (result.isConfirmed) void createLink();
              }}
            >
              {creatingLink && <LoaderCircle size={15} className="animate-spin" />}
              {creatingLink ? 'Creating…' : 'New Link'}
            </button>
            <button type="button" className="secondary ml-auto" onClick={copyUrl}>
              {copied ? 'Copied' : 'Copy URL'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Account details and plan popup, opened from the header's user icon. */
export function AccountDetails({ relay }: { relay?: RelayStatus }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(relay?.name ?? '');
  const [email, setEmail] = useState(relay?.email ?? '');

  useEffect(() => {
    setName(relay?.name ?? '');
    setEmail(relay?.email ?? '');
  }, [relay?.name, relay?.email]);

  const level = relay?.planLevel ?? 1;
  const plan = level === 2 ? 'Pro Plan' : level === 3 ? 'Business Plan' : 'Free Plan';

  return (
    <>
      <button
        type="button"
        className="secondary !size-9 !min-h-0 !justify-center !rounded-full !p-0"
        title="Account"
        aria-label="Account"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[18px]">
          <circle cx="12" cy="8" r="3.5" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-md" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Account"
            className="glow w-full max-w-md space-y-4 rounded-xl border border-white/[0.12] bg-[#101010]/95 p-5 text-sm text-[#bbb] shadow-2xl shadow-black/60 backdrop-blur-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">Account</h2>
              <button type="button" className="secondary !size-8 !min-h-0 !justify-center !rounded-full !p-0" aria-label="Close account" title="Close" onClick={() => setOpen(false)}>
                <X size={17} />
              </button>
            </div>
            <section className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <p className="text-xs text-[#777]">Current plan</p>
                <p className="mt-1 font-semibold text-white">{relay?.enabled && relay.online ? plan : 'Not connected'}</p>
              </div>
              <button
                type="button"
                onClick={() => void Swal.fire({ icon: 'info', title: 'Upgrade coming soon', text: 'Plan upgrades will be available here soon.', confirmButtonText: 'OK', background: '#151515', color: '#fff' })}
              >
                Upgrade
              </button>
            </section>
            <form
              className="space-y-3 pt-1"
              onSubmit={async (event) => {
                event.preventDefault();
                try {
                  await api('/relay/profile', 'PUT', { name: name.trim(), email: email.trim() });
                  await Swal.fire({
                    toast: true,
                    position: 'bottom-end',
                    icon: 'success',
                    title: 'Saved',
                    background: '#151515',
                    color: '#fff',
                    showConfirmButton: false,
                    timer: 1600,
                    timerProgressBar: true,
                  });
                } catch (error) {
                  await Swal.fire({
                    icon: 'error',
                    title: 'Could not save',
                    text: error instanceof Error ? error.message : 'Please try again.',
                    confirmButtonText: 'OK',
                    background: '#151515',
                    color: '#fff',
                  });
                }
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
              {relay?.deviceId && <p className="break-all text-xs text-[#777]">Device ID: {relay.deviceId}</p>}
            </form>
          </div>
        </div>
      )}
    </>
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
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4 backdrop-blur-md">
      <div role="alertdialog" aria-modal="true" aria-label="Allow this client?" className="glow w-full max-w-sm space-y-4 rounded-xl border border-white/[0.12] bg-[#101010]/95 p-5 text-center text-sm text-[#bbb] shadow-2xl shadow-black/60 backdrop-blur-xl">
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
