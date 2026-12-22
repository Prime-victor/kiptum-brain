import { InlineKeyboard } from 'grammy';
import { config } from '../config.js';
import { getBot, notify } from '../telegram/send.js';
import type { Lead, ScanResult } from './scout.js';

export function leadMessage(l: Lead): string {
  const s = l.score;
  return [
    `💼 ${l.job.title}`,
    `🏢 ${l.job.company}${l.target ? '  🎯 target company' : ''}`,
    `📍 ${l.job.location || 'location not stated'}${s.eligibleFromKenya === 'unclear' ? ' (check if Kenya is OK)' : ''}`,
    `💰 ${s.salaryNote}`,
    `🎯 Fit ${s.fit}/100: ${s.why}`,
    s.gaps ? `⚠️ ${s.gaps}` : '',
    `via ${l.job.source}`,
  ].filter(Boolean).join('\n');
}

export const leadButtons = (l: { key: string; url: string }) => {
  const kb = new InlineKeyboard();
  if (/^https?:\/\//.test(l.url)) kb.url('🔗 Open & apply', l.url).row();
  return kb.text('✅ Applied', `ja:${l.key}`).text('🙈 Skip', `js:${l.key}`);
};

export async function sendScanResults(r: ScanResult, quietIfNone = true) {
  if (!r.leads.length) {
    if (!quietIfNone) await notify(`🔎 Job scan: checked ${r.fetched} listings, scored ${r.scored}. No new matches this time.${r.errors.length ? `\nIssues: ${r.errors.join('; ')}` : ''}`);
    return;
  }
  await notify(`🔎 ${r.leads.length} new job match${r.leads.length > 1 ? 'es' : ''} worth applying to (from ${r.fetched} listings):`);
  for (const l of r.leads) {
    const text = leadMessage(l);
    if (!config.telegramChatId) { console.log(text, '\n', l.job.url); continue; }
    await getBot().api.sendMessage(config.telegramChatId, text, { reply_markup: leadButtons({ key: l.key, url: l.job.url }) });
  }
}
