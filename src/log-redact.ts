import 'dotenv/config';
import util from 'node:util';

/**
 * Keep secrets out of logs. Some libraries print request URLs in their errors (Telegram puts the
 * bot token in the URL), so every console line is scrubbed before it is written.
 * Import this first in main.ts.
 */
const SECRET_ENV = ['TELEGRAM_BOT_TOKEN', 'OPENROUTER_API_KEY', 'ANTHROPIC_API_KEY', 'GITHUB_TOKEN', 'CLICKUP_API_TOKEN', 'STT_API_KEY', 'GROQ_API_KEY', 'OPENAI_API_KEY'];
const secrets = SECRET_ENV.map(k => process.env[k]?.trim()).filter((v): v is string => Boolean(v && v.length >= 8));

export function redact(text: string): string {
  let out = text.replace(/bot\d{6,}:[\w-]{20,}/g, 'bot<redacted>');
  for (const s of secrets) out = out.split(s).join('<redacted>');
  return out;
}

for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  const original = console[level].bind(console);
  console[level] = (...args: unknown[]) => original(redact(util.format(...args)));
}
