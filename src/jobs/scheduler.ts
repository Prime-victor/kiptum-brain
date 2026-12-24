import cron from 'node-cron';
import { config } from '../config.js';
import { birthdayReminder, eveningWrap, listeningLog, morningBrief, paydayReminder, weeklyReview } from './jobs.js';
import { collectPlays, spotifyConfigured } from '../integrations/spotify.js';
import { backupVault } from './vault-backup.js';
import { granolaConfigured } from '../integrations/granola.js';
import { syncGranolaMeetings } from '../vault/meetings.js';
import { notify } from '../telegram/send.js';
import { scanJobs } from '../jobs-scout/scout.js';
import { sendScanResults } from '../jobs-scout/notify.js';
import { deliverReminders } from '../telegram/reminders.js';
import { followupNudge } from './followup-nudge.js';
import { catchUp, markRan, running, type CatchUpJob } from './catch-up.js';

/** `track`: record the success so the catch-up knows this slot was not missed. */
function run(name: string, fn: () => Promise<unknown>, track = false) {
  return async () => {
    console.log(`[job] ${name} starting`);
    if (track) running.add(name);
    try { await fn(); if (track) markRan(name); console.log(`[job] ${name} done`); }
    catch (e: any) { console.error(`[job] ${name} failed:`, e?.message ?? e); }
    finally { if (track) running.delete(name); }
  };
}

export function startScheduler() {
  const tz = { timezone: config.timezone };
  cron.schedule(config.briefCron, run('morning brief', morningBrief, true), tz);
  cron.schedule(config.wrapCron, run('evening wrap', eveningWrap, true), tz);
  cron.schedule(config.reviewCron, run('weekly review', weeklyReview), tz);
  cron.schedule(config.jobsCron, run('job scan', async () => sendScanResults(await scanJobs())), tz);
  cron.schedule(`0 9 ${config.paydayDay} * *`, run('payday reminder', paydayReminder), tz);
  // Telegram reminders: checked every minute; missed ones (PC was off) go out on the next tick.
  cron.schedule('* * * * *', () => { deliverReminders().catch(e => console.error('[reminders] failed:', e?.message ?? e)); }, tz);
  cron.schedule(config.followupNudgeCron, run('follow-up nudge', () => followupNudge()), tz);
  cron.schedule(config.birthdayCron, run('birthday reminder', () => birthdayReminder()), tz);
  // Spotify only remembers the last 50 plays, so collect often; write the day's listening at 23:55.
  cron.schedule(config.spotifyCron, async () => {
    if (!spotifyConfigured()) return;
    try { await collectPlays(); } catch (e: any) { console.error('[spotify] collect failed:', e?.message ?? e); }
  }, tz);
  cron.schedule('55 23 * * *', run('listening log', () => listeningLog()), tz);
  // Granola meetings -> Meetings/ notes. Hourly in waking hours (the free plan's API limits are tight).
  cron.schedule(config.granolaCron, async () => {
    if (!granolaConfigured()) return;
    try {
      const r = await syncGranolaMeetings();
      if (r.created.length || r.updated.length) console.log(`[granola] ${r.created.length} new, ${r.updated.length} updated meeting notes`);
    } catch (e: any) { console.error('[granola] sync failed:', e?.message ?? e); }
  }, tz);
  // 23:59: commit + push the vault to its private GitHub repo. Only messages the owner if it fails.
  const backup = async () => {
    const r = await backupVault();
    console.log(`[backup] vault: ${r.changed} changed, ${r.pushed ? 'pushed' : 'nothing to push'}${r.message ? ` (${r.message})` : ''}`);
  };
  cron.schedule(config.vaultBackupCron, async () => {
    running.add('vault backup');
    try {
      await backup();
      markRan('vault backup');
    } catch (e: any) {
      console.error('[backup] vault backup failed:', e?.message ?? e);
      await notify(`⚠️ Tonight's vault backup to GitHub failed: ${String(e?.message ?? e).slice(0, 300)}\nIt will retry tomorrow night.`).catch(() => {});
    } finally { running.delete('vault backup'); }
  }, tz);

  // Catch-up: the PC sleeps, and node-cron skips what it missed. Every 5 minutes (and soon after start),
  // run a missed brief / wrap / backup once, if it's still worth it. Each runs at most 3 times per missed slot.
  const missed: CatchUpJob[] = [
    { name: 'morning brief', cron: config.briefCron, windowHours: 6, fn: morningBrief },
    { name: 'evening wrap', cron: config.wrapCron, windowHours: 3, fn: eveningWrap },
    { name: 'vault backup', cron: config.vaultBackupCron, windowHours: 23, fn: backup },
  ];
  const check = () => { catchUp(missed).catch(e => console.error('[catch-up] failed:', e?.message ?? e)); };
  setTimeout(check, 90_000); // after start, give the network a moment
  cron.schedule('*/5 * * * *', check, tz);

  console.log(`[scheduler] brief "${config.briefCron}", wrap "${config.wrapCron}", review "${config.reviewCron}", jobs "${config.jobsCron}", payday day ${config.paydayDay}, birthdays "${config.birthdayCron}", follow-up nudge "${config.followupNudgeCron}", granola "${config.granolaCron}", vault backup "${config.vaultBackupCron}" (${config.timezone})`);
}
