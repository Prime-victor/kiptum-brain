import { appendToNote, readNote } from './vault.js';
import { config, today } from '../config.js';

/**
 * Savings ledger. The monthly plan comes from SAVINGS_PLAN in .env, e.g.
 *   SAVINGS_PLAN="sacco=4000; im-bank=3000 i&m im bank; mmf=3000 money-market"
 * Each entry is name=amount, optionally followed by other words that mean the same destination.
 */
export type Destination = string;

export const key = (s: string) => s.toLowerCase().trim().replace(/\s+/g, '-');

export function parsePlan(raw: string, label = 'SAVINGS_PLAN') {
  const plan: Record<string, number> = {};
  const aliases: Record<string, string> = {};
  for (const part of raw.split(';').map(s => s.trim()).filter(Boolean)) {
    const m = part.match(/^([^=\s]+)\s*=\s*([\d,_]+)\s*(.*)$/);
    if (!m) { console.warn(`[ledger] ignoring ${label} entry "${part}" (expected name=amount)`); continue; }
    const name = key(m[1]);
    plan[name] = Number(m[2].replace(/[,_]/g, ''));
    aliases[name] = name;
    for (const a of m[3].split(/[\s,|]+/).filter(Boolean)) aliases[key(a)] = name;
  }
  return { plan, aliases };
}

const parsed = parsePlan(config.savingsPlan);
export const MONTHLY_PLAN: Record<Destination, number> = parsed.plan;
export const DESTINATIONS: Destination[] = Object.keys(MONTHLY_PLAN);
export const MONTHLY_TOTAL = Object.values(MONTHLY_PLAN).reduce((a, b) => a + b, 0);
export const savingsConfigured = () => DESTINATIONS.length > 0;
const money = (n: number) => `${config.currency} ${n.toLocaleString()}`;

export function normalizeDestination(s: string): Destination | undefined {
  return parsed.aliases[key(s)];
}

const ledgerPath = (year: string) => `Ledger/savings-${year}.md`;

export interface Entry { date: string; dest: Destination; amount: number; note: string }

export async function logContribution(dest: Destination, amount: number, note = '', date = today()) {
  const line = `- ${date} | ${dest} | ${amount} | ${note}`.trimEnd();
  await appendToNote(ledgerPath(date.slice(0, 4)), line, '## Entries');
  return line;
}

export async function readEntries(year = today().slice(0, 4)): Promise<Entry[]> {
  let text = '';
  try { text = await readNote(ledgerPath(year)); } catch { return []; }
  const out: Entry[] = [];
  for (const m of text.matchAll(/^- (\d{4}-\d{2}-\d{2}) \| ([\w-]+) \| (\d+(?:\.\d+)?) \|?(.*)$/gm)) {
    const dest = normalizeDestination(m[2]) ?? m[2];
    out.push({ date: m[1], dest, amount: Number(m[3]), note: m[4].trim() });
  }
  return out;
}

/** Summary for a month (YYYY-MM) and the year to date. */
export async function savingsSummary(month = today().slice(0, 7)) {
  const entries = await readEntries(month.slice(0, 4));
  const monthEntries = entries.filter(e => e.date.startsWith(month));
  const byDestDone: Record<string, number> = Object.fromEntries(DESTINATIONS.map(d => [d, 0]));
  for (const e of monthEntries) byDestDone[e.dest] = (byDestDone[e.dest] ?? 0) + e.amount;
  const ytd = entries.reduce((s, e) => s + e.amount, 0);
  const monthTotal = monthEntries.reduce((s, e) => s + e.amount, 0);
  const byDest = Object.keys(byDestDone).map(d => {
    const planned = MONTHLY_PLAN[d] ?? 0;
    return { dest: d, planned, done: byDestDone[d], left: Math.max(0, planned - byDestDone[d]) };
  });
  return { month, monthTotal, monthTarget: MONTHLY_TOTAL, byDest, ytd, yearTarget: MONTHLY_TOTAL * 12 };
}

export function formatSummary(s: Awaited<ReturnType<typeof savingsSummary>>): string {
  if (!savingsConfigured() && !s.monthTotal) return 'No savings plan yet: set SAVINGS_PLAN in .env (e.g. "sacco=4000; mmf=3000").';
  const lines = s.byDest.map(d => `${d.done >= d.planned ? '✅' : '⬜'} ${d.dest}: ${d.done.toLocaleString()} / ${d.planned.toLocaleString()}`);
  return [
    `Savings ${s.month}: ${money(s.monthTotal)} / ${s.monthTarget.toLocaleString()}`,
    ...lines,
    `Year to date: ${money(s.ytd)} / ${s.yearTarget.toLocaleString()}`,
  ].join('\n');
}
