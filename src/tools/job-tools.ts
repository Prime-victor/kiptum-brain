import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { fmDate, listNotes, parseNote, readNote } from '../vault/vault.js';
import { setLeadStatus } from '../jobs-scout/scout.js';

export const jobLeadsTool = createTool({
  id: 'job_leads',
  description: 'List job leads found by the job scout, with status (new, applied, interview, offer, skipped, rejected), fit and pay.',
  inputSchema: z.object({ status: z.string().optional() }),
  execute: async ({ status }) => {
    const leads = [];
    for (const note of await listNotes('Jobs/Leads')) {
      const { frontmatter: fm } = parseNote(await readNote(note));
      if (status && fm.status !== status) continue;
      leads.push({ note, status: fm.status, fit: fm.fit, company: fm.company, salary: fm.salary, url: fm.url, found: fmDate(fm.found) });
    }
    return { leads };
  },
});

export const updateJobLeadTool = createTool({
  id: 'update_job_lead',
  description: 'Change a job lead status (applied, interview, offer, rejected, skipped) and log what happened.',
  inputSchema: z.object({
    note: z.string(), status: z.enum(['new', 'applied', 'interview', 'offer', 'rejected', 'skipped']), log: z.string(),
  }),
  execute: async ({ note, status, log }) => { await setLeadStatus(note, status, log); return { saved: note, status }; },
});

export const jobTools = { jobLeadsTool, updateJobLeadTool };
