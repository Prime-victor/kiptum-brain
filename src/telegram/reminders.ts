import { InlineKeyboard } from 'grammy';
import { config } from '../config.js';
import { getBot } from './send.js';
import { deliverDue, type Reminder, whenLabel } from '../vault/reminders.js';

export const reminderButtons = (id: string) => new InlineKeyboard()
  .text('✅ Done', `rd:${id}`)
  .text('⏰ 15 min', `rs:${id}:15`)
  .text('⏰ 1 hour', `rs:${id}:60`)
  .text('📅 Tomorrow', `rs:${id}:1440`);

async function sendReminder(r: Reminder, lateBy: number) {
  const late = lateBy > 10 * 60_000 ? `\n(was due ${whenLabel(r.due)})` : '';
  const text = `⏰ Reminder: ${r.text}${late}`;
  if (!config.telegramChatId) { console.log(`[reminder] ${text}`); return; }
  await getBot().api.sendMessage(config.telegramChatId, text, { reply_markup: reminderButtons(r.id) });
}

let running = false;
/** Called every minute by the scheduler. Skips a tick if the last one is still sending. */
export async function deliverReminders() {
  if (running) return;
  running = true;
  try {
    const sent = await deliverDue(sendReminder);
    if (sent.length) console.log(`[reminders] sent ${sent.length}`);
  } finally { running = false; }
}
