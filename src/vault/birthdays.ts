import matter from 'gray-matter';
import { today } from '../config.js';
import { exists, fmDate, listNotes, readNote, writeNote } from './vault.js';
import { calendarBirthdays, googleConfigured } from '../integrations/google.js';

export interface Birthday { name: string; note: string; month: number; day: number; year?: number; relation?: string }

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Accepts 1990-03-14, 03-14, 14/03/1990 (day first), "14 March", "March 14 1990". */
export function parseBirthday(input: string): { month: number; day: number; year?: number } {
  const s = input.trim().toLowerCase();
  let m: RegExpMatchArray | null;
  let month = 0, day = 0, year: number | undefined;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [year, month, day] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})-(\d{1,2})$/))) [month, day] = [+m[1], +m[2]];
  else if ((m = s.match(/^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}))?$/))) [day, month, year] = [+m[1], +m[2], m[3] ? +m[3] : undefined];
  else {
    const mi = MONTHS.findIndex(x => s.includes(x));
    const nums = s.match(/\d+/g)?.map(Number) ?? [];
    if (mi >= 0) {
      month = mi + 1;
      day = nums.find(n => n >= 1 && n <= 31) ?? 0;
      year = nums.find(n => n > 1900);
    }
  }
  const probe = new Date(Date.UTC(2024, month - 1, day)); // 2024 is a leap year, so 29 Feb is valid
  if (!month || !day || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    throw new Error(`Couldn't read "${input}" as a birthday. Use e.g. 1990-03-14 or 14 March.`);
  }
  return { month, day, year };
}

const pad = (n: number) => String(n).padStart(2, '0');
const fmtBirthday = (b: { month: number; day: number; year?: number }) =>
  b.year ? `${b.year}-${pad(b.month)}-${pad(b.day)}` : `${pad(b.month)}-${pad(b.day)}`;

/** Set a frontmatter key on note text, without reformatting the other keys. */
function setFm(text: string, key: string, value: string): string {
  const line = `${key}: ${value}`;
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return `---\n${line}\n---\n${text}`;
  const body = fm[1];
  const re = new RegExp(`^${key}:.*$`, 'm');
  const next = re.test(body) ? body.replace(re, line) : `${body}\n${line}`;
  return text.replace(fm[0], `---\n${next}\n---`);
}

export const personPath = (name: string) =>
  `People/${name.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim()}`;

/** Record a birthday in People/<Name>.md, creating the person note if needed. */
export async function setBirthday(name: string, date: string, relation?: string) {
  const b = parseBirthday(date);
  const rel = personPath(name);
  let text = (await exists(rel)) ? await readNote(rel)
    : `---\ntype: person\nrole:\n---\n# ${name.trim()}\n\n## Interactions\n`;
  text = setFm(text, 'birthday', `"${fmtBirthday(b)}"`);
  if (relation) text = setFm(text, 'relation', JSON.stringify(relation));
  const saved = await writeNote(rel, text);
  return { saved, ...b };
}

export async function markCalendarEvent(name: string, eventId: string) {
  const rel = personPath(name);
  await writeNote(rel, setFm(await readNote(rel), 'birthday_event', `"${eventId}"`));
}

export async function listBirthdays(): Promise<Birthday[]> {
  const out: Birthday[] = [];
  for (const rel of await listNotes('People')) {
    try {
      const { data } = matter(await readNote(rel));
      if (!data.birthday) continue;
      const raw = data.birthday instanceof Date ? fmDate(data.birthday) : String(data.birthday);
      const b = parseBirthday(raw);
      out.push({ name: rel.replace(/^People\//, '').replace(/\.md$/, ''), note: rel, ...b,
        relation: data.relation ? String(data.relation) : undefined });
    } catch { /* skip notes with unreadable birthdays */ }
  }
  return out;
}

/** Days from `from` (YYYY-MM-DD) to the next occurrence. 29 Feb falls on 28 Feb in other years. */
export function daysUntil(b: { month: number; day: number }, from = today()) {
  const [y, m, d] = from.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d);
  const on = (yr: number) => {
    const leap = (yr % 4 === 0 && yr % 100 !== 0) || yr % 400 === 0;
    const day = b.month === 2 && b.day === 29 && !leap ? 28 : b.day;
    return Date.UTC(yr, b.month - 1, day);
  };
  let next = on(y);
  if (next < start) next = on(y + 1);
  return Math.round((next - start) / 86_400_000);
}

export async function upcomingBirthdays(withinDays = 30) {
  const from = today();
  const [y] = from.split('-').map(Number);
  return (await listBirthdays())
    .map(b => {
      const inDays = daysUntil(b, from);
      const turningYear = y + (b.month * 100 + b.day < Number(from.slice(5, 7)) * 100 + Number(from.slice(8, 10)) ? 1 : 0);
      return { ...b, inDays, turning: b.year ? turningYear - b.year : undefined };
    })
    .filter(b => b.inDays <= withinDays)
    .sort((a, b) => a.inDays - b.inDays);
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const birthdayLabel = (b: { month: number; day: number }) => `${b.day} ${MONTH_NAMES[b.month - 1]}`;

export interface UpcomingBirthday {
  name: string; month: number; day: number; year?: number; relation?: string;
  inDays: number; turning?: number; source: 'vault' | 'calendar' | 'vault+calendar'; note?: string;
}

const norm = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const sameName = (a: string, b: string) => {
  const x = norm(a), y = norm(b);
  return x === y || x.split(' ')[0] === y || y.split(' ')[0] === x; // "Amina" matches "Amina Wanjiru"
};

/**
 * Upcoming birthdays from People notes AND Google Calendar, merged by name.
 * The vault entry wins (it has relation and birth year); calendar fills the gaps.
 */
export async function allUpcomingBirthdays(withinDays = 30): Promise<{ birthdays: UpcomingBirthday[]; calendarError?: string }> {
  const fromVault: UpcomingBirthday[] = (await upcomingBirthdays(withinDays)).map(b => ({ ...b, source: 'vault' as const }));
  let calendarError: string | undefined;
  let fromCal: UpcomingBirthday[] = [];
  if (googleConfigured()) {
    try {
      const t = today();
      fromCal = (await calendarBirthdays(withinDays)).map(c => {
        const [, m, d] = c.date.split('-').map(Number);
        return { name: c.name, month: m, day: d, inDays: daysUntil({ month: m, day: d }, t), source: 'calendar' as const };
      }).filter(b => b.inDays <= withinDays);
    } catch (e: any) { calendarError = String(e?.message ?? e); }
  }
  const out = [...fromVault];
  for (const c of fromCal) {
    const v = out.find(b => sameName(b.name, c.name) && b.month === c.month && b.day === c.day);
    if (v) v.source = 'vault+calendar';
    else if (!out.some(b => b.source === 'calendar' && sameName(b.name, c.name) && b.inDays === c.inDays)) out.push(c);
  }
  out.sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name));
  return { birthdays: out, calendarError };
}

/**
 * Copy birthdays from Google Calendar into People notes.
 * - No note for that person: create People/<Name>.md with the birthday.
 * - Note exists without a birthday: add it.
 * - Note already has a different birthday: leave it alone and report it.
 * Matches by full name, or by first name when exactly one note has that first name.
 */
export async function syncCalendarBirthdays() {
  const result = { created: [] as string[], updated: [] as string[], conflicts: [] as string[], skipped: 0 };
  if (!googleConfigured()) return result;
  const cal = await calendarBirthdays(366);
  const people = (await listNotes('People')).map(rel => rel.replace(/^People\//, '').replace(/\.md$/, ''));
  const known = await listBirthdays();
  const pad = (n: number) => String(n).padStart(2, '0');
  const done = new Set<string>();
  for (const c of cal) {
    const name = c.name.replace(/\s+/g, ' ').trim();
    if (!name || done.has(norm(name))) continue;
    done.add(norm(name));
    const [, m, d] = c.date.split('-').map(Number);
    const exact = people.find(p => norm(p) === norm(name));
    const byFirst = people.filter(p => norm(p).split(' ')[0] === norm(name).split(' ')[0]);
    const match = exact ?? (byFirst.length === 1 && !norm(name).includes(' ') ? byFirst[0] : undefined);
    const has = match ? known.find(k => k.name === match) : undefined;
    if (has) {
      if (has.month === m && has.day === d) result.skipped++;
      else result.conflicts.push(`${match}: vault says ${birthdayLabel(has)}, calendar says ${birthdayLabel({ month: m, day: d })}`);
      continue;
    }
    const target = match ?? name;
    const rel = personPath(target);
    const isNew = !(await exists(rel));
    let text = isNew
      ? `---\ntype: person\nrole:\n---\n# ${target}\n\nAdded from Google Calendar birthdays.\n\n## Interactions\n`
      : await readNote(rel);
    text = setFm(text, 'birthday', `"${pad(m)}-${pad(d)}"`);
    text = setFm(text, 'birthday_source', 'google-calendar');
    text = setFm(text, 'birthday_event', `"${c.eventId}"`);
    await writeNote(rel, text);
    (isNew ? result.created : result.updated).push(target);
  }
  return result;
}
