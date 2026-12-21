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
