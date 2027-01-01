import { createHash, createPublicKey, randomInt } from 'node:crypto';
import eveloDB from 'evelodb';

export type Account = { accountId: string; code: string; publicKey: string; deviceHash: string; name?: string; email?: string; level?: number; active?: boolean; deactivationReason?: string };

const db = new eveloDB({
  directory: process.env.DATA_DIR ?? './data',
  schema: {
    accounts: {
      fields: {
        code: { type: String, required: true, min: 12, max: 12 },
        publicKey: { type: String, required: true },
        deviceHash: { type: String, required: true },
        name: { type: String, max: 80 },
        email: { type: String, max: 254 },
        level: { type: Number },
        active: { type: Boolean },
        deactivationReason: { type: String, max: 500 },
      },
      indexes: ['code', 'deviceHash'],
      uniqueKeys: ['code', 'deviceHash'],
      objectIdKey: 'accountId',
    },
    clients: {
      fields: {
        clientId: { type: String, required: true },
        name: { type: String, required: true },
        redirects: { type: String, required: true }, // JSON array
      },
      indexes: ['clientId'],
      uniqueKeys: ['clientId'],
      objectIdKey: 'rowId',
    },
    settings: {
      fields: {
        key: { type: String, required: true },
        value: { type: String, required: true },
      },
      indexes: ['key'],
      uniqueKeys: ['key'],
      objectIdKey: 'rowId',
    },
    grants: {
      fields: {
        hash: { type: String, required: true },
        type: { type: String, required: true },
        clientId: { type: String, required: true },
        accountId: { type: String, required: true },
        code: { type: String, required: true },
        expires: { type: Number, required: true },
      },
      indexes: ['hash', 'accountId'],
      uniqueKeys: ['hash'],
      objectIdKey: 'rowId',
    },
  },
});

export type Client = { clientId: string; name: string; redirects: string };
/** `code` is the account link at sign-in: changing the link kills every token made for the old one. */
export type Grant = {
  hash: string; type: 'access' | 'refresh'; clientId: string; accountId: string; code: string; expires: number;
};

export const findClient = (clientId: string): Client | null => db.findOne('clients', { clientId });

export function addClient(client: Client) {
  const result = db.create('clients', client);
  if (result.err) throw new Error(String(result.err));
}

export const findGrant = (hash: string): Grant | null => db.findOne('grants', { hash });
export const removeGrant = (hash: string) => void db.delete('grants', { hash });

export function addGrant(grant: Grant) {
  const old = db.find<Grant>('grants', { accountId: grant.accountId });
  if (Array.isArray(old)) {
    for (const g of old) if (g.expires < Date.now() || g.code !== grant.code) removeGrant(g.hash);
  }
  const result = db.create('grants', grant);
  if (result.err) throw new Error(String(result.err));
}

const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const newCode = () => Array.from({ length: 12 }, () => CHARS[randomInt(CHARS.length)]).join('');

export const findByCode = (code: string): Account | null => db.findOne('accounts', { code });

/** Profile updates are accepted only from an already authenticated device socket. */
export function updateAccountProfile(accountId: string, name: string, email: string) {
  const result = db.edit('accounts', { accountId }, {
    name: name || undefined,
    email: email || undefined,
  });
  if (result.err) throw new Error(String(result.err));
}

export function getSetting(key: string): string | null {
  const row = db.findOne('settings', { key }) as { value?: string } | null;
  return typeof row?.value === 'string' ? row.value : null;
}

export function setSetting(key: string, value: string) {
  const old = db.findOne('settings', { key });
  const result = old ? db.edit('settings', { key }, { value }) : db.create('settings', { key, value });
  if (result.err) throw new Error(String(result.err));
}

export function updateAccountLevel(accountId: string, level: number) {
  const result = db.edit('accounts', { accountId }, { level });
  if (result.err) throw new Error(String(result.err));
}

export function updateAccountStatus(accountId: string, active: boolean, reason = '') {
  const result = db.edit('accounts', { accountId }, {
    active,
    deactivationReason: active ? undefined : reason.slice(0, 500) || undefined,
  });
  if (result.err) throw new Error(String(result.err));
  if (!active) {
    const grants = db.delete('grants', { accountId });
    if (grants.err) throw new Error(String(grants.err));
  }
}

export function deleteAccount(accountId: string) {
  const grants = db.delete('grants', { accountId });
  if (grants.err) throw new Error(String(grants.err));
  const result = db.delete('accounts', { accountId });
  if (result.err) throw new Error(String(result.err));
}

export function findByDeviceHash(deviceHash: string): Account | null {
  const hash = createHash('sha256').update(deviceHash).digest('hex');
  return db.findOne('accounts', { deviceHash: hash });
}

export function listAccounts(): Account[] {
  const result = db.get<Account>('accounts').all();
  if (!Array.isArray(result)) throw new Error('Could not read accounts');
  return result.map((account) => ({ ...account, level: account.level ?? 1 }));
}

/** One account per device. A valid device identity may take over with a new instance key. */
export function register(publicKey: string, deviceHash: string, regenerateLink = false): { code: string; isNew: boolean; accountId: string; keyChanged: boolean } {
  if (createPublicKey(publicKey).asymmetricKeyType !== 'ed25519') throw new Error('Use an ed25519 key');
  const device = createHash('sha256').update(deviceHash).digest('hex');
  const existing = db.findOne('accounts', { deviceHash: device }) as Account | null;

  if (existing) {
    if (regenerateLink) {
      const code = newCode();
      const result = db.edit('accounts', { deviceHash: device }, { code, publicKey });
      if (result.err) throw new Error(String(result.err));
      return { code, isNew: false, accountId: existing.accountId, keyChanged: existing.publicKey !== publicKey };
    }
    if (existing.publicKey !== publicKey) {
      const result = db.edit('accounts', { deviceHash: device }, { publicKey });
      if (result.err) throw new Error(String(result.err));
      return { code: existing.code, isNew: false, accountId: existing.accountId, keyChanged: true };
    }
    return { code: existing.code, isNew: false, accountId: existing.accountId, keyChanged: false };
  }

  if (regenerateLink) throw new Error('This device has no existing account to regenerate');
  const code = newCode();
  const result = db.create('accounts', { code, publicKey, deviceHash: device, level: 1 });
  if (result.err) throw new Error(String(result.err));
  const created = db.findOne('accounts', { deviceHash: device }) as Account | null;
  if (!created) throw new Error('Could not read newly created account');
  return { code, isNew: true, accountId: created.accountId, keyChanged: false };
}
