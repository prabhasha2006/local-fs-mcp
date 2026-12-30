export type Mode = 'read' | 'propose';
export type AuthMode = 'bearer' | 'url' | 'none';
export interface Root { path: string; mode: Mode; autoAccept?: boolean }
export interface Change {
  id: string;
  path: string;
  base: string | null;      // file content when first proposed (null = new file)
  proposed: string | null;  // null = delete
  status: 'pending' | 'accepted' | 'rejected' | 'undone';
  reviewedAt?: number;
  reason?: string;
  auto?: boolean;
  updatedAt: number;
}
