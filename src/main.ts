import './log-redact.js'; // first: scrub tokens from everything printed
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { startBot } from './telegram/bot.js';
import { startScheduler } from './jobs/scheduler.js';
import { googleConfigured } from './integrations/google.js';
import { githubConfigured } from './integrations/github.js';
import { spotifyConfigured } from './integrations/spotify.js';
import { clickupConfigured } from './integrations/clickup.js';
import { granolaConfigured } from './integrations/granola.js';
import { providerKeyName, providerKeySet } from './llm.js';
import { syncCalendarBirthdays } from './vault/birthdays.js';

const missing: string[] = [];
if (!providerKeySet()) missing.push(providerKeyName());
if (!config.telegramToken) missing.push('TELEGRAM_BOT_TOKEN');
if (missing.length) {
  console.error(`Missing in .env: ${missing.join(', ')}. Copy .env.example to .env and fill them in.`);
  process.exit(1);
}

// First run: start the vault from vault-template/ (folders, templates, About Me, job profile).
if (!fs.existsSync(config.vaultDir) || fs.readdirSync(config.vaultDir).length === 0) {
  fs.cpSync(path.resolve('vault-template'), config.vaultDir, { recursive: true });
  console.log(`📁 Created a new vault at ${config.vaultDir} from vault-template/. Fill in "About Me.md".`);
}

// A dropped connection shouldn't take the bot down; log it and carry on.
process.on('unhandledRejection', e => console.error('[process] unhandled rejection:', e));
process.on('uncaughtException', e => { console.error('[process] crash:', e); process.exit(1); }); // the start script restarts it

console.log(`🧠 Kiptum Brain starting (${new Date().toISOString()})`);
console.log(`   vault:    ${config.vaultDir}`);
console.log(`   models:   ${config.provider} · chat ${config.model} · job scorer ${config.scorerModel}`);
console.log(`   google:   ${googleConfigured() ? 'connected' : 'not connected (npm run auth:google)'}`);
console.log(`   github:   ${githubConfigured() ? 'connected' : 'not connected (GITHUB_TOKEN)'}`);
console.log(`   clickup:  ${clickupConfigured() ? 'connected' : 'not connected (CLICKUP_API_TOKEN)'}`);
console.log(`   granola:  ${granolaConfigured() ? 'connected' : 'not connected (npm run auth:granola)'}`);
console.log(`   spotify:  ${spotifyConfigured() ? 'connected' : 'not connected (SPOTIFY_CLIENT_ID + npm run auth:spotify)'}`);
console.log(`   telegram: ${config.telegramChatId ? 'locked to chat ' + config.telegramChatId : 'send /start to the bot to get your chat id'}`);

startBot();
startScheduler();

// Copy Google Calendar birthdays into People notes at startup (also runs daily with the birthday reminder).
if (googleConfigured()) {
  syncCalendarBirthdays()
    .then(r => console.log(`[birthdays] calendar sync: ${r.created.length} new people, ${r.updated.length} updated, ${r.skipped} already in vault, ${r.conflicts.length} date conflicts`))
    .catch(e => console.error('[birthdays] calendar sync failed:', e.message));
}
