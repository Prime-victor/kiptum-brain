import { appendToNote, readNote } from './vault.js';
import { key, parsePlan } from './ledger.js';
import { config, today } from '../config.js';

/**
 * Spending ledger, next to the savings ledger: Ledger/spending-YYYY.md, one line per expense.
 * The optional budget comes from SPENDING_BUDGET in .env, same format as SAVINGS_PLAN:
 *   SPENDING_BUDGET="food=15000 lunch groceries; transport=8000 fare matatu uber; airtime=1000 data bundles"
 * Categories not in the budget are still logged; they just have no limit.
 */
const parsed = parsePlan(config.spendingBudget, 'SPENDING_BUDGET');
export const BUDGET: Record<string, number> = parsed.plan;
export const CATEGORIES = Object.keys(BUDGET);

export function normalizeCategory(s: string): string {
  const k = key(s).replace(/[^\w-]/g, '');
  return parsed.aliases[k] ?? (k || 'other');
}

const money = (n: number) => `${config.currency} ${Math.round(n).toLocaleString()}`;
const ledgerPath = (year: string) => `Ledger/spending-${year}.md`;

export interface Expense { date: string; category: string; amount: number; note: string }

export async function readExpenses(year = today().slice(0, 4)): Promise<Expense[]> {
  let text = '';
  try { text = await readNote(ledgerPath(year)); } catch { return []; }
  const out: Expense[] = [];
  for (const m of text.matchAll(/^- (\d{4}-\d{2}-\d{2}) \| ([\w-]+) \| (\d+(?:\.\d+)?) \|?(.*)$/gm)) {
    out.push({ date: m[1], category: normalizeCategory(m[2]), amount: Number(m[3]), note: m[4].trim() });
  }
  return out;
}

const prevMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};

/** Totals for a month (YYYY-MM) by category against the budget, plus last month up to the same day. */
export async function spendingSummary(month = today().slice(0, 7)) {
  const entries = (await readExpenses(month.slice(0, 4))).filter(e => e.date.startsWith(month));
  const byCat: Record<string, number> = Object.fromEntries(CATEGORIES.map(c => [c, 0]));
  for (const e of entries) byCat[e.category] = (byCat[e.category] ?? 0) + e.amount;
  const total = entries.reduce((s, e) => s + e.amount, 0);
  const budgetTotal = Object.values(BUDGET).reduce((a, b) => a + b, 0);

  // "Same point last month": when it's the current month, only count last month's days up to today's day.
  const prev = prevMonth(month);
  const cutDay = month === today().slice(0, 7) ? today().slice(8, 10) : '31';
  const prevTotal = (await readExpenses(prev.slice(0, 4)))
    .filter(e => e.date.startsWith(prev) && e.date.slice(8, 10) <= cutDay)
    .reduce((s, e) => s + e.amount, 0);

  const categories = Object.entries(byCat)
    .map(([category, spent]) => ({ category, spent, budget: BUDGET[category] ?? 0, left: (BUDGET[category] ?? 0) - spent }))
    .sort((a, b) => b.spent - a.spent);
  return { month, total, budgetTotal, prevTotal, categories, count: entries.length };
}

export function formatSpending(s: Awaited<ReturnType<typeof spendingSummary>>): string {
  if (!s.count && !CATEGORIES.length) return 'No spending logged yet. Try "/spent 450 food lunch", or set SPENDING_BUDGET in .env.';
  const icon = (spent: number, budget: number) => (!budget ? '•' : spent > budget ? '🔴' : spent >= budget * 0.8 ? '🟡' : '🟢');
  const lines = s.categories
    .filter(c => c.spent || c.budget)
    .map(c => `${icon(c.spent, c.budget)} ${c.category}: ${c.spent.toLocaleString()}${c.budget ? ` / ${c.budget.toLocaleString()}` : ''}`);
  return [
    `Spending ${s.month}: ${money(s.total)}${s.budgetTotal ? ` of ${s.budgetTotal.toLocaleString()} budget` : ''}`,
    ...lines,
    s.prevTotal ? `Same point last month: ${money(s.prevTotal)}` : '',
  ].filter(Boolean).join('\n');
}

/** Record an expense. Returns the line written and a warning when a category reaches 80% or goes over budget. */
export async function logExpense(category: string, amount: number, note = '', date = today()) {
  const cat = normalizeCategory(category);
  const line = `- ${date} | ${cat} | ${amount} | ${note}`.trimEnd();
  await appendToNote(ledgerPath(date.slice(0, 4)), line, '## Entries');
  let warning = '';
  const budget = BUDGET[cat];
  if (budget) {
    const spent = (await readExpenses(date.slice(0, 4)))
      .filter(e => e.date.startsWith(date.slice(0, 7)) && e.category === cat)
      .reduce((s, e) => s + e.amount, 0);
    if (spent > budget) warning = `🔴 ${cat} is over budget: ${money(spent)} of ${money(budget)}.`;
    else if (spent >= budget * 0.8) warning = `🟡 ${cat} is at ${Math.round((spent / budget) * 100)}% of budget (${money(budget - spent)} left).`;
  }
  return { line, category: cat, warning };
}

/** Total for one day, for the evening wrap. */
export async function spentOn(date = today()) {
  const items = (await readExpenses(date.slice(0, 4))).filter(e => e.date === date);
  return { date, total: items.reduce((s, e) => s + e.amount, 0), items };
}
