import { Bot } from 'grammy';
import { config } from '../config.js';

let bot: Bot | undefined;
export const getBot = () => {
  if (!config.telegramToken) throw new Error('TELEGRAM_BOT_TOKEN is not set in .env');
  return (bot ??= new Bot(config.telegramToken));
};

/** Split long text on line boundaries to fit Telegram's 4096-char limit. */
export function chunk(text: string, size = 3900): string[] {
  const out: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    if ((cur + '\n' + line).length > size && cur) { out.push(cur); cur = ''; }
    cur = cur ? cur + '\n' + line : line;
    while (cur.length > size) { out.push(cur.slice(0, size)); cur = cur.slice(size); }
  }
  if (cur) out.push(cur);
  return out.length ? out : ['(empty)'];
}

/** Push a message to the owner's chat (used by scheduled jobs). */
export async function notify(text: string) {
  if (!config.telegramChatId) { console.log('[notify: no TELEGRAM_CHAT_ID]\n' + text); return; }
  for (const part of chunk(text)) await getBot().api.sendMessage(config.telegramChatId, part);
}
