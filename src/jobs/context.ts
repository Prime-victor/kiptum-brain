import { today } from '../config.js';
import { eventsOnDay, googleConfigured, importantEmail } from '../integrations/google.js';
import { githubActivity, githubConfigured, githubInbox } from '../integrations/github.js';
import { formatSummary, savingsSummary } from '../vault/ledger.js';
import { allUpcomingBirthdays } from '../vault/birthdays.js';
import { briefTasks, clickupConfigured } from '../integrations/clickup.js';
import { collectPlays, listeningSummary, spotifyConfigured } from '../integrations/spotify.js';
import { openFollowups, readNote, listNotes } from '../vault/vault.js';
import { granolaConfigured } from '../integrations/granola.js';
import { meetingsOn, syncGranolaMeetings } from '../vault/meetings.js';
import { remindersOn, whenLabel } from '../vault/reminders.js';
import { formatSpending, spendingSummary, spentOn } from '../vault/spending.js';

async function safe<T>(label: string, fn: () => Promise<T>): Promise<string> {
  try { return `### ${label}\n${JSON.stringify(await fn(), null, 1)}`; }
  catch (e: any) { return `### ${label}\n(unavailable: ${e?.message ?? e})`; }
}

const daysAgo = (date: string, since: string) =>
  since ? Math.round((Date.parse(date) - Date.parse(since)) / 86_400_000) : undefined;

export async function followupsBlock() {
  return safe('Open follow-ups', async () =>
    (await openFollowups()).map(f => ({ ...f, daysWaiting: daysAgo(today(), f.since) })));
}

export async function morningContext(): Promise<string> {
  const d = today();
  const parts = await Promise.all([
    googleConfigured() ? safe("Today's calendar", () => eventsOnDay(d)) : '### Calendar\n(not connected)',
    googleConfigured() ? safe('Unread important email (24h)', () => importantEmail(24)) : '### Email\n(not connected)',
    githubConfigured() ? safe('GitHub needing attention', githubInbox) : '### GitHub\n(not connected)',
    clickupConfigured() ? safe('ClickUp: overdue, due today, in progress', () => briefTasks(d)) : '### ClickUp\n(not connected)',
    safe("Today's reminders", async () => remindersOn(d).map(r => `${whenLabel(r.due)}: ${r.text}`)),
    followupsBlock(),
    safe('Birthdays in the next 7 days (vault + calendar)', () => allUpcomingBirthdays(7)),
    safe('Savings this month', async () => formatSummary(await savingsSummary())),
    safe("Yesterday's daily note", () => readNote(`Daily/${today(-1)}.md`)),
  ]);
  return parts.join('\n\n');
}

export async function eveningContext(): Promise<string> {
  const parts = await Promise.all([
    safe("Today's daily note", () => readNote(`Daily/${today()}.md`)),
    githubConfigured() ? safe('GitHub activity today', () => githubActivity(`${today()}T00:00:00Z`)) : '### GitHub\n(not connected)',
    googleConfigured() ? safe("Tomorrow's calendar", () => eventsOnDay(today(1))) : '### Calendar\n(not connected)',
    safe('Spending today', () => spentOn(today())),
    safe("Tomorrow's reminders", async () => remindersOn(today(1)).map(r => `${whenLabel(r.due)}: ${r.text}`)),
    clickupConfigured() ? safe('ClickUp: due tomorrow or overdue', () => briefTasks(today(1))) : '### ClickUp\n(not connected)',
    granolaConfigured() ? safe("Today's meetings (Granola) with action items", async () => {
      await syncGranolaMeetings().catch(() => null);
      return meetingsOn(today());
    }) : '### Meetings\n(Granola not connected)',
    followupsBlock(),
  ]);
  return parts.join('\n\n');
}

export async function weeklyContext(): Promise<string> {
  const week = Array.from({ length: 7 }, (_, i) => today(-i));
  const dailies = (await listNotes('Daily')).filter(n => week.some(d => n.includes(d)));
  const parts = await Promise.all([
    safe('Savings this month', async () => formatSummary(await savingsSummary())),
    safe('Spending this month vs budget', async () => formatSpending(await spendingSummary())),
    followupsBlock(),
    safe('Goals', async () => Promise.all((await listNotes('Goals')).map(async n => ({ note: n, text: (await readNote(n)).slice(0, 4000) })))),
    safe('Projects', async () => Promise.all((await listNotes('Projects')).map(async n => ({ note: n, text: (await readNote(n)).slice(0, 2500) })))),
    safe('Daily notes this week', async () => Promise.all(dailies.map(async n => ({ note: n, text: await readNote(n) })))),
    spotifyConfigured() ? safe('Spotify listening this week', async () => { await collectPlays().catch(() => 0); return listeningSummary(today(-6), today()); }) : '### Spotify\n(not connected)',
    githubConfigured() ? safe('GitHub activity this week', () => githubActivity(`${today(-7)}T00:00:00Z`)) : '### GitHub\n(not connected)',
    googleConfigured() ? safe('Calendar next 7 days', async () => {
      const days = await Promise.all(Array.from({ length: 7 }, (_, i) => eventsOnDay(today(i + 1))));
      return days.flat();
    }) : '### Calendar\n(not connected)',
  ]);
  return parts.join('\n\n');
}
