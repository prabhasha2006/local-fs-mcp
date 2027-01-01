export const PROTOCOL_VERSION = 1;
export const MAX_MESSAGE_BYTES = 2_000_000;

export type ServerMessage =
  | { type: 'challenge'; nonce: string }
  | { type: 'ready'; level: number }
  | { type: 'plan'; level: number }
  | { type: 'account-status'; active: boolean; reason?: string }
  | { type: 'disconnect'; reason: string }
  | { type: 'ping' } // lets the PC notice a dead connection
  // The panel shows "Allow this client?" with userCode, which must match the sign-in page.
  | { type: 'approve'; id: string; client: string; returnTo: string; userCode: string }
  | { type: 'request'; id: string; method: string; headers: Record<string, string>; body: string };

export type ClientMessage =
  | { type: 'auth'; version: number; code: string; signature: string }
  | { type: 'profile'; name?: string; email?: string }
  | { type: 'approval'; id: string; allow: boolean }
  | { type: 'response'; id: string; status: number; headers: Record<string, string>; body: string };
