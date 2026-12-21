import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

/** Remembers which listings were already seen, and maps short keys (for Telegram buttons) to lead notes. */
interface Store {
  seen: Record<string, string>;                       // job id or fingerprint → date first seen
  leads: Record<string, { note: string; url: string }>; // short key → lead note
}

const file = () => path.join(config.dataDir, 'jobs-store.json');

export function loadStore(): Store {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return { seen: {}, leads: {} }; }
}
export function saveStore(s: Store) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  // forget listings older than 90 days so the file stays small
  const cutoff = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  for (const [k, d] of Object.entries(s.seen)) if (d < cutoff) delete s.seen[k];
  fs.writeFileSync(file(), JSON.stringify(s, null, 1));
}

/** Same job posted on several boards → one fingerprint. */
export const fingerprint = (company: string, title: string) =>
  'fp:' + `${company} ${title}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const shortKey = (id: string) => crypto.createHash('sha1').update(id).digest('hex').slice(0, 10);
