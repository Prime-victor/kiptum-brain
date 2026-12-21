import fs from 'node:fs';
import { google } from 'googleapis';
import { config } from '../config.js';

export const GOOGLE_SCOPES = [
  // Read-only Gmail: Google itself refuses any attempt to send. Drafts are written to the vault instead.
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.events',
];

export function loadClientSecrets() {
  const raw = JSON.parse(fs.readFileSync(config.googleCredentialsPath, 'utf8'));
  const c = raw.installed ?? raw.web;
  if (!c) throw new Error('Google credentials JSON must be an OAuth "Desktop app" client');
  return { clientId: c.client_id as string, clientSecret: c.client_secret as string };
}

export function googleConfigured(): boolean {
  return fs.existsSync(config.googleCredentialsPath) && fs.existsSync(config.googleTokenPath);
}

let cached: InstanceType<typeof google.auth.OAuth2> | undefined;
function auth() {
  if (cached) return cached;
  if (!googleConfigured()) throw new Error('Google is not connected yet. Run `npm run auth:google`.');
  const { clientId, clientSecret } = loadClientSecrets();
  const client = new google.auth.OAuth2(clientId, clientSecret);
  client.setCredentials(JSON.parse(fs.readFileSync(config.googleTokenPath, 'utf8')));
  // persist refreshed tokens
  client.on('tokens', t => {
    const prev = JSON.parse(fs.readFileSync(config.googleTokenPath, 'utf8'));
    fs.writeFileSync(config.googleTokenPath, JSON.stringify({ ...prev, ...t }, null, 2));
  });
  return (cached = client);
}

// ── Gmail ──────────────────────────────────────────────────────────────────
export interface EmailSummary { id: string; from: string; subject: string; date: string; snippet: string; labels: string[] }

export async function searchEmail(query: string, max = 15): Promise<EmailSummary[]> {
  const gmail = google.gmail({ version: 'v1', auth: auth() });
  const list = await gmail.users.messages.list({ userId: 'me', q: query, maxResults: max });
  const ids = list.data.messages ?? [];
  return Promise.all(ids.map(async ({ id }) => {
    const m = await gmail.users.messages.get({
      userId: 'me', id: id!, format: 'metadata', metadataHeaders: ['From', 'Subject', 'Date'],
    });
    const h = (n: string) => m.data.payload?.headers?.find(x => x.name === n)?.value ?? '';
    return { id: id!, from: h('From'), subject: h('Subject'), date: h('Date'), snippet: m.data.snippet ?? '', labels: m.data.labelIds ?? [] };
  }));
}

/** Unread, non-promo inbox mail from the last N hours. */
export const importantEmail = (hours = 24) =>
  searchEmail(`in:inbox is:unread newer_than:${Math.max(1, Math.ceil(hours / 24))}d -category:promotions -category:social -category:forums`, 20);

export async function readEmail(id: string): Promise<{ subject: string; from: string; body: string }> {
  const gmail = google.gmail({ version: 'v1', auth: auth() });
  const m = await gmail.users.messages.get({ userId: 'me', id, format: 'full' });
  const h = (n: string) => m.data.payload?.headers?.find(x => x.name === n)?.value ?? '';
  const parts: string[] = [];
  const walk = (p: any) => {
    if (p?.mimeType === 'text/plain' && p.body?.data) parts.push(Buffer.from(p.body.data, 'base64url').toString('utf8'));
    (p?.parts ?? []).forEach(walk);
  };
  walk(m.data.payload);
  const body = (parts.join('\n') || m.data.snippet || '').slice(0, 8000);
  return { subject: h('Subject'), from: h('From'), body };
}

// ── Calendar ───────────────────────────────────────────────────────────────
export interface CalEvent { id: string; title: string; start: string; end: string; location?: string; attendees: string[] }

export async function listEvents(fromISO: string, toISO: string): Promise<CalEvent[]> {
  const cal = google.calendar({ version: 'v3', auth: auth() });
  const res = await cal.events.list({
    calendarId: 'primary', timeMin: fromISO, timeMax: toISO, singleEvents: true, orderBy: 'startTime', maxResults: 50,
  });
  return (res.data.items ?? []).map(e => ({
    id: e.id!, title: e.summary ?? '(no title)',
    start: e.start?.dateTime ?? e.start?.date ?? '', end: e.end?.dateTime ?? e.end?.date ?? '',
    location: e.location ?? undefined,
    attendees: (e.attendees ?? []).map(a => a.displayName ?? a.email ?? '').filter(Boolean),
  }));
}

/** Events for a calendar day (YYYY-MM-DD) in the configured timezone. */
export function eventsOnDay(date: string) {
  // Africa/Nairobi is fixed UTC+3; for other zones this is still a good-enough window.
  const offset = tzOffset(date);
  return listEvents(`${date}T00:00:00${offset}`, `${date}T23:59:59${offset}`);
}

function tzOffset(date: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: config.timezone, timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${date}T12:00:00Z`));
  const v = parts.find(p => p.type === 'timeZoneName')?.value ?? 'GMT';
  return v === 'GMT' ? 'Z' : v.replace('GMT', '');
}

export async function createEvent(title: string, startISO: string, endISO: string, description?: string) {
  const cal = google.calendar({ version: 'v3', auth: auth() });
  const res = await cal.events.insert({
    calendarId: 'primary',
    requestBody: {
      summary: title, description,
      start: { dateTime: startISO, timeZone: config.timezone },
      end: { dateTime: endISO, timeZone: config.timezone },
      reminders: { useDefault: true },
    },
  });
  return { id: res.data.id, link: res.data.htmlLink };
}

/** A yearly all-day birthday event, with a reminder at 9am the day before. */
export async function createBirthdayEvent(name: string, month: number, day: number, year?: number) {
  const cal = google.calendar({ version: 'v3', auth: auth() });
  const pad = (n: number) => String(n).padStart(2, '0');
  const thisYear = Number(new Date().toISOString().slice(0, 4));
  const startYear = month === 2 && day === 29 ? 2024 : thisYear; // a leap year so 29 Feb exists
  const start = `${startYear}-${pad(month)}-${pad(day)}`;
  const endDate = new Date(Date.UTC(startYear, month - 1, day + 1));
  const end = endDate.toISOString().slice(0, 10);
  const res = await cal.events.insert({
    calendarId: 'primary',
    requestBody: {
      summary: `🎂 ${name}'s birthday`,
      description: year ? `Born ${year}. Added by Kiptum Brain.` : 'Added by Kiptum Brain.',
      start: { date: start }, end: { date: end },
      recurrence: [month === 2 && day === 29 ? 'RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1' : 'RRULE:FREQ=YEARLY'],
      transparency: 'transparent',
      reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 15 * 60 }] },
    },
  });
  return { id: res.data.id!, link: res.data.htmlLink };
}

export interface CalBirthday { name: string; date: string; source: 'calendar'; eventId: string }

/** "Amina's Birthday's birthday" -> "Amina"; "🎂 Mary's birthday" -> "Mary"; "Birthday: John" -> "John". */
export function nameFromBirthdayTitle(title: string): string {
  let s = title.replace(/🎂|🎉|🎈/g, ' ').trim();
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(/['’]s\s+(birthday|bday|b-day)\s*$/i, '')
      .replace(/\s+(birthday|bday|b-day)\s*$/i, '')
      .replace(/^(birthday|bday|b-day)\s*[:\-–]?\s*(of\s+)?/i, '')
      .replace(/['’]s?$/i, '') // leftover possessive: "Amina's" -> "Amina"
      .trim();
  }
  return s || title.trim();
}

/**
 * Birthdays in Google Calendar between today and `days` ahead: Google's own birthday
 * events (from contacts) plus any event whose title says birthday.
 */
export async function calendarBirthdays(days = 30): Promise<CalBirthday[]> {
  const cal = google.calendar({ version: 'v3', auth: auth() });
  const now = new Date();
  const timeMin = new Date(now.getTime() - 24 * 3600_000).toISOString(); // include today in any timezone
  const timeMax = new Date(now.getTime() + (days + 1) * 24 * 3600_000).toISOString();
  const seen = new Map<string, CalBirthday>();
  const add = (e: any) => {
    const date = e.start?.date ?? e.start?.dateTime?.slice(0, 10);
    if (!date || !e.summary) return;
    if (e.birthdayProperties?.type === 'self') return; // the owner's own birthday, not a contact
    const name = nameFromBirthdayTitle(e.summary);
    // Skip titles that don't name anyone ("Birthday", "Happy birthday!", "Birthday party")
    if (!name || /birthday|bday|b-day|^happy\b|party|celebration/i.test(name) || name.length > 60) return;
    const key = `${name.toLowerCase()}|${date}`;
    if (!seen.has(key)) seen.set(key, { name, date, source: 'calendar', eventId: e.id });
  };
  const base = { calendarId: 'primary', timeMin, timeMax, singleEvents: true, orderBy: 'startTime' as const, maxResults: 250 };
  const [typed, titled] = await Promise.all([
    cal.events.list({ ...base, eventTypes: ['birthday'] }).catch(() => undefined),
    cal.events.list({ ...base, q: 'birthday' }).catch(() => undefined),
  ]);
  (typed?.data.items ?? []).forEach(add);
  (titled?.data.items ?? []).filter(e => /birthday|bday|b-day/i.test(e.summary ?? '')).forEach(add);
  return [...seen.values()];
}
