# 🧠 Kiptum Brain

A personal chief of staff that runs on your own PC. It's a [Mastra](https://mastra.ai) agent that lives in an Obsidian vault, reads your Gmail, Google Calendar, GitHub, ClickUp, Granola meetings and Spotify, and talks to you on Telegram.

```
Gmail · Calendar · GitHub · ClickUp · Granola · Spotify
                     │
                     ▼
      Mastra agent (OpenRouter or Anthropic) ◄──► Obsidian vault (vault/)
                     │
              Telegram bot (only your chat)
```

Everything personal stays out of this repo: your notes are in `vault/` (git-ignored; keep it in its own private repo if you like), your keys are in `.env` and `secrets/`, and chat memory is in `data/`.

## What it does
| When | What |
|---|---|
| Any time | Chat on Telegram: ask questions, tell it things to remember, forward messages |
| 07:00 daily | Morning brief: calendar, emails needing a reply, GitHub, ClickUp, birthdays, follow-ups to chase |
| 21:00 daily | Evening wrap: GitHub progress, tomorrow's calendar and tasks, action items from today's meetings, saved in `Daily/` |
| Sunday 18:00 | Weekly review of goals, projects, savings and stalled follow-ups, saved in `Reviews/` |
| 08:30 and 17:30 | Job scout: roles that fit `Jobs/Profile.md`, sent with Open/Applied/Skip buttons |
| 08:00 | Birthday reminders (a week ahead, the day before, on the day) from People notes and Google Calendar |
| Hourly | Granola meetings become `Meetings/` notes linked to People and Projects |
| 23:55 / 23:59 | Spotify listening in the daily note; optional nightly git backup of the vault |
| Payday | Checklist of this month's savings plan |
| Any minute | Reminders you asked for ("remind me at 5pm to call Mum", "every weekday at 9…"), with Done / Snooze buttons |

Telegram commands: `/today` `/wrap` `/review` `/log 4000 sacco` `/savings` `/followups` `/jobs` `/leads` `/birthdays` `/reminders`

**It never sends email.** Gmail access is read-only; replies are drafted as notes in `Drafts/` for you to copy and send.

## Setup

1. **Install:** Node 20+, then `npm install`.
2. **Env file:** copy `.env.example` to `.env`. Set `OWNER_NAME` (your first name) and, if you want savings tracking, `SAVINGS_PLAN`.
3. **Model:** create a key at openrouter.ai → Keys and set `OPENROUTER_API_KEY`. Free models (ids ending in `:free`) work but can be busy; the app falls back to other free models automatically. Pick models with `MODEL` and `SCORER_MODEL`. To use Anthropic directly, set `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY`.
4. **Telegram:** message **@BotFather**, send `/newbot`, put the token in `TELEGRAM_BOT_TOKEN`. Run `npm start`, send `/start` to your bot, put the chat id it replies with in `TELEGRAM_CHAT_ID`, and restart. The bot ignores every other chat.
5. **Vault:** the first `npm start` copies `vault-template/` to `vault/`. Fill in `vault/About Me.md` (the agent reads it before every reply) and `vault/Jobs/Profile.md`, and optionally paste your CV into `vault/Jobs/CV.md` (leave out phone and email). Open `vault/` in Obsidian (Open folder as vault).
6. Check it: `npm run smoke` (uses a throwaway vault) and `npm run typecheck`.

### Connectors (all optional)
- **Google (Gmail + Calendar):** in console.cloud.google.com create a project, enable the Gmail API and Google Calendar API, set the OAuth consent screen to External and add yourself as a test user, then create an OAuth client ID of type **Desktop app**. Save the JSON as `secrets/google-credentials.json` and run `npm run auth:google`. Testing-mode sign-ins can expire after about 7 days; run it again.
- **GitHub:** a token in `GITHUB_TOKEN`. A classic token with `repo` and `notifications` scopes gives the most (notifications need a classic token).
- **ClickUp:** Settings → ClickUp API → generate a personal token (`pk_...`) into `CLICKUP_API_TOKEN`.
- **Granola:** no key. Run `npm run auth:granola` and approve in the browser. The free plan only keeps the last 30 days.
- **Spotify:** developer.spotify.com/dashboard → Create app (the owner needs Premium), redirect URI `http://127.0.0.1:8888/callback`, Web API. Put the Client ID in `SPOTIFY_CLIENT_ID` and run `npm run auth:spotify`.

## Run
```
npm start              # bot + scheduler (keep it running)
npm run brief          # run the morning brief once, now
npm run wrap | review  # same for the other jobs
npm run jobs           # job scan now
```
It only works while your PC is on. On Windows, keep it running in the background:
```
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1   # starts at every logon
Start-ScheduledTask -TaskName 'Kiptum Brain'                              # start it now
```
`scripts/run-forever.ps1` restarts the bot 15 seconds after it stops and logs to `data\log.txt`. Tokens and API keys are removed from everything it logs.

## Job scout
- Sources: Remotive, Himalayas, Jobicy, Remote OK and We Work Remotely (remote roles), Annex Careers and MyJobMag (Kenyan roles), through their public APIs and feeds (each match links back to the original listing), plus job-alert emails in Gmail (turn on alerts at LinkedIn, BrighterMonday, Fuzu, MyJobMag).
- It drops listings it has seen or that are clearly off-target, scores the rest against `Jobs/Profile.md` (plus `Jobs/CV.md` if present) with `SCORER_MODEL`, and notifies when fit ≥ `JOB_MIN_FIT` and the pay isn't below `min_salary_month`.
- Matches become `Jobs/Leads/<date> <company> - <title>.md`; `Jobs/Pipeline.md` groups them by status.

## Reminders
- Ask in plain words: "remind me tomorrow at 9 to pay rent", "in 2 hours check the oven", "every weekday at 8:30 review ClickUp". The agent sets the exact time and replies with it, so a wrong guess is easy to spot.
- Repeats: daily, weekdays, weekly, monthly (the 31st becomes the last day of shorter months).
- They work without Google. Each one arrives with ✅ Done and ⏰ 15 min / 1 hour / Tomorrow snooze buttons. Today's reminders show in the morning brief and tomorrow's in the evening wrap.
- `/reminders` lists them; `/reminders cancel <id>` drops one (or just ask the agent).
- They live in `data/reminders.json`. If the PC was off when one was due, it's sent as soon as the bot is back, marked with the time it was due.

## Vault layout
- `About Me.md`: your profile; `Home.md`: start page
- `Goals/`, `Projects/` (put the GitHub repo in a project's `repo:` frontmatter), `People/`, `Follow-ups/`
- `Daily/`, `Meetings/`, `Reviews/`, `Drafts/`, `Music/`, `Ledger/`, `Jobs/`, `Inbox/`

## Code map
- `src/mastra/agent.ts`: the agent and its instructions
- `src/tools/`: what the agent can do (vault, people, Gmail/Calendar/GitHub, ClickUp, Granola, Spotify, jobs, reminders)
- `src/integrations/`: API clients
- `src/vault/`: vault helpers (notes, birthdays, ledger, drafts, meetings) and the reminder store
- `src/jobs/`: scheduled jobs and the context they gather; `src/jobs-scout/`: the job scout
- `src/telegram/`: the bot

## Working on it together
- Branch from `main`, open a pull request, and have the other person review it.
- Run `npm run typecheck` and `npm run smoke` before pushing.
- Nothing personal in commits: no `.env`, `secrets/`, `data/` or `vault/` (they're git-ignored), and no names, amounts or details about yourself in code or prompts. Those belong in your own `.env` and `About Me.md`.
- Each person runs their own copy with their own bot, keys and vault.

## Privacy
- Notes stay on your PC as markdown; chat memory is in `data/memory.db`.
- Whatever the agent reads (emails, notes, money figures, meeting notes) is sent to your model provider to generate replies.
