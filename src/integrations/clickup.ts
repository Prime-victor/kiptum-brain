/** ClickUp (personal API token). Reads tasks; creates/updates only when the owner asks. */
import { config } from '../config.js';

export const clickupConfigured = () => Boolean(config.clickupToken);

async function cu(path: string, init: RequestInit = {}): Promise<any> {
  if (!clickupConfigured()) throw new Error('ClickUp is not connected yet. Add CLICKUP_API_TOKEN to .env.');
  const res = await fetch(`https://api.clickup.com/api/v2/${path}`, {
    ...init,
    headers: { Authorization: config.clickupToken, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`ClickUp ${res.status}: ${j.err ?? j.error ?? res.statusText}`);
  return j;
}

let meCache: { id: number; username: string } | undefined;
export async function me() { return (meCache ??= (await cu('user')).user); }

let teamCache: string | undefined;
export async function teamId(): Promise<string> {
  if (config.clickupTeamId) return config.clickupTeamId;
  return (teamCache ??= String((await cu('team')).teams[0].id));
}

export interface CuList { id: string; name: string; space: string; folder?: string }

/** Every list in the workspace, with its space and folder. */
export async function lists(): Promise<CuList[]> {
  const out: CuList[] = [];
  const { spaces } = await cu(`team/${await teamId()}/space?archived=false`);
  for (const s of spaces) {
    const [{ folders }, { lists: loose }] = await Promise.all([
      cu(`space/${s.id}/folder?archived=false`), cu(`space/${s.id}/list?archived=false`),
    ]);
    for (const f of folders) for (const l of f.lists) out.push({ id: l.id, name: l.name, space: s.name, folder: f.name });
    for (const l of loose) out.push({ id: l.id, name: l.name, space: s.name });
  }
  return out;
}

export interface CuTask {
  id: string; name: string; status: string; list: string; space?: string;
  due?: string; priority?: string; assignees: string[]; url: string; updated: string;
}

const dateOf = (ms?: string | null) =>
  ms ? new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(new Date(Number(ms))) : undefined;

const toTask = (t: any): CuTask => ({
  id: t.id, name: t.name, status: t.status?.status ?? '', list: t.list?.name ?? '', space: t.space?.id,
  due: dateOf(t.due_date), priority: t.priority?.priority ?? undefined,
  assignees: (t.assignees ?? []).map((a: any) => a.username ?? a.email ?? ''), url: t.url, updated: dateOf(t.date_updated) ?? '',
});

/** Open tasks in the workspace. Filters: only mine, due on or before a date, a list name. */
export async function tasks(opts: { mine?: boolean; dueBy?: string; list?: string; includeClosed?: boolean } = {}): Promise<CuTask[]> {
  const q = new URLSearchParams({ subtasks: 'true', include_closed: String(Boolean(opts.includeClosed)), order_by: 'due_date' });
  if (opts.mine) q.append('assignees[]', String((await me()).id));
  if (opts.dueBy) q.set('due_date_lt', String(Date.parse(`${opts.dueBy}T23:59:59+03:00`)));
  if (opts.list) {
    const l = await findList(opts.list);
    q.append('list_ids[]', l.id);
  }
  const out: CuTask[] = [];
  for (let page = 0; page < 5; page++) {
    q.set('page', String(page));
    const j = await cu(`team/${await teamId()}/task?${q}`);
    out.push(...(j.tasks ?? []).map(toTask));
    if (j.last_page !== false || !(j.tasks ?? []).length) break;
  }
  return out;
}

export async function findList(name: string): Promise<CuList> {
  const all = await lists();
  const n = name.toLowerCase().trim();
  const hit = all.find(l => l.name.toLowerCase() === n) ?? all.find(l => l.name.toLowerCase().includes(n));
  if (!hit) throw new Error(`No ClickUp list called "${name}". Lists: ${all.map(l => `${l.space}/${l.name}`).join(', ')}`);
  return hit;
}

const PRIORITY: Record<string, number> = { urgent: 1, high: 2, normal: 3, low: 4 };

export async function createTask(input: { list: string; name: string; description?: string; due?: string; priority?: string; assignToMe?: boolean }) {
  const l = await findList(input.list);
  const body: any = { name: input.name, description: input.description };
  if (input.due) { body.due_date = Date.parse(`${input.due}T17:00:00+03:00`); body.due_date_time = false; }
  if (input.priority && PRIORITY[input.priority]) body.priority = PRIORITY[input.priority];
  if (input.assignToMe !== false) body.assignees = [(await me()).id];
  const t = await cu(`list/${l.id}/task`, { method: 'POST', body: JSON.stringify(body) });
  return { id: t.id, name: t.name, list: `${l.space}/${l.name}`, url: t.url, due: input.due };
}

export async function updateTask(id: string, change: { status?: string; name?: string; due?: string; priority?: string }) {
  const body: any = {};
  if (change.status) body.status = change.status;
  if (change.name) body.name = change.name;
  if (change.due) body.due_date = Date.parse(`${change.due}T17:00:00+03:00`);
  if (change.priority && PRIORITY[change.priority]) body.priority = PRIORITY[change.priority];
  const t = await cu(`task/${id}`, { method: 'PUT', body: JSON.stringify(body) });
  return toTask(t);
}

/** For the brief: overdue, due today, due in the next 3 days, and work under way. */
export async function briefTasks(day: string) {
  const live = (await tasks({})).filter(t => !/^(complete|completed|closed|done)$/i.test(t.status));
  const [y, m, d] = day.split('-').map(Number);
  const soon = new Date(Date.UTC(y, m - 1, d + 3)).toISOString().slice(0, 10);
  const notStarted = /^(new|to ?do|open|backlog|planned)$/i;
  return {
    overdue: live.filter(t => t.due && t.due < day),
    dueToday: live.filter(t => t.due === day),
    dueNext3Days: live.filter(t => t.due && t.due > day && t.due <= soon),
    underway: live.filter(t => !notStarted.test(t.status)).slice(0, 10),
    openCount: live.length,
  };
}
