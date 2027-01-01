/**
 * Requests per minute, hour and day for each account, as sliding window counters:
 * current + previous * (share of the previous window still in range). Held in memory.
 */
const SIZES = { rpm: 60_000, rph: 3_600_000, rpd: 86_400_000 };
type Name = keyof typeof SIZES;
type Window = { start: number; current: number; previous: number };

function roll(w: Window, size: number, now: number) {
  const start = now - (now % size);
  if (start === w.start) return;
  w.previous = start - w.start === size ? w.current : 0;
  w.current = 0;
  w.start = start;
}

/** `ignore` is a comma-separated list of kinds, e.g. "read,rename". Those are left out of the rates. */
export function createRates(ignore: string, known: string[]) {
  const ignored = [...new Set(ignore.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean))];
  const unknown = ignored.filter((kind) => !known.includes(kind));
  if (unknown.length) console.warn(`RATE_IGNORE has unknown types: ${unknown.join(', ')}`);

  const usage = new Map<string, Record<Name, Window>>(); // accountId -> windows
  const names = Object.keys(SIZES) as Name[];
  const empty = (): Window => ({ start: 0, current: 0, previous: 0 });

  function add(accountId: string, kind: string, now = Date.now()) {
    if (ignored.includes(kind)) return;
    const u = usage.get(accountId) ?? { rpm: empty(), rph: empty(), rpd: empty() };
    usage.set(accountId, u);
    for (const name of names) {
      roll(u[name], SIZES[name], now);
      u[name].current++;
    }
  }

  function get(accountId: string, now = Date.now()): Record<Name, number> {
    const u = usage.get(accountId);
    const result = { rpm: 0, rph: 0, rpd: 0 };
    if (!u) return result;
    for (const name of names) {
      const w = u[name];
      roll(w, SIZES[name], now);
      result[name] = Math.round(w.current + w.previous * (1 - (now - w.start) / SIZES[name]));
    }
    return result;
  }

  function exportState() {
    return [...usage.entries()].map(([accountId, windows]) => ({
      accountId,
      rpm: { ...windows.rpm },
      rph: { ...windows.rph },
      rpd: { ...windows.rpd },
    }));
  }

  function importState(rows: unknown[]) {
    usage.clear();
    for (const value of rows) {
      if (!value || typeof value !== 'object') continue;
      const row = value as Record<string, unknown>;
      if (typeof row.accountId !== 'string' || !row.accountId) continue;
      const validWindow = (input: unknown): Window | null => {
        if (!input || typeof input !== 'object') return null;
        const w = input as Record<string, unknown>;
        if (![w.start, w.current, w.previous].every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) return null;
        return { start: w.start as number, current: w.current as number, previous: w.previous as number };
      };
      const rpm = validWindow(row.rpm);
      const rph = validWindow(row.rph);
      const rpd = validWindow(row.rpd);
      if (rpm && rph && rpd) usage.set(row.accountId, { rpm, rph, rpd });
    }
  }

  return { add, get, ignored, exportState, importState };
}
