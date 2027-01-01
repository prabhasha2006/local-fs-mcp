import { createHash } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { readFileSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import path from 'node:path';
import { DATA_DIR } from '../config.js';

export const MAX_UPLOAD_BYTES = 25_000_000;
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const stagedPath = (id: string) => path.join(UPLOAD_DIR, id);
export const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
export const hashFile = (file: string) => sha256(readFileSync(file));

const local = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3],
] as const) local.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) {
  local.addSubnet(net, bits, 'ipv6');
}

/** The URL comes from the model, so it must not reach this computer or the local network. */
async function checkUrl(url: URL) {
  if (url.protocol !== 'https:') throw new Error('download_url must use https');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addresses.some(({ address }) => local.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4'))) {
    throw new Error('download_url points to a local or private address');
  }
}

export async function download(input: string): Promise<Buffer> {
  const signal = AbortSignal.timeout(40_000);
  let url = new URL(input);
  for (let hop = 0; hop < 4; hop++) {
    await checkUrl(url);
    const res = await fetch(url, { redirect: 'manual', signal });
    const next = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && next) {
      url = new URL(next, url);
      continue;
    }
    if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status})`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_UPLOAD_BYTES) throw new Error('File is larger than 25 MB');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  throw new Error('Too many redirects');
}
