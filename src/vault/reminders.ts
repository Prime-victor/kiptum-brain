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

/** Weekday (0 = Sunday) of an instant in the configured timezone. */
function weekdayIn(ms: number, tz = config.timezone): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(new Date(ms));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
}

/** The first occurrence of a repeating reminder strictly after `now`. */
export function nextOccurrence(dueMs: number, repeat: Repeat, now = Date.now()): number | undefined {
  if (repeat === 'none') return undefined;
  const DAY = 86_400_000;
  let t = dueMs;
  for (let i = 0; i < 2000 && t <= now; i++) {
    if (repeat === 'monthly') {
      const d = new Date(t);
      const day = d.getUTCDate();
      d.setUTCDate(1);
      d.setUTCMonth(d.getUTCMonth() + 1);
      // keep "the 31st" as the last day in shorter months
      const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
      d.setUTCDate(Math.min(day, last));
      t = d.getTime();
    } else {
      t += repeat === 'weekly' ? 7 * DAY : DAY;
    }
  }
  if (repeat === 'weekdays') while ([0, 6].includes(weekdayIn(t))) t += DAY;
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
  const ms = parseWhen(when);
  if (ms === undefined) return { error: `Couldn't read the time "${when}". Use ISO, e.g. 2027-01-05T17:00:00+03:00.` };
  let due = ms;
  if (due < now - 60_000) {
    // A repeating reminder whose first time is already past starts at the next occurrence.
    const next = nextOccurrence(due, repeat, now);
    if (next === undefined) return { error: `${whenLabel(new Date(ms).toISOString())} is in the past. Pick a future time.` };
    due = next;
  }
  const s = load();
  const r: Reminder = { id: newId(), text: clean, due: new Date(due).toISOString(), repeat, created: new Date(now).toISOString() };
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
export async function deliverDue(send: (r: Reminder, lateBy: number) => Promise<void>, now = Date.now()): Promise<Reminder[]> {
  const due = listReminders().filter(r => Date.parse(r.due) <= now);
  const sent: Reminder[] = [];
  for (const r of due) {
    try { await send(r, now - Date.parse(r.due)); } catch (e: any) {
      console.error(`[reminders] send failed for ${r.id}:`, e?.message ?? e);
      continue;
    }
    const s = load();
    if (!s.active[r.id]) continue; // cancelled meanwhile
    s.fired[r.id] = r;
    const next = nextOccurrence(Date.parse(r.due), r.repeat, now);
    if (next === undefined) delete s.active[r.id];
    else s.active[r.id] = { ...r, due: new Date(next).toISOString() };
    save(s);
    sent.push(r);
  }
  return sent;
}
