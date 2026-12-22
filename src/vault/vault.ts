import fs from 'node:fs/promises';
import path from 'node:path';
import matter from 'gray-matter';
import { config, today } from '../config.js';

const VAULT = config.vaultDir;
const HIDDEN = new Set(['.obsidian', '.trash', 'Templates']);

/** Resolve a vault-relative path, refusing anything that escapes the vault. */
export function resolveNote(rel: string): string {
  let p = rel.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!p.toLowerCase().endsWith('.md')) p += '.md';
  const abs = path.resolve(VAULT, p);
  if (abs !== VAULT && !abs.startsWith(VAULT + path.sep)) {
    throw new Error(`Path escapes the vault: ${rel}`);
  }
  if (abs.split(path.sep).includes('.obsidian')) throw new Error('The .obsidian folder is off limits');
  return abs;
}

export const toRel = (abs: string) => path.relative(VAULT, abs).replace(/\\/g, '/');

export async function exists(rel: string): Promise<boolean> {
  try { await fs.access(resolveNote(rel)); return true; } catch { return false; }
}

export async function readNote(rel: string): Promise<string> {
  return fs.readFile(resolveNote(rel), 'utf8');
}

export async function writeNote(rel: string, content: string): Promise<string> {
  const abs = resolveNote(rel);
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, content.endsWith('\n') ? content : content + '\n', 'utf8');
  return toRel(abs);
}

/** Append text to a note. If `heading` is given, insert at the end of that section (creating it if missing). */
export async function appendToNote(rel: string, text: string, heading?: string): Promise<string> {
  const abs = resolveNote(rel);
  let body = '';
  try { body = await fs.readFile(abs, 'utf8'); } catch { /* new note */ }
  const chunk = text.endsWith('\n') ? text : text + '\n';

  if (!heading) {
    body = body ? body.replace(/\n*$/, '\n') + chunk : chunk;
  } else {
    const lines = body.split('\n');
    const level = (heading.match(/^#+/)?.[0] ?? '##');
    const title = heading.replace(/^#+\s*/, '').trim();
    const idx = lines.findIndex(l => /^#+\s/.test(l) && l.replace(/^#+\s*/, '').trim().toLowerCase() === title.toLowerCase());
    if (idx === -1) {
      body = (body ? body.replace(/\n*$/, '\n\n') : '') + `${level} ${title}\n` + chunk;
    } else {
      const depth = lines[idx].match(/^#+/)![0].length;
      let end = lines.length;
      for (let i = idx + 1; i < lines.length; i++) {
        const m = lines[i].match(/^(#+)\s/);
        if (m && m[1].length <= depth) { end = i; break; }
      }
      // trim trailing blank lines inside the section, then insert
      let insertAt = end;
      while (insertAt > idx + 1 && lines[insertAt - 1].trim() === '') insertAt--;
      lines.splice(insertAt, 0, ...chunk.replace(/\n$/, '').split('\n'));
      body = lines.join('\n');
    }
  }
  await fs.mkdir(path.dirname(abs), { recursive: true });
  await fs.writeFile(abs, body, 'utf8');
  return toRel(abs);
}

export async function listNotes(folder = ''): Promise<string[]> {
  const start = folder ? path.dirname(resolveNote(folder.replace(/\/?$/, '/x'))) : VAULT;
  const out: string[] = [];
  async function walk(dir: string) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (HIDDEN.has(e.name) || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.name.endsWith('.md')) out.push(toRel(p));
    }
  }
  await walk(start);
  return out.sort();
}

export async function searchVault(query: string, limit = 20) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const results: { note: string; score: number; lines: string[] }[] = [];
  for (const rel of await listNotes()) {
    const text = await readNote(rel);
    const lower = text.toLowerCase();
    const nameHit = terms.filter(t => rel.toLowerCase().includes(t)).length;
    const covered = terms.filter(t => lower.includes(t) || rel.toLowerCase().includes(t)).length;
    const score = terms.reduce((s, t) => s + (lower.split(t).length - 1), 0) + nameHit * 5
      + (covered === terms.length && terms.length > 1 ? 10 : 0);
    if (!score) continue;
    const lines = text.split('\n').filter(l => terms.some(t => l.toLowerCase().includes(t))).slice(0, 5);
    results.push({ note: rel, score, lines });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

/** Frontmatter dates come back as Date objects; normalise to YYYY-MM-DD. */
export const fmDate = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? ''));

export function parseNote(text: string) {
  const { data, content } = matter(text);
  return { frontmatter: data as Record<string, unknown>, content };
}

// ── Daily notes ────────────────────────────────────────────────────────────
export const dailyPath = (date = today()) => `Daily/${date}.md`;

export async function ensureDaily(date = today()): Promise<string> {
  const rel = dailyPath(date);
  if (!(await exists(rel))) {
    let tpl = `---\ntype: daily\ndate: {{date}}\n---\n# {{date}}\n\n## Morning brief\n\n## Captured\n\n## Done\n\n## Evening wrap\n`;
    try { tpl = await readNote('Templates/Daily.md'); } catch { /* use default */ }
    await writeNote(rel, tpl.replaceAll('{{date}}', date));
  }
  return rel;
}

// ── Follow-ups ─────────────────────────────────────────────────────────────
export async function openFollowups() {
  const out: { note: string; title: string; status: string; waitingOn: string; since: string; area: string }[] = [];
  for (const rel of await listNotes('Follow-ups')) {
    const { frontmatter: fm } = parseNote(await readNote(rel));
    const status = String(fm.status ?? 'open');
    if (status === 'done' || status === 'closed') continue;
    const since = fm.since instanceof Date ? fm.since.toISOString().slice(0, 10) : String(fm.since ?? '');
    out.push({
      note: rel, title: path.basename(rel, '.md'), status,
      waitingOn: String(fm.waiting_on ?? '').replace(/[[\]"]/g, ''), since, area: String(fm.area ?? ''),
    });
  }
  return out;
}

/** Add a dated log line to a follow-up and optionally change its status (open, waiting, done). */
export async function logFollowup(rel: string, log: string, status?: string, date = today()) {
  if (status) {
    const text = await readNote(rel);
    await writeNote(rel, /^status: .*$/m.test(text) ? text.replace(/^status: .*$/m, `status: ${status}`) : text);
  }
  await appendToNote(rel, `- ${date}: ${log}`, '## Log');
  return rel;
}

/** Last day anything happened on a follow-up: the newest dated "## Log" line, or its "since" date. */
export async function lastFollowupActivity(rel: string, since: string, asOf = today()): Promise<string> {
  const text = await readNote(rel);
  // Only the "## Log" section counts; a deadline listed elsewhere in the note is not activity.
  const log = /^## Log[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(text)?.[1] ?? '';
  const dates = [...log.matchAll(/^- (\d{4}-\d{2}-\d{2})\b/gm)].map(m => m[1]);
  const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
  return [since, ...dates].filter(d => d && isDate(d) && d <= asOf).sort().pop() ?? '';
}
