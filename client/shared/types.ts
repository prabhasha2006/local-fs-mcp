export type Mode = 'read' | 'propose';
export type AuthMode = 'bearer' | 'url' | 'oauth' | 'none';
export interface RelayStatus {
  enabled: boolean;
  online: boolean;
  error: string;
  banned?: boolean;
  url?: string;
  name?: string;
  email?: string;
  deviceId?: string;
  planLevel?: number;
  rateLimit?: { metric: 'rpm' | 'rph' | 'rpd'; limit: number; used: number; retryAfter: number; at: number };
  approvals: { id: string; client: string; returnTo: string; userCode: string }[];
}
export interface AllowedCommand { cwd: string; command: string; shell?: 'cmd' | 'powershell'; script?: string }
export interface Root {
  path: string; mode: Mode; read?: boolean; autoAccept?: boolean; commands?: boolean; autoRun?: boolean;
  onlyAllowed?: boolean;         // auto-run only what is in `allowed`
  allowed?: AllowedCommand[];
}
export interface Command {
  id: string;
  cwd: string;
  command: string;
  shell?: 'cmd' | 'powershell';
  script?: string;          // package.json script text shown at approval
  status: 'pending' | 'running' | 'done' | 'failed' | 'rejected' | 'stopped';
  output: string;
  exitCode?: number | null;
  createdAt: number;
}
export interface Change {
  id: string;
  operation?: 'rename' | 'upload';
  size?: number;            // upload only
  sha256?: string;          // upload only; guards undo and redo
  targetPath?: string;
  entityType?: 'file' | 'directory';
  path: string;
  base: string | null;      // file content when first proposed (null = new file)
  proposed: string | null;  // null = delete
  status: 'pending' | 'accepted' | 'rejected' | 'undone';
  reviewedAt?: number;
  reason?: string;
  auto?: boolean;
  updatedAt: number;
}
