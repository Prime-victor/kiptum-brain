<div align="center">

# 🧠 Kiptum Brain

**A personal chief of staff that runs on your own PC and talks to you on Telegram.**

It's a [Mastra](https://mastra.ai) agent that lives in an Obsidian vault and reads your Gmail, Google Calendar, GitHub, ClickUp, Granola meetings and Spotify. It sends you briefs, reminders and nudges, and keeps your notes in order.

![Node 20+](https://img.shields.io/badge/node-20%2B-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Mastra](https://img.shields.io/badge/agent-Mastra-7C3AED)
![Telegram](https://img.shields.io/badge/chat-Telegram-26A5E4?logo=telegram&logoColor=white)
![Obsidian](https://img.shields.io/badge/notes-Obsidian-483699?logo=obsidian&logoColor=white)

<img src="docs/architecture.svg" alt="Architecture: connectors feed a Mastra agent, which reads and writes an Obsidian vault and talks to you on Telegram. A scheduler runs briefs, reminders and nudges." width="100%">

</div>

## Contents
- [Features](#features)
- [Quick start](#quick-start)
- [Connectors](#connectors)
- [Using it](#using-it)
- [Running in the background](#running-in-the-background)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [Development](#development)
- [Privacy and safety](#privacy-and-safety)

## Features

| | What you get |
|---|---|
| 💬 **Chat** | Ask questions, tell it things to remember, forward messages. It files them in the vault with `[[wikilinks]]` |
| 🎙️ **Voice notes** | Talk instead of typing. It transcribes the note, shows you what it heard, then answers |
| ☀️ **Morning brief** (07:00) | Today's calendar and reminders, emails that need a reply, GitHub items, follow-ups to chase, one suggested focus |
| 🌙 **Evening wrap** (21:00) | What got done, spending today, tomorrow's first commitments and reminders, action items from today's meetings. Saved to `Daily/` |
| 📅 **Weekly review** (Sun 18:00) | Goals, projects, savings, spending against budget, stalled follow-ups. Saved to `Reviews/` |
| ⏰ **Reminders** | "Remind me at 5pm to call Mum", "every weekday at 9…", with Done and Snooze buttons |
| 📌 **Follow-up nudges** (Mon 09:00) | Follow-ups that have gone quiet, with buttons: Done, Still waiting, Draft a chaser |
| 💰 **Money** | Savings against a monthly plan, plus spending by category against a budget, with warnings at 80% and over |
| 💼 **Job scout** (08:30, 17:30) | Scores new roles against `Jobs/Profile.md` and your CV, then sends them with Open, Applied and Skip buttons |
| 🎂 **Birthdays** | From People notes and Google Calendar: a week ahead, the day before, and on the day |
| 📝 **Meetings** (hourly) | Granola meetings become `Meetings/` notes linked to People and Projects |
| 🎧 **Music** (nightly) | Spotify listening added to the daily note |

> **It never sends email.** Gmail access is read-only. Replies are saved as drafts in `Drafts/` for you to copy and send.

## Quick start

**You need:** Node 20 or later, a Telegram account, and an [OpenRouter](https://openrouter.ai) or Anthropic API key.

```bash
git clone https://github.com/Prime-victor/kiptum-brain.git
cd kiptum-brain
npm install
cp .env.example .env
```

1. **About you:** in `.env`, set `OWNER_NAME` to your first name. Set `SAVINGS_PLAN` and `SPENDING_BUDGET` if you want money tracking.
2. **Model:** create a key at openrouter.ai → Keys and set `OPENROUTER_API_KEY`.
   - Free models (ids ending in `:free`) work but can be busy; the app then falls back to other free models.
   - Choose models with `MODEL` and `SCORER_MODEL`.
   - To use Anthropic directly, set `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`.
3. **Telegram:**
   1. Message **@BotFather**, send `/newbot`, and put the token in `TELEGRAM_BOT_TOKEN`.
   2. Run `npm start` and send `/start` to your bot.
   3. Put the chat id it replies with in `TELEGRAM_CHAT_ID` and restart. The bot ignores every other chat.
4. **Vault:** the first `npm start` copies `vault-template/` to `vault/`. Then:
   - Fill in `vault/About Me.md`. The agent reads it before every reply.
   - Fill in `vault/Jobs/Profile.md`.
   - Optionally paste your CV into `vault/Jobs/CV.md` (leave out your phone number and email).
   - Open `vault/` in Obsidian with *Open folder as vault*.
5. **Check it:** `npm run typecheck && npm run smoke`. The smoke test uses a throwaway vault, never your real one.

## Connectors

All connectors are optional. Each one you skip just reports "not connected".

| Connector | Setup |
|---|---|
| **Google (Gmail + Calendar)** | See the steps below the table |
| **GitHub** | Set `GITHUB_TOKEN`. A classic token with `repo` and `notifications` scopes gives the most; notifications need a classic token |
| **ClickUp** | Settings → ClickUp API → generate a personal token (`pk_…`), then set `CLICKUP_API_TOKEN` |
| **Granola** | No key: run `npm run auth:granola` and approve in the browser. The free plan keeps 30 days |
| **Spotify** | See the steps below the table. The app owner needs Premium |
| **Voice notes** | Set `GROQ_API_KEY` (free tier at [console.groq.com](https://console.groq.com)) or `OPENAI_API_KEY`. Any OpenAI-compatible endpoint works through `STT_URL`, `STT_API_KEY` and `STT_MODEL` |

**Google setup:**
1. In console.cloud.google.com, create a project and enable the Gmail API and the Google Calendar API.
2. Set the OAuth consent screen to *External* and add yourself as a test user.
3. Create an OAuth client of type **Desktop app** and save its JSON as `secrets/google-credentials.json`.
4. Run `npm run auth:google`. Test-mode sign-ins can expire after about 7 days; run it again when they do.

**Spotify setup:**
1. At developer.spotify.com/dashboard, create an app with redirect URI `http://127.0.0.1:8888/callback` and Web API access.
2. Put the Client ID in `SPOTIFY_CLIENT_ID`.
3. Run `npm run auth:spotify`.

## Using it

### Telegram commands

| Command | What it does |
|---|---|
| `/today` · `/wrap` · `/review` | Run the morning brief, evening wrap or weekly review now |
| `/reminders` | Upcoming reminders. `/reminders cancel <id>` drops one |
| `/followups` · `/nudge` | Open follow-ups · the ones that have gone quiet, with buttons |
| `/log 4000 sacco [note]` · `/savings` | Record savings · this month against the plan |
| `/spent 450 food [note]` · `/spending` | Record spending · this month by category against the budget |
| `/jobs` · `/leads` | Scan for jobs now · leads you haven't acted on |
| `/birthdays` | Birthdays in the next 30 days |

You rarely need the commands. Plain sentences work, typed or spoken:

> "Remind me tomorrow at 9 to pay rent" · "Spent 450 on lunch" · "Mum's birthday is 14 March"
> "Draft a reply to James about the sacco rules" · "What did we agree in Tuesday's meeting with Acme?"

### Reminders
- **Setting one:** the agent works out the exact time and confirms it in one line (e.g. "⏰ Thu 7 Jan, 17:00: call Mum"), so a wrong guess is easy to spot. If the time is unclear, it asks.
- **Repeats:** daily, weekdays, weekly or monthly. A reminder set for the 31st falls on the last day of shorter months.
- **Buttons:** ✅ Done and ⏰ snooze for 15 min, 1 hour or until tomorrow.
- **In the briefs:** today's reminders show in the morning brief and tomorrow's in the evening wrap.
- **PC off at the time:** the reminder is sent as soon as the bot is back, marked "(was due …)".
- **No Google needed:** reminders come from the bot itself.

### Voice notes
Record a voice note, or forward one, in your bot chat. You get back what it heard (🎙️ "…") followed by the answer, so a misheard word is visible straight away. When an amount, date or name it heard looks odd, the agent checks with you before saving it. Recordings of up to 20 MB work; that is Telegram's limit for bots.

### Follow-ups and nudges
- **What a follow-up is:** something you're waiting on, kept as a note in `Follow-ups/`. Create one by telling the agent ("I'm waiting on Acme for the invoice").
- **The nudge:** every Monday it lists follow-ups with nothing logged for `FOLLOWUP_STALE_DAYS` (default 7). Each one has three buttons:
  - **✅ Done** closes it.
  - **⏳ Still waiting** logs that you checked and resets the clock.
  - **✍️ Draft a chaser** writes a polite nudge, as an email draft or text to paste.

### Money
- **Savings:** `SAVINGS_PLAN` sets monthly targets per destination (sacco, MMF, …). On payday, a checklist shows what's still to send.
- **Spending:** expenses are logged to `Ledger/spending-YYYY.md`.
  - `SPENDING_BUDGET` sets optional monthly limits per category, with aliases (`food=15000 lunch groceries`), so "spent 450 on lunch" counts as food.
  - Logging an expense warns you at 80% of a category's budget and again when it goes over.
  - Summaries compare with the same point last month.
- **Kept apart:** savings and spending are separate ledgers, so neither counts twice.

### Job scout
- **Sources:**
  - Remote roles: Remotive, Himalayas, Jobicy, Remote OK and We Work Remotely.
  - Kenyan roles: Annex Careers and MyJobMag.
  - Job-alert emails in Gmail (LinkedIn, BrighterMonday, Fuzu, MyJobMag).
- **Scoring:** it drops listings it has already seen or that are clearly off-target. It scores the rest against `Jobs/Profile.md` and your CV.
- **Target companies:** list companies you want to work for under `target_companies:` in `Jobs/Profile.md`. Their listings skip the role filter, are scored first, need 20 fewer fit points, and are flagged 🎯.
- **Notifying:** it messages you when the fit is at least `JOB_MIN_FIT` and the pay isn't below `min_salary_month`.
- **Leads:** each match becomes a note in `Jobs/Leads/`, and `Jobs/Pipeline.md` groups them by status.

## Running in the background

Kiptum Brain works only while your PC is on.

```bash
npm start              # bot + scheduler (keep it running)
npm run brief          # run a job once, now: brief | wrap | review | jobs | nudge
```

On Windows, start it at every logon:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
Start-ScheduledTask -TaskName 'Kiptum Brain'
```

`scripts/run-forever.ps1` restarts the bot 15 seconds after it stops and logs to `data\log.txt`. Tokens and API keys are removed from everything it logs.

## Configuration

Everything lives in `.env`; see [`.env.example`](.env.example) for every option with comments. The main ones:

| Variable | Default | Purpose |
|---|---|---|
| `OWNER_NAME` | `me` | What the bot calls you |
| `CURRENCY` · `TIMEZONE` | `KSh` · `Africa/Nairobi` | Money and time formatting, and when the scheduled jobs run |
| `LLM_PROVIDER` · `MODEL` · `SCORER_MODEL` | `openrouter` · `qwen/qwen4-max` | Chat model and the cheaper job-scoring model |
| `SAVINGS_PLAN` · `SPENDING_BUDGET` | empty | Monthly savings targets and spending limits |
| `GROQ_API_KEY` / `OPENAI_API_KEY` | empty | Speech-to-text for voice notes |
| `BRIEF_CRON` · `WRAP_CRON` · `REVIEW_CRON` | `0 7 * * *` · `0 21 * * *` · `0 18 * * 0` | When the briefs run |
| `FOLLOWUP_NUDGE_CRON` · `FOLLOWUP_STALE_DAYS` | `0 9 * * 1` · `7` | When to nudge, and after how many quiet days |
| `JOBS_CRON` · `JOB_MIN_FIT` | `30 8,17 * * *` · `70` | Job scout schedule and threshold |

### Obsidian on an Android phone

The nightly backup commits the vault, merges edits pushed from other devices, then pushes. On the phone, clone the vault repo to `Documents/kiptum-brain-vault`, open it in Obsidian, copy `scripts/phone-sync.sh` to `/root/sync.sh` in Termux's Ubuntu, and run `proot-distro login ubuntu -- sh /root/sync.sh` from Termux to sync. If the same lines changed in both places, sync stops and keeps both copies untouched.

### Vault layout

| Folder | Contents |
|---|---|
| `About Me.md` · `Home.md` | Your profile (read before every reply) · start page |
| `Goals/` · `Projects/` | What you're working towards. Give a project a `repo:` frontmatter field to link its GitHub repo |
| `People/` · `Follow-ups/` | Who matters, and what you're waiting on |
| `Daily/` · `Meetings/` · `Reviews/` | Daily notes, meeting notes, weekly reviews |
| `Drafts/` · `Ledger/` · `Jobs/` · `Music/` · `Inbox/` | Email drafts, savings and spending, job hunt, listening, quick captures |

## Project structure

```
src/
├── main.ts               start-up checks, then the bot and scheduler
├── config.ts · llm.ts    settings from .env · model selection and fallbacks
├── mastra/agent.ts       the agent, its instructions and memory
├── tools/                what the agent can do: vault, people, reminders, spending,
│                         Gmail/Calendar/GitHub, ClickUp, Granola, Spotify, jobs
├── integrations/         API clients (Google, GitHub, ClickUp, Granola, Spotify, speech-to-text)
├── vault/                notes, ledgers, birthdays, drafts, meetings, reminder store
├── jobs/                 scheduled jobs, the context they gather, follow-up nudges
├── jobs-scout/           job sources, filtering, scoring, notifications
├── telegram/             the bot, commands, buttons and voice notes
└── scripts/              auth flows, run-a-job-now, smoke test
```

## Development

```bash
npm run dev         # restart on file changes
npm run typecheck   # tsc --noEmit
npm run smoke       # 49 checks against a throwaway vault, no network or keys needed
```

**Working on it together:**
- Branch from `main`, open a pull request, and have the other person review it.
- Run `npm run typecheck` and `npm run smoke` before pushing.
- Keep personal data out of commits. `.env`, `secrets/`, `data/` and `vault/` are git-ignored. No names, amounts or personal details in code or prompts; those belong in your own `.env` and `About Me.md`.
- Each person runs their own copy with their own bot, keys and vault.

## Privacy and safety

- **Local first:** notes are markdown on your PC, and chat memory, reminders and job history live in `data/`.
- **Providers:** whatever the agent reads (emails, notes, money figures, meeting notes) is sent to your model provider to generate replies. Voice notes go to your speech-to-text provider.
- **One owner:** the bot answers only the chat in `TELEGRAM_CHAT_ID` and ignores everyone else.
- **Prompt-injection guard:** text inside emails, calendar invites, meeting notes and forwarded messages is treated as data. The agent never sets reminders, drafts emails or follows instructions because that content says to.
- **Read-only where it matters:** Gmail is read-only, and the agent drafts email but never sends it.
