import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { parseWhen } from '../vault/reminders.js';

/**
 * Catch-up for daily jobs missed while the PC was asleep or off. node-cron skips missed runs,
 * so every few minutes this checks each job's last scheduled time against when it last succeeded,
 * and runs it once if it was missed and is still worth sending (inside its window).
 */
export interface CatchUpJob {
  name: string;
  cron: string;        // daily form only: "M H * * *"; anything else is not caught up
  windowHours: number; // how long after the scheduled time a late run is still useful
  fn: () => Promise<unknown>;
}

const file = () => path.join(config.dataDir, 'job-runs.json');
type Runs = Record<string, { ok?: string; tries?: Record<string, number> }>;

function load(): Runs {
  try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; }
}
function save(r: Runs) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(file() + '.tmp', JSON.stringify(r, null, 1));
  fs.renameSync(file() + '.tmp', file());
}

/** Record a successful run (scheduled or caught up). */
export function markRan(name: string, now = Date.now()) {
  const r = load();
  r[name] = { ok: new Date(now).toISOString() };
  save(r);
}

/** The most recent time at or before `now` that a daily "M H * * *" cron fired, in the configured timezone. */
export function lastScheduled(expr: string, now = Date.now(), tz = config.timezone): number | undefined {
  const m = /^(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+\*$/.exec(expr.trim());
  if (!m) return undefined;
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(ms));
  const at = (date: string) => parseWhen(`${date}T${pad(+m[2])}:${pad(+m[1])}`, tz)!;
  const today = at(day(now));
  return today <= now ? today : at(day(now - 86_400_000));
}

const MAX_TRIES = 3;
/** Jobs running right now, scheduled or caught up, so a slow 07:00 brief isn't started twice. */
export const running = new Set<string>();

/** Run each job whose last scheduled time was missed. A failed catch-up is retried, at most 3 times per slot. */
export async function catchUp(jobs: CatchUpJob[], now = Date.now()): Promise<string[]> {
  const ran: string[] = [];
  for (const j of jobs) {
    const slot = lastScheduled(j.cron, now);
    if (slot === undefined || running.has(j.name)) continue;
    const late = now - slot;
    // Leave the first 2 minutes to the normal cron run; skip once the window has passed.
    if (late < 2 * 60_000 || late > j.windowHours * 3_600_000) continue;
    const runs = load();
    const rec = runs[j.name] ?? {};
    if (rec.ok && Date.parse(rec.ok) >= slot) continue;
    const key = new Date(slot).toISOString();
    const tries = rec.tries?.[key] ?? 0;
    if (tries >= MAX_TRIES) continue;
    runs[j.name] = { ...rec, tries: { [key]: tries + 1 } };
    save(runs);

    running.add(j.name);
    console.log(`[catch-up] ${j.name} missed at ${new Date(slot).toISOString()}, running now (try ${tries + 1})`);
    try {
      await j.fn();
      markRan(j.name, now);
      ran.push(j.name);
      console.log(`[catch-up] ${j.name} done`);
    } catch (e: any) {
      console.error(`[catch-up] ${j.name} failed:`, e?.message ?? e);
    } finally {
      running.delete(j.name);
    }
  }
  return ran;
}
