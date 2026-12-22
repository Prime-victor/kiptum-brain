import 'dotenv/config';
import path from 'node:path';

const root = process.cwd();
const env = (k: string, d = '') => (process.env[k] ?? d).trim();

export const config = {
  /** Your first name: the bot calls you this. Everything else about you lives in the vault note "About Me.md". */
  ownerName: env('OWNER_NAME', 'me'),
  currency: env('CURRENCY', 'KSh'),
  /** Monthly savings plan, e.g. "sacco=4000; mmf=3000 money-market". Each entry: name=amount, then optional aliases. */
  savingsPlan: env('SAVINGS_PLAN'),
  /** Monthly spending budget per category, e.g. "food=15000 lunch groceries; transport=8000 fare matatu uber". */
  spendingBudget: env('SPENDING_BUDGET'),

  provider: env('LLM_PROVIDER', 'openrouter') as 'openrouter' | 'anthropic',
  model: env('MODEL', 'qwen/qwen4-max'),
  scorerModel: env('SCORER_MODEL', env('MODEL', 'qwen/qwen3.8-flash')),

  telegramToken: env('TELEGRAM_BOT_TOKEN'),
  telegramChatId: env('TELEGRAM_CHAT_ID'),

  googleCredentialsPath: path.resolve(root, env('GOOGLE_CREDENTIALS_PATH', './secrets/google-credentials.json')),
  googleTokenPath: path.resolve(root, env('GOOGLE_TOKEN_PATH', './secrets/google-token.json')),

  githubToken: env('GITHUB_TOKEN'),

  clickupToken: env('CLICKUP_API_TOKEN'),
  clickupTeamId: env('CLICKUP_TEAM_ID'),

  granolaCron: env('GRANOLA_CRON', '20 8-22 * * *'),
  granolaTokenPath: path.resolve(root, env('GRANOLA_TOKEN_PATH', './secrets/granola-oauth.json')),

  spotifyClientId: env('SPOTIFY_CLIENT_ID'),
  spotifyTokenPath: path.resolve(root, env('SPOTIFY_TOKEN_PATH', './secrets/spotify-token.json')),
  spotifyCron: env('SPOTIFY_CRON', '*/30 * * * *'),
  vaultBackupCron: env('VAULT_BACKUP_CRON', '59 23 * * *'),

  /** Speech-to-text for Telegram voice notes: any OpenAI-compatible /audio/transcriptions endpoint (Groq by default). */
  sttApiKey: (process.env.STT_API_KEY || process.env.GROQ_API_KEY || process.env.OPENAI_API_KEY || '').trim(), // || so an empty GROQ_API_KEY= falls through
  sttUrl: env('STT_URL', process.env.STT_API_KEY || process.env.GROQ_API_KEY || !process.env.OPENAI_API_KEY
    ? 'https://api.groq.com/openai/v1/audio/transcriptions' : 'https://api.openai.com/v1/audio/transcriptions'),
  sttModel: env('STT_MODEL', process.env.STT_API_KEY || process.env.GROQ_API_KEY || !process.env.OPENAI_API_KEY
    ? 'whisper-large-v3-turbo' : 'whisper-1'),

  /** Weekly nudge about follow-ups with no log entry for this many days. */
  followupStaleDays: Number(env('FOLLOWUP_STALE_DAYS', '7')),
  followupNudgeCron: env('FOLLOWUP_NUDGE_CRON', '0 9 * * 1'),

  timezone: env('TIMEZONE', 'Africa/Nairobi'),
  paydayDay: Number(env('PAYDAY_DAY', '28')),
  briefCron: env('BRIEF_CRON', '0 7 * * *'),
  wrapCron: env('WRAP_CRON', '0 21 * * *'),
  reviewCron: env('REVIEW_CRON', '0 18 * * 0'),
  jobsCron: env('JOBS_CRON', '30 8,17 * * *'),
  birthdayCron: process.env.BIRTHDAY_CRON?.trim() || '0 8 * * *',

  vaultDir: path.resolve(root, env('VAULT_DIR', './vault')),
  dataDir: path.resolve(root, env('DATA_DIR', './data')),
};

/** Today's date (YYYY-MM-DD) in the configured timezone. */
export function today(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(d);
}

/** Human-readable now, e.g. "Sunday, 20 December 2026, 17:42". */
export function nowLabel(): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: config.timezone, weekday: 'long', day: 'numeric', month: 'long',
    year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date());
}
