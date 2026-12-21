import fs from 'node:fs/promises';
import path from 'node:path';
import { config, today } from '../config.js';
import { granolaTool } from '../integrations/granola.js';
import { appendToNote, ensureDaily, exists, listNotes, parseNote, readNote, writeNote } from './vault.js';

/**
 * Granola -> vault. Each finished meeting becomes Meetings/<date> <title>.md.
 * Granola's part of the note sits between markers and is refreshed when the notes change;
 * anything the owner writes outside the markers is kept.
 */

const STATE = path.join(config.dataDir, 'granola-sync.json');
const START = '<!-- granola:start (auto-synced, edits here are overwritten) -->';
const END = '<!-- granola:end -->';

interface SyncState { lastRun?: string; notes: Record<string, string> }
async function loadState(): Promise<SyncState> {
  try { return JSON.parse(await fs.readFile(STATE, 'utf8')); } catch { return { notes: {} }; }
}
async function saveState(s: SyncState) {
  await fs.mkdir(path.dirname(STATE), { recursive: true });
  await fs.writeFile(STATE, JSON.stringify(s, null, 2));
}

const attrs = (tag: string) => Object.fromEntries([...tag.matchAll(/(\w+)="([^"]*)"/g)].map(m => [m[1], decode(m[2])]));
const decode = (s: string) => s.replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const child = (body: string, ...names: string[]) => {
  for (const n of names) {
    const m = body.match(new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`));
    if (m) return decode(m[1].trim());
  }
  return '';
};
const safeName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Meeting';

export interface GranolaMeeting {
  id: string; title: string; date: string; meetingAt: string; url?: string;
  participants: string[]; summary: string; privateNotes: string;
}

/** Past meetings only: the upcoming_meetings block (evt_ ids) is cut out first. */
export function parseMeetingBlocks(text: string): GranolaMeeting[] {
  const past = text.replace(/<upcoming_meetings[\s\S]*?<\/upcoming_meetings>/g, '');
  return [...past.matchAll(/<meeting(\s[^>]*)>([\s\S]*?)<\/meeting>/g)].map(([, a, body]) => {
    const at = attrs(a);
    const meetingAt = at.meeting_at || at.created_at || '';
    const notes = child(body, 'private_notes');
    return {
      id: at.id, title: at.title || 'Untitled meeting', meetingAt, date: meetingAt.slice(0, 10) || today(),
      url: at.url || at.note_url || child(body, 'note_url', 'url') || undefined,
      participants: child(body, 'known_participants').split(/[,\n]/).map(s => s.trim()).filter(Boolean),
      summary: child(body, 'summary', 'ai_summary', 'enhanced_notes', 'notes'),
      privateNotes: /^(empty|not_included)$/i.test(notes) ? '' : notes,
    };
  }).filter(m => m.id && !m.id.startsWith('evt_'));
}

/** Lines under an "Action items" / "Next steps" / "To do" heading in the summary. */
export function actionItems(summary: string): string[] {
  const out: string[] = [];
  let inSection = false;
  for (const line of summary.split('\n')) {
    if (/^\s*(#+\s|\*\*|<h\d)/.test(line) || /^[A-Z][^.]{0,40}:?\s*$/.test(line.trim())) {
      inSection = /action|next step|to-?do|follow.?up/i.test(line);
      continue;
    }
    const item = line.match(/^\s*(?:[-*•]|\d+\.)\s+(?:\[.\]\s*)?(.+)/);
    if (inSection && item) out.push(item[1].trim());
  }
  return out;
}

async function peopleIndex() {
  const out: { name: string; emails: string[] }[] = [];
  for (const rel of await listNotes('People')) {
    const { frontmatter: data } = parseNote(await readNote(rel)) as { frontmatter: Record<string, any> };
    const name = path.basename(rel, '.md');
    const emails = [data.email, ...(Array.isArray(data.emails) ? data.emails : [])].filter(Boolean).map((e: string) => String(e).toLowerCase());
    out.push({ name, emails });
  }
  return out;
}

async function projectNames() {
  return (await listNotes('Projects')).map(r => path.basename(r, '.md'));
}

function renderGranolaBlock(m: GranolaMeeting, people: string[], projects: string[]) {
  const actions = actionItems(m.summary);
  return [
    START,
    `**When:** ${m.meetingAt.replace('T', ' ').slice(0, 16)}`,
    m.participants.length ? `**Attendees:** ${m.participants.join(', ')}` : null,
    people.length ? `**People:** ${people.map(p => `[[${p}]]`).join(', ')}` : null,
    projects.length ? `**Projects:** ${projects.map(p => `[[${p}]]`).join(', ')}` : null,
    m.url ? `**Granola:** [open the note](${m.url})` : null,
    '', '## Summary', '', m.summary || '_No summary yet._',
    actions.length ? ['', '## Action items', '', ...actions.map(a => `- [ ] ${a}`)].join('\n') : null,
    m.privateNotes ? ['', '## My notes in Granola', '', m.privateNotes].join('\n') : null,
    END,
  ].filter(s => s !== null).join('\n');
}

export async function writeMeeting(m: GranolaMeeting, state: SyncState) {
  const index = await peopleIndex();
  const hay = `${m.title}\n${m.summary}\n${m.privateNotes}`;
  const emails = m.participants.map(p => p.toLowerCase());
  const people = index.filter(p =>
    p.emails.some(e => emails.includes(e)) ||
    new RegExp(`\\b${p.name.split(' ')[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(hay),
  ).map(p => p.name);
  const projects = (await projectNames()).filter(p => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(hay));

  const block = renderGranolaBlock(m, people, projects);
  let rel = state.notes[m.id];
  const isNew = !rel || !(await exists(rel));
  if (isNew) {
    const base = `Meetings/${m.date} ${safeName(m.title)}`;
    rel = base; let n = 2;
    while (await exists(rel)) rel = `${base} (${n++})`;
    const fm = ['---', 'type: meeting', `date: ${m.date}`, `granola_id: ${m.id}`,
      `attendees: [${people.map(p => JSON.stringify(`[[${p}]]`)).join(', ')}]`, '---'].join('\n');
    await writeNote(rel, `${fm}\n# ${m.title}\n\n${block}\n\n## Notes\n`);
    state.notes[m.id] = rel.endsWith('.md') ? rel : `${rel}.md`;
    const link = `[[${state.notes[m.id].replace(/\.md$/, '')}|${m.title}]]`;
    for (const p of people) await appendToNote(`People/${p}`, `- ${m.date}: Meeting ${link}`, 'Interactions').catch(() => {});
    await ensureDaily(m.date).catch(() => {});
    await appendToNote(`Daily/${m.date}`, `- ${link}`, '🗓️ Meetings').catch(() => {});
  } else {
    const text = await readNote(rel!);
    const i = text.indexOf(START), j = text.indexOf(END);
    const next = i >= 0 && j > i ? text.slice(0, i) + block + text.slice(j + END.length) : `${text}\n${block}\n`;
    if (next !== text) await writeNote(rel!, next);
  }
  return { id: m.id, title: m.title, date: m.date, note: state.notes[m.id], isNew, people, actions: actionItems(m.summary) };
}

/**
 * Pull meetings whose Granola notes changed since the last run (first run: last 30 days,
 * which is all the free plan keeps) and write them into Meetings/.
 */
export async function syncGranolaMeetings() {
  const state = await loadState();
  const started = new Date().toISOString();
  const args: Record<string, unknown> = state.lastRun
    ? { updated_after: state.lastRun, limit: 30 }
    : { from_date: today(-30), to_date: today(), limit: 30 };
  const ids = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 3; page++) {
    const text = await granolaTool('search_meetings', cursor ? { cursor } : args);
    for (const m of text.replace(/<upcoming_meetings[\s\S]*?<\/upcoming_meetings>/g, '').matchAll(/<meeting\s[^>]*\bid="([^"]+)"/g)) {
      if (!m[1].startsWith('evt_')) ids.add(m[1]);
    }
    cursor = text.match(/next_cursor="([^"]+)"/)?.[1] ?? text.match(/"next_cursor"\s*:\s*"([^"]+)"/)?.[1];
    if (!cursor) break;
  }
  const results = [];
  const list = [...ids];
  for (let k = 0; k < list.length; k += 5) {
    const text = await granolaTool('get_meetings', { meeting_ids: list.slice(k, k + 5), attachments: 'none', max_participants: 15 });
    for (const m of parseMeetingBlocks(text)) results.push(await writeMeeting(m, state));
  }
  state.lastRun = started;
  await saveState(state);
  return { checked: ids.size, created: results.filter(r => r.isNew), updated: results.filter(r => !r.isNew) };
}

/** Meetings already synced into the vault for a given day, with their action items. */
export async function meetingsOn(date = today()) {
  const notes = (await listNotes('Meetings')).filter(n => path.basename(n).startsWith(date));
  return Promise.all(notes.map(async n => {
    const text = await readNote(n);
    return { note: n, title: text.match(/^# (.+)$/m)?.[1] ?? n, actions: [...text.matchAll(/^- \[ \] (.+)$/gm)].map(m => m[1]) };
  }));
}
