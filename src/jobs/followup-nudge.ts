import crypto from 'node:crypto';
import { InlineKeyboard } from 'grammy';
import { config, today } from '../config.js';
import { lastFollowupActivity, openFollowups } from '../vault/vault.js';
import { getBot, notify } from '../telegram/send.js';

/**
 * Weekly nudge: follow-ups with nothing logged for FOLLOWUP_STALE_DAYS days, each with buttons to close it,
 * mark it as still waiting (which resets the clock) or have the agent draft a polite chaser.
 */
export const followupKey = (note: string) => crypto.createHash('sha1').update(note).digest('hex').slice(0, 10);

export async function staleFollowups(minDays = config.followupStaleDays, date = today()) {
  const out = [];
  for (const f of await openFollowups()) {
    const last = await lastFollowupActivity(f.note, f.since, date);
    const lastMs = last ? Date.parse(last) : NaN; // unreadable "since" counts as never, not as fresh
    const quiet = Number.isNaN(lastMs) ? Infinity : Math.round((Date.parse(date) - lastMs) / 86_400_000);
    if (quiet >= minDays) out.push({ ...f, last, quietDays: quiet, key: followupKey(f.note) });
  }
  return out.sort((a, b) => b.quietDays - a.quietDays);
}

/** Look a follow-up up again from a button press (keys are hashes of the note path). */
export async function followupByKey(key: string) {
  return (await openFollowups()).find(f => followupKey(f.note) === key);
}

export const nudgeButtons = (key: string) => new InlineKeyboard()
  .text('✅ Done', `fd:${key}`)
  .text('⏳ Still waiting', `fw:${key}`)
  .row()
  .text('✍️ Draft a chaser', `fn:${key}`);

export async function followupNudge(quietIfNone = true): Promise<string> {
  const stale = await staleFollowups();
  if (!stale.length) {
    const text = `No follow-ups have been quiet for ${config.followupStaleDays}+ days. 👌`;
    if (!quietIfNone) await notify(text);
    return text;
  }
  const shown = stale.slice(0, 8);
  await notify(`🔔 ${stale.length} follow-up${stale.length > 1 ? 's have' : ' has'} gone quiet for ${config.followupStaleDays}+ days.` +
    (stale.length > shown.length ? ` Showing the ${shown.length} quietest.` : ''));
  for (const f of shown) {
    const text = `📌 ${f.title}\nWaiting on: ${f.waitingOn || '?'}\n${Number.isFinite(f.quietDays) ? `Nothing new for ${f.quietDays} days (last: ${f.last})` : `No dated activity yet${f.last ? ` (since: "${f.last}" is not a YYYY-MM-DD date)` : ''}`}`;
    if (!config.telegramChatId) { console.log(text); continue; }
    await getBot().api.sendMessage(config.telegramChatId, text, { reply_markup: nudgeButtons(f.key) });
  }
  return shown.map(f => `${f.title}: ${Number.isFinite(f.quietDays) ? `${f.quietDays}d` : 'no dated activity'}`).join('\n');
}
