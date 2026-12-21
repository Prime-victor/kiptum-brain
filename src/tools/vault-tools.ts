import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import {
  appendToNote, ensureDaily, exists, listNotes, openFollowups, readNote, searchVault, writeNote,
} from '../vault/vault.js';
import { DESTINATIONS, formatSummary, logContribution, normalizeDestination, savingsSummary } from '../vault/ledger.js';
import { today } from '../config.js';

export const readNoteTool = createTool({
  id: 'read_note',
  description: 'Read a note from the Obsidian vault by its vault-relative path, e.g. "Goals/Finance.md".',
  inputSchema: z.object({ path: z.string() }),
  execute: async ({ path }) => {
    try { return { path, content: await readNote(path) }; }
    catch { return { path, error: 'Note not found. Use list_notes or search_vault to find it.' }; }
  },
});

export const writeNoteTool = createTool({
  id: 'write_note',
  description:
    'Create a note, or replace one entirely. Use Obsidian markdown, YAML frontmatter and [[wikilinks]] to People/Projects/Goals. ' +
    'Before overwriting an existing note, read it first and keep what is there unless the user asked to change it. Prefer append_to_note for adding info.',
  inputSchema: z.object({ path: z.string(), content: z.string(), overwrite: z.boolean().default(false) }),
  execute: async ({ path, content, overwrite }) => {
    if (!overwrite && (await exists(path))) {
      return { error: `${path} already exists. Read it and use append_to_note, or pass overwrite=true.` };
    }
    return { saved: await writeNote(path, content) };
  },
});

export const appendToNoteTool = createTool({
  id: 'append_to_note',
  description:
    'Append text to a note (creates it if missing). Optionally give a heading like "## Log" to append inside that section. ' +
    'Use this to add log lines, interactions, captured thoughts and updates.',
  inputSchema: z.object({ path: z.string(), text: z.string(), heading: z.string().optional() }),
  execute: async ({ path, text, heading }) => ({ saved: await appendToNote(path, text, heading) }),
});

export const listNotesTool = createTool({
  id: 'list_notes',
  description: 'List notes in the vault, optionally within a folder such as "People", "Follow-ups", "Goals", "Daily".',
  inputSchema: z.object({ folder: z.string().optional() }),
  execute: async ({ folder }) => ({ notes: await listNotes(folder ?? '') }),
});

export const searchVaultTool = createTool({
  id: 'search_vault',
  description: 'Keyword search across all notes. Returns matching notes ranked, with matching lines.',
  inputSchema: z.object({ query: z.string() }),
  execute: async ({ query }) => ({ results: await searchVault(query) }),
});

export const captureTool = createTool({
  id: 'capture_to_daily',
  description: "Add a captured thought, event or note to today's daily note (under ## Captured). Use for quick things the user tells you.",
  inputSchema: z.object({ text: z.string() }),
  execute: async ({ text }) => {
    const rel = await ensureDaily();
    const time = new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    await appendToNote(rel, `- ${time} ${text}`, '## Captured');
    return { saved: rel };
  },
});

export const followupsTool = createTool({
  id: 'list_followups',
  description: 'List open follow-ups (things the user is waiting on or must chase), with who and since when.',
  inputSchema: z.object({}),
  execute: async () => ({ today: today(), followups: await openFollowups() }),
});

export const createFollowupTool = createTool({
  id: 'create_followup',
  description: 'Create a follow-up note for something the user must chase or is waiting on.',
  inputSchema: z.object({
    title: z.string().describe('Short title, used as filename'),
    waitingOn: z.string().describe('Person/org, or "me" if the user must act'),
    area: z.string().default('general'),
    details: z.string(),
  }),
  execute: async ({ title, waitingOn, area, details }) => {
    const safe = title.replace(/[\\/:*?"<>|#^[\]]/g, '').trim();
    const rel = `Follow-ups/${safe}.md`;
    if (await exists(rel)) return { error: `${rel} exists, append to its ## Log instead.` };
    const who = waitingOn === 'me' ? 'me' : `"[[${waitingOn}]]"`;
    await writeNote(rel,
      `---\ntype: followup\nstatus: open\nwaiting_on: ${who}\nsince: ${today()}\narea: ${area}\n---\n# ${safe}\n\n${details}\n\n## Log\n- ${today()}: Created.\n`);
    return { saved: rel };
  },
});

export const closeFollowupTool = createTool({
  id: 'update_followup',
  description: 'Add a log entry to a follow-up and optionally change its status (open, waiting, done).',
  inputSchema: z.object({ path: z.string(), log: z.string(), status: z.enum(['open', 'waiting', 'done']).optional() }),
  execute: async ({ path, log, status }) => {
    let text = await readNote(path);
    if (status) text = text.replace(/^status: .*$/m, `status: ${status}`);
    await writeNote(path, text);
    await appendToNote(path, `- ${today()}: ${log}`, '## Log');
    return { saved: path, status };
  },
});

export const logSavingsTool = createTool({
  id: 'log_savings',
  description: `Record a savings contribution in the ledger. Destinations (from SAVINGS_PLAN): ${DESTINATIONS.join(', ') || 'none set yet'}.`,
  inputSchema: z.object({
    destination: z.string(), amount: z.number().positive(), note: z.string().optional(),
    date: z.string().optional().describe('YYYY-MM-DD, defaults to today'),
  }),
  execute: async ({ destination, amount, note, date }) => {
    const dest = normalizeDestination(destination);
    if (!dest) return { error: `Unknown destination "${destination}". Use one of: ${DESTINATIONS.join(', ')}` };
    const line = await logContribution(dest, amount, note ?? '', date ?? today());
    return { logged: line, summary: formatSummary(await savingsSummary((date ?? today()).slice(0, 7))) };
  },
});

export const savingsSummaryTool = createTool({
  id: 'savings_summary',
  description: 'Get savings progress for a month (YYYY-MM, default this month) against the monthly savings plan, plus year-to-date.',
  inputSchema: z.object({ month: z.string().optional() }),
  execute: async ({ month }) => {
    const s = await savingsSummary(month);
    return { ...s, text: formatSummary(s) };
  },
});

export const vaultTools = {
  readNoteTool, writeNoteTool, appendToNoteTool, listNotesTool, searchVaultTool, captureTool,
  followupsTool, createFollowupTool, closeFollowupTool, logSavingsTool, savingsSummaryTool,
};
