/**
 * Smoke test: builds a throwaway vault from vault-template/ plus a few fixture notes,
 * then exercises the vault, ledger and tool code. Never touches your real vault or data.
 *   npx tsx src/scripts/smoke.ts
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-smoke-'));
const vault = path.join(tmp, 'vault');
fs.cpSync(path.resolve('vault-template'), vault, { recursive: true });
const put = (rel: string, text: string) => { fs.mkdirSync(path.dirname(path.join(vault, rel)), { recursive: true }); fs.writeFileSync(path.join(vault, rel), text); };
put('Goals/Finance.md', '---\ntype: goal\n---\n# Finance\nSave into the sacco every month; the dividend is paid in March.\n');
for (const [name, who] of [['Sacco rules', 'James Otieno'], ['Land title', 'Mum'], ['Invoice', 'Acme Ltd']]) {
  put(`Follow-ups/${name}.md`, `---\ntype: followup\nstatus: waiting\nwaiting_on: "[[${who}]]"\nsince: 2027-01-01\n---\n# ${name}\n\n## Log\n`);
}

// A stand-in speech-to-text server, so the voice-note upload is tested without a real API.
const http = await import('node:http');
let sttRequest = { auth: '', body: '' };
const stt = http.createServer((req, res) => {
  let body = ''; req.setEncoding('latin1'); req.on('data', c => (body += c));
  req.on('end', () => { sttRequest = { auth: String(req.headers.authorization), body }; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ text: ' Remind me at five to call Mum ' })); });
});
await new Promise<void>(r => stt.listen(0, '127.0.0.1', r));
const sttPort = (stt.address() as import('node:net').AddressInfo).port;

// Point the app at the throwaway copy before any app module reads the config.
Object.assign(process.env, {
  SPENDING_BUDGET: 'food=10000 lunch groceries; transport=5000 matatu uber',
  STT_URL: `http://127.0.0.1:${sttPort}/v1/audio/transcriptions`, STT_API_KEY: 'test-stt-key-123', STT_MODEL: 'whisper-test',
  FOLLOWUP_STALE_DAYS: '7',
  VAULT_DIR: vault, DATA_DIR: path.join(tmp, 'data'), TIMEZONE: 'Africa/Nairobi',
  SAVINGS_PLAN: 'sacco=4000; im-bank=3000 i&m bank; mmf=3000 money-market',
  GITHUB_TOKEN: '', GOOGLE_CREDENTIALS_PATH: path.join(tmp, 'none.json'), GOOGLE_TOKEN_PATH: path.join(tmp, 'none-token.json'),
});

const { appendToNote, ensureDaily, listNotes, openFollowups, readNote, resolveNote, searchVault } = await import('../vault/vault.js');
const { formatSummary, logContribution, savingsSummary } = await import('../vault/ledger.js');
const { vaultTools } = await import('../tools/vault-tools.js');
const { calendarTool, githubInboxTool } = await import('../tools/integration-tools.js');
const { chunk } = await import('../telegram/send.js');

const ok = (c: boolean, m: string) => { console.log(`${c ? 'PASS' : 'FAIL'} ${m}`); if (!c) process.exitCode = 1; };

const notes = await listNotes();
ok(notes.includes('About Me.md') && notes.includes('Goals/Finance.md'), `listNotes finds the template and fixtures (${notes.length})`);
ok(!notes.some(n => n.startsWith('Templates')), 'templates excluded');
let threw = false; try { resolveNote('../package.json'); } catch { threw = true; } ok(threw, 'path traversal blocked');
threw = false; try { resolveNote('.obsidian/app'); } catch { threw = true; } ok(threw, '.obsidian blocked');

const f = await openFollowups(); ok(f.length === 3 && f.some(x => x.waitingOn === 'James Otieno'), `3 follow-ups, waiting_on parsed (${JSON.stringify(f.map(x => x.waitingOn))})`);
ok((await searchVault('sacco dividend'))[0]?.note === 'Goals/Finance.md', 'search ranks Finance note first');

const d = await ensureDaily('2027-01-05'); await appendToNote(d, '- test capture', '## Captured');
const dt = await readNote(d); ok(/## Captured\n- test capture\n\n## Done/.test(dt), 'append inserts inside section');

await logContribution('sacco', 4000, 'jan', '2027-01-05');
await logContribution('mmf', 3000, '', '2027-01-06');
const s = await savingsSummary('2027-01'); ok(s.monthTotal === 7000 && s.ytd === 7000 && s.monthTarget === 10000, 'ledger tallies 7000 of 10000');
console.log(formatSummary(s));

const r: any = await (vaultTools.logSavingsTool as any).execute({ destination: 'I&M', amount: 3000, date: '2027-01-07' }, {});
ok(r.logged?.includes('im-bank'), 'log_savings alias I&M -> im-bank');
const bad: any = await (vaultTools.logSavingsTool as any).execute({ destination: 'mpesa', amount: 10 }, {});
ok(Boolean(bad.error), 'unknown destination rejected');
const w: any = await (vaultTools.writeNoteTool as any).execute({ path: 'Home.md', content: 'x', overwrite: false }, {});
ok(Boolean(w.error), 'write_note refuses silent overwrite');
const fu: any = await (vaultTools.createFollowupTool as any).execute({ title: 'Test/thing?', waitingOn: 'Jane', area: 'x', details: 'd' }, {});
ok(fu.saved === 'Follow-ups/Testthing.md', 'create_followup sanitizes name');
await (vaultTools.closeFollowupTool as any).execute({ path: fu.saved, log: 'answered', status: 'done' }, {});
ok((await readNote(fu.saved)).includes('status: done') && (await openFollowups()).length === 3, 'update_followup closes it');

const cal: any = await (calendarTool as any).execute({}, {}); ok(/not connected/.test(cal.error), 'calendar reports not connected');
const gh: any = await (githubInboxTool as any).execute({}, {}); ok(/not connected/.test(gh.error), 'github reports not connected');
ok(chunk('a\n'.repeat(5000)).every(p => p.length <= 3900), 'telegram chunking');

// Reminders (TIMEZONE is pinned to Africa/Nairobi above: UTC+3, no DST)
const rem = await import('../vault/reminders.js');
const { reminderTools } = await import('../tools/reminder-tools.js');
const NOW = Date.parse('2027-01-05T10:00:00+03:00'); // a Tuesday
ok(rem.parseWhen('2027-01-05T17:00') === Date.parse('2027-01-05T14:00:00Z'), 'bare local time read in TIMEZONE');
ok(rem.parseWhen('2027-01-05T17:00:00+03:00') === Date.parse('2027-01-05T14:00:00Z'), 'explicit offset kept');
ok(rem.parseWhen('next tuesday') === undefined, 'garbage time rejected');
const fri = Date.parse('2027-01-08T09:00:00+03:00');
ok(rem.nextOccurrence(fri, 'weekdays', fri) === Date.parse('2027-01-11T09:00:00+03:00'), 'weekdays skips the weekend');
ok(rem.nextOccurrence(Date.parse('2027-01-31T09:00:00Z'), 'monthly', Date.parse('2027-01-31T09:00:00Z')) === Date.parse('2027-02-28T09:00:00Z'), 'monthly on the 31st falls back to month end');
// Review fixes: monthly keeps its day, local-time months, DST, weekday start, retry limit
const jan31 = Date.parse('2027-01-31T09:00:00+03:00');
const feb28 = rem.nextOccurrence(jan31, 'monthly', jan31, 31)!;
ok(rem.nextOccurrence(feb28, 'monthly', feb28, 31) === Date.parse('2027-03-31T09:00:00+03:00'), 'monthly 31st returns to the 31st after February');
const early = Date.parse('2027-01-01T01:00:00+03:00'); // 22:00 UTC the day before
ok(rem.nextOccurrence(early, 'monthly', early) === Date.parse('2027-02-01T01:00:00+03:00'), 'monthly at 01:00 stays on the 1st (local, not UTC)');
const ldn = Date.parse('2027-03-27T09:00:00Z'); // 09:00 London, day before clocks go forward
ok(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', hourCycle: 'h23' }).format(rem.nextOccurrence(ldn, 'daily', ldn + 36e5 * 30, undefined, 'Europe/London') ?? 0) === '09', 'daily keeps 09:00 local across a DST change');
const wk: any = rem.addReminder('sacco app', '2027-01-09T09:00:00+03:00', 'weekdays', Date.parse('2027-01-08T20:00:00+03:00'));
ok(wk.due === new Date(Date.parse('2027-01-11T09:00:00+03:00')).toISOString(), `weekday reminder set on Friday for Saturday starts Monday (${wk.due})`);
rem.cancelReminder(wk.id);
ok(Boolean((rem.addReminder('x'.repeat(4000), '2099-01-01T09:00', 'none', NOW) as any).error), 'over-long reminder text rejected');
const blocked: any = rem.addReminder('blocked', '2027-01-05T09:30', 'none', NOW);
await rem.deliverDue(async () => { throw Object.assign(new Error('Bad Request'), { error_code: 400 }); }, NOW);
ok(!rem.listReminders().some(r => r.id === blocked.id), 'permanent Telegram error parks the reminder instead of retrying forever');
const flaky: any = rem.addReminder('flaky', '2027-01-05T09:40', 'none', NOW);
for (let i = 0; i < 10; i++) await rem.deliverDue(async r => { if (r.id === flaky.id) throw new Error('offline'); }, NOW);
ok(!rem.listReminders().some(r => r.id === flaky.id), 'gives up after 10 failed tries');

const past: any = rem.addReminder('x', '2027-01-04T09:00:00+03:00', 'none', NOW); ok(Boolean(past.error), 'one-off in the past rejected');
const daily: any = rem.addReminder('stand-up', '2027-01-04T09:00:00+03:00', 'daily', NOW);
ok(daily.due === '2027-01-06T06:00:00.000Z', 'repeating reminder in the past starts at its next time');
const once: any = rem.addReminder('Call Mum', '2027-01-05T17:00', 'none', NOW);
ok(rem.listReminders()[0]?.id === once.id && rem.remindersOn('2027-01-05').length === 1, 'list sorted soonest first, remindersOn today');
const outbox: string[] = [];
let sent = await rem.deliverDue(async r => { outbox.push(r.text); }, Date.parse('2027-01-05T16:59:00+03:00'));
ok(sent.length === 0, 'nothing sent before it is due');
sent = await rem.deliverDue(async r => { outbox.push(r.text); }, Date.parse('2027-01-06T09:30:00+03:00'));
ok(outbox.join() === 'Call Mum,stand-up', `due reminders sent once each (${outbox.join()})`);
ok(!rem.listReminders().some(r => r.id === once.id), 'one-off removed after sending');
ok(rem.listReminders().find(r => r.id === daily.id)?.due === '2027-01-07T06:00:00.000Z', 'daily moved to tomorrow');
const sn = rem.snoozeReminder(once.id, 60, Date.parse('2027-01-06T09:30:00+03:00'));
ok(sn?.text === 'Call Mum' && sn.due === '2027-01-06T07:30:00.000Z', 'snooze works after a one-off fired');
let failed = 0; await rem.deliverDue(async () => { failed++; throw new Error('offline'); }, Date.parse('2027-01-06T11:00:00+03:00'));
ok(failed === 1 && rem.listReminders().some(r => r.id === sn!.id), 'failed send is kept for retry');
const t: any = await (reminderTools.setReminderTool as any).execute({ text: 'Pay rent', at: '2099-01-01T09:00:00+03:00', repeat: 'monthly' }, {});
ok(Boolean(t.saved) && /Thu 1 Jan, 09:00/.test(t.when), `set_reminder tool confirms the time (${t.when})`);
const c: any = await (reminderTools.cancelReminderTool as any).execute({ id: `[${t.saved}]` }, {});
ok(c.cancelled === t.saved, 'cancel_reminder by id');

// Catch-up of daily jobs missed while the PC slept (TIMEZONE = Africa/Nairobi)
const cu = await import('../jobs/catch-up.js');
const at = (s: string) => Date.parse(s + '+03:00');
ok(cu.lastScheduled('0 7 * * *', at('2027-01-05T09:00:00')) === at('2027-01-05T07:00:00'), 'last brief slot is today 07:00');
ok(cu.lastScheduled('59 23 * * *', at('2027-01-05T08:00:00')) === at('2027-01-04T23:59:00'), 'last backup slot is last night');
ok(cu.lastScheduled('30 8,17 * * *') === undefined, 'non-daily crons are not caught up');
let briefs = 0;
const job = { name: 'test brief', cron: '0 7 * * *', windowHours: 6, fn: async () => { briefs++; } };
await cu.catchUp([job], at('2027-01-05T07:01:00'));
ok(briefs === 0, 'catch-up leaves the first 2 minutes to the normal run');
await cu.catchUp([job], at('2027-01-05T08:23:00'));
await cu.catchUp([job], at('2027-01-05T08:28:00'));
ok(briefs === 1, 'missed brief runs once on wake, not again');
await cu.catchUp([job], at('2027-01-06T14:00:00'));
ok(briefs === 1, 'too late (past the window): skipped');
let fails = 0;
const flakyJob = { name: 'test wrap', cron: '0 21 * * *', windowHours: 3, fn: async () => { fails++; throw new Error('offline'); } };
for (let i = 0; i < 5; i++) await cu.catchUp([flakyJob], at('2027-01-05T22:00:00') + i * 300_000);
ok(fails === 3, `failed catch-up retried at most 3 times (${fails})`);
cu.markRan('test wrap2', at('2027-01-05T21:00:30'));
let wraps = 0;
await cu.catchUp([{ name: 'test wrap2', cron: '0 21 * * *', windowHours: 3, fn: async () => { wraps++; } }], at('2027-01-05T22:00:00'));
ok(wraps === 0, 'a job that ran on time is not caught up');

// Spending
const sp = await import('../vault/spending.js');
const { spendingTools } = await import('../tools/spending-tools.js');
ok(sp.normalizeCategory('Lunch') === 'food' && sp.normalizeCategory('uber') === 'transport' && sp.normalizeCategory('Gym!') === 'gym', 'spending categories: aliases and new ones');
await sp.logExpense('food', 6000, 'groceries', '2026-12-10');
await sp.logExpense('food', 3000, '', '2027-01-03');
await sp.logExpense('transport', 1200, '', '2027-01-04');
const near = await sp.logExpense('lunch', 5500, 'team lunch', '2027-01-05');
ok(near.category === 'food' && /🟡 food is at 85%/.test(near.warning), `budget warning at 80%+ (${near.warning})`);
const ss = await sp.spendingSummary('2027-01');
ok(ss.total === 9700 && ss.categories[0].category === 'food' && ss.categories[0].spent === 8500 && ss.budgetTotal === 15000, 'spending summary by category');
ok(sp.formatSpending(ss).includes('🟡 food: 8,500 / 10,000') && sp.formatSpending(ss).includes('Same point last month: KSh 6,000'), 'spending summary formats, compares with last month');
ok((await sp.readExpenses('2027')).length === 3 && (await sp.readExpenses('2026')).length === 1, 'expenses go to the right year file');
ok((await sp.spentOn('2027-01-05')).total === 5500, 'spent today');
const lt: any = await (spendingTools.logExpenseTool as any).execute({ amount: 300, category: 'matatu', date: '2027-01-06' }, {});
ok(lt.category === 'transport' && /Spending 2027-01/.test(lt.summary), 'log_expense tool');
const badDate = (spendingTools.logExpenseTool as any).inputSchema.safeParse({ amount: 450, category: 'food', date: '2027-1-5' });
ok(!badDate.success, 'log_expense rejects a date that is not YYYY-MM-DD');
const over = await sp.logExpense('food', 2000, '', '2027-01-07');
ok(/🔴 food is over budget/.test(over.warning), `over-budget warning (${over.warning})`);
ok((await savingsSummary('2027-01')).monthTotal === 10000, 'spending does not touch the savings ledger');

// Follow-up nudges (fixtures: 3 waiting since 2027-01-01, plus the closed test one)
const nudge = await import('../jobs/followup-nudge.js');
const { logFollowup } = await import('../vault/vault.js');
ok((await nudge.staleFollowups(7, '2027-01-05')).length === 0, 'nothing stale after 4 days');
let stale = await nudge.staleFollowups(7, '2027-01-10');
ok(stale.length === 3 && stale.every(x => x.quietDays === 9), `3 follow-ups quiet 9 days (${stale.map(x => x.quietDays)})`);
await logFollowup('Follow-ups/Invoice.md', 'Still waiting (checked via Telegram).', undefined, '2027-01-09');
stale = await nudge.staleFollowups(7, '2027-01-10');
ok(stale.length === 2 && !stale.some(x => x.title === 'Invoice'), '"still waiting" resets the clock');
put('Follow-ups/Title deed.md', '---\ntype: followup\nstatus: waiting\nwaiting_on: "[[Lawyer]]"\nsince: 2027-01-01\n---\n# Title deed\n\n- 2027-06-30 deadline for title deed\n\n## Log\n');
put('Follow-ups/Vague.md', '---\ntype: followup\nstatus: waiting\nwaiting_on: "[[Bank]]"\nsince: last week\n---\n# Vague\n\n## Log\n');
stale = await nudge.staleFollowups(7, '2027-01-10');
ok(stale.some(x => x.title === 'Title deed' && x.quietDays === 9), 'a future deadline outside ## Log does not hide a stale follow-up');
ok(stale.some(x => x.title === 'Vague' && !Number.isFinite(x.quietDays)), 'a follow-up with an unreadable since is still nudged');
for (const n of ['Title deed', 'Vague']) fs.rmSync(path.join(vault, `Follow-ups/${n}.md`));
const k = nudge.followupKey('Follow-ups/Land title.md');
ok((await nudge.followupByKey(k))?.title === 'Land title', 'button key finds the follow-up');
await logFollowup('Follow-ups/Land title.md', 'Closed (via Telegram).', 'done', '2027-01-10');
ok((await openFollowups()).length === 2 && /status: done/.test(await readNote('Follow-ups/Land title.md')), '"done" closes it');

// Voice notes
const speech = await import('../integrations/speech.js');
const heard = await speech.transcribe(new TextEncoder().encode('OggS-fake-audio').buffer as ArrayBuffer, 'file_1.oga', 'audio/ogg');
ok(heard === 'Remind me at five to call Mum', `transcript trimmed (${heard})`);
ok(sttRequest.auth === 'Bearer test-stt-key-123' && /name="model"\r\n\r\nwhisper-test/.test(sttRequest.body) && /filename="file_1.oga"/.test(sttRequest.body) && sttRequest.body.includes('OggS-fake-audio'),
  'voice upload: auth, model and file sent as multipart');
const { redact } = await import('../log-redact.js');
ok(!redact('key=test-stt-key-123').includes('test-stt-key-123'), 'speech key redacted from logs');
stt.close();

fs.rmSync(tmp, { recursive: true, force: true });
