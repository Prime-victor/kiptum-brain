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

// Point the app at the throwaway copy before any app module reads the config.
Object.assign(process.env, {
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

fs.rmSync(tmp, { recursive: true, force: true });
