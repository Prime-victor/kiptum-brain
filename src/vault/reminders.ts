import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config.js';

/**
 * Telegram reminders ("remind me at 5pm to call Mum", "every weekday at 9 check the sacco app").
 * Kept in data/reminders.json, not the vault: they are short-lived machine state, like chat memory.
 * Works without Google; the scheduler checks every minute and pushes due ones to Telegram.
 */
export type Repeat = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
export const REPEATS: Repeat[] = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];

export interface Reminder {
  id: string;
  text: string;
  due: string;      // ISO instant (UTC)
  repeat: Repeat;
  created: string;  // ISO instant
  /** Monthly only: the day of month asked for, so "the 31st" comes back to the 31st after February. */
  day?: number;
  /** Failed sends in a row; after too many the reminder is parked instead of retried forever. */
  attempts?: number;
}

interface Store {
  active: Record<string, Reminder>;
  /** Recently fired reminders, so the Snooze button still works after a one-off has gone off. */
  fired: Record<string, Reminder>;
}

const file = () => path.join(config.dataDir, 'reminders.json');

function load(): Store {
  try {
    const s = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return { active: s.active ?? {}, fired: s.fired ?? {} };
  } catch { return { active: {}, fired: {} }; }
}

function save(s: Store) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const fired = Object.values(s.fired).sort((a, b) => b.due.localeCompare(a.due)).slice(0, 50);
  s.fired = Object.fromEntries(fired.map(r => [r.id, r]));
  const tmp = file() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1));
  fs.renameSync(tmp, file()); // atomic: a crash mid-write never leaves a half-written file
}

const newId = () => crypto.randomBytes(3).toString('hex');

/** Offset of `tz` from UTC at instant `ms`, in ms (positive east of UTC). */
function tzOffset(ms: number, tz: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * Parse a time from the model. "2027-01-05T17:00:00+03:00" and "...Z" are taken as given;
 * a bare local time like "2027-01-05T17:00" or "2027-01-05 17:00" is read in the configured timezone,
 * so a forgotten offset doesn't fire the reminder hours early or late.
 */
export function parseWhen(input: string, tz = config.timezone): number | undefined {
  const s = input.trim().replace(' ', 'T');
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const ms = Date.parse(s);
    return Number.isNaN(ms) ? undefined : ms;
  }
  const guess = Date.parse(s + 'Z');
  if (Number.isNaN(guess)) return undefined;
  const first = guess - tzOffset(guess, tz);
  return guess - tzOffset(first, tz); // second pass settles DST edges
}

/** Local calendar parts of an instant in the configured timezone. */
function localParts(ms: number, tz = config.timezone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute };
}

const pad = (n: number) => String(n).padStart(2, '0');
/** A local calendar date (overflow allowed, e.g. day 32) at h:mi in the configured timezone, as an instant. */
function fromLocal(y: number, mo: number, d: number, h: number, mi: number, tz = config.timezone): number {
  const n = new Date(Date.UTC(y, mo - 1, d));
  return parseWhen(`${n.getUTCFullYear()}-${pad(n.getUTCMonth() + 1)}-${pad(n.getUTCDate())}T${pad(h)}:${pad(mi)}`, tz)!;
}
const daysInMonth = (y: number, mo: number) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
const isWeekend = (y: number, mo: number, d: number) => [0, 6].includes(new Date(Date.UTC(y, mo - 1, d)).getUTCDay());

/** The local day of month of an instant, for Reminder.day. */
export const localDay = (ms: number) => localParts(ms).d;

/** Move an instant forward to the same local time on the next weekday, if it falls on a weekend. */
export function skipWeekend(ms: number): number {
  const p = localParts(ms);
  let d = p.d;
  while (isWeekend(p.y, p.mo, d)) d++;
  return d === p.d ? ms : fromLocal(p.y, p.mo, d, p.h, p.mi);
}

/**
 * The first occurrence of a repeating reminder strictly after `now`.
 * Steps by local calendar days in the configured timezone, so the clock time holds across DST changes,
 * and a monthly reminder keeps `day` (clamped to short months) instead of drifting to the 28th.
 */
export function nextOccurrence(dueMs: number, repeat: Repeat, now = Date.now(), day?: number, tz = config.timezone): number | undefined {
  if (repeat === 'none') return undefined;
  const p = localParts(dueMs, tz);
  let { y, mo, d } = p;
  const anchor = day ?? d;
  let t = dueMs;
  for (let i = 0; i < 5000 && t <= now; i++) {
    if (repeat === 'monthly') {
      mo += 1; if (mo > 12) { mo = 1; y += 1; }
      d = Math.min(anchor, daysInMonth(y, mo));
    } else {
      const n = new Date(Date.UTC(y, mo - 1, d + (repeat === 'weekly' ? 7 : 1)));
      y = n.getUTCFullYear(); mo = n.getUTCMonth() + 1; d = n.getUTCDate();
      if (repeat === 'weekdays') while (isWeekend(y, mo, d)) {
        const m = new Date(Date.UTC(y, mo - 1, d + 1));
        y = m.getUTCFullYear(); mo = m.getUTCMonth() + 1; d = m.getUTCDate();
      }
    }
    t = fromLocal(y, mo, d, p.h, p.mi, tz);
  }
  return t;
}

/** e.g. "Mon 5 Jan, 17:00" in the configured timezone. */
export function whenLabel(iso: string): string {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return `${date.replace(',', '')}, ${time}`;
}

const repeatLabel = (r: Repeat) => (r === 'none' ? '' : r === 'weekdays' ? ' (every weekday)' : ` (${r})`);
export const reminderLine = (r: Reminder) => `• ${whenLabel(r.due)}${repeatLabel(r.repeat)}: ${r.text} [${r.id}]`;

export function addReminder(text: string, when: string, repeat: Repeat = 'none', now = Date.now()): Reminder | { error: string } {
  const clean = text.trim();
  if (!clean) return { error: 'Reminder text is empty.' };
  if (clean.length > 3500) return { error: 'Reminder text is too long for Telegram; keep it under 3,500 characters.' };
  const ms = parseWhen(when);
  if (ms === undefined) return { error: `Couldn't read the time "${when}". Use ISO, e.g. 2027-01-05T17:00:00+03:00.` };
  let due = ms;
  // "Every weekday" never starts on a weekend, even when the first time is in the future.
  if (repeat === 'weekdays') due = skipWeekend(due);
  const day = repeat === 'monthly' ? localDay(ms) : undefined;
  if (due < now - 60_000) {
    // A repeating reminder whose first time is already past starts at the next occurrence.
    const next = nextOccurrence(due, repeat, now, day);
    if (next === undefined) return { error: `${whenLabel(new Date(ms).toISOString())} is in the past. Pick a future time.` };
    due = next;
  }
  const s = load();
  const r: Reminder = { id: newId(), text: clean, due: new Date(due).toISOString(), repeat, created: new Date(now).toISOString(), ...(day ? { day } : {}) };
  s.active[r.id] = r;
  save(s);
  return r;
}

export const listReminders = (): Reminder[] =>
  Object.values(load().active).sort((a, b) => a.due.localeCompare(b.due));

export function cancelReminder(id: string): Reminder | undefined {
  const s = load();
  const r = s.active[id];
  if (!r) return undefined;
  delete s.active[id];
  save(s);
  return r;
}

/** Snooze a reminder that just went off: a one-off copy `minutes` from now. Repeats keep their own schedule. */
export function snoozeReminder(id: string, minutes: number, now = Date.now()): Reminder | undefined {
  const s = load();
  const src = s.fired[id] ?? s.active[id];
  if (!src) return undefined;
  const r: Reminder = { id: newId(), text: src.text, due: new Date(now + minutes * 60_000).toISOString(), repeat: 'none', created: new Date(now).toISOString() };
  s.active[r.id] = r;
  save(s);
  return r;
}

/** Reminders due today (configured timezone), for the morning brief. */
export function remindersOn(date: string): Reminder[] {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone });
  return listReminders().filter(r => day.format(new Date(r.due)) === date);
}

/**
 * Send every due reminder with `send`, then move one-offs to `fired` and push repeats to their next time.
 * A reminder whose send fails stays due and is retried next minute. Ones missed while the PC was off
 * are sent late, marked with when they were due, and repeats skip ahead rather than firing once per missed day.
 */
const MAX_ATTEMPTS = 10;
/** Telegram errors that retrying won't fix: bad request (e.g. text too long), bot blocked, chat gone. */
const isPermanent = (e: any) => [400, 403].includes(e?.error_code ?? e?.status);

/** After a send that failed for good: park it in `fired` (one-off) or move a repeat to its next time. */
function retire(s: Store, r: Reminder, now: number) {
  s.fired[r.id] = r;
  const next = nextOccurrence(Date.parse(r.due), r.repeat, now, r.day);
  if (next === undefined) delete s.active[r.id];
  else s.active[r.id] = { ...r, attempts: 0, due: new Date(next).toISOString() };
}

export async function deliverDue(send: (r: Reminder, lateBy: number) => Promise<void>, now = Date.now()): Promise<Reminder[]> {
  const due = listReminders().filter(r => Date.parse(r.due) <= now);
  const sent: Reminder[] = [];
  for (const r of due) {
    try { await send(r, now - Date.parse(r.due)); } catch (e: any) {
      const s = load();
      const cur = s.active[r.id];
      if (!cur) continue; // cancelled meanwhile
      const attempts = (cur.attempts ?? 0) + 1;
      if (isPermanent(e) || attempts >= MAX_ATTEMPTS) {
        console.error(`[reminders] giving up on ${r.id} after ${attempts} attempt(s):`, e?.message ?? e);
        retire(s, cur, now);
      } else {
        if (attempts === 1) console.error(`[reminders] send failed for ${r.id}, will retry:`, e?.message ?? e);
        s.active[r.id] = { ...cur, attempts };
      }
      save(s);
      continue;
    }
    const s = load();
    if (!s.active[r.id]) continue; // cancelled meanwhile
    retire(s, { ...s.active[r.id], attempts: 0 }, now);
    save(s);
    sent.push(r);
  }
  return sent;
}
