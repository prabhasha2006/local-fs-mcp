import type { RelayStatus } from '../../../shared/types';
import type { Run } from '../App';

/** The LocalPilot Server tab of the connection popup. */
export function RelayOption({ relay, run }: { relay: RelayStatus; run: Run }) {
  const status = !relay.enabled ? 'Off' : relay.online ? 'Connected' : relay.error || 'Connecting…';
  return (
    <div className="space-y-3">
      <p>No tunnel needed. Requests and file contents pass through the LocalPilot Server.</p>
      <p className="text-[#777]">
        Running commands and auto-accept are off on this connection, so every change waits for your review.
        Limits: 2 MB per message.
      </p>
      <p role="status">Status: <b className="text-white">{status}</b></p>
      {relay.url && <p className="break-all rounded-lg border border-white/10 px-3 py-2 text-white">{relay.url}</p>}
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
          <button type="button" onClick={() => decide(true)}>Allow</button>
        </div>
      </div>
    </div>
  );
}
