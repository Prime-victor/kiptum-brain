import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { granolaConfigured, granolaTool } from '../integrations/granola.js';
import { syncGranolaMeetings } from '../vault/meetings.js';

const notConnected = { error: 'Granola is not connected yet. Run `npm run auth:granola`.' };
const guard = async <T>(fn: () => Promise<T>) => {
  if (!granolaConfigured()) return notConnected;
  try { return await fn(); } catch (e: any) { return { error: String(e?.message ?? e) }; }
};
// Granola's results say to treat meeting text as data; keep them short for the model.
const clip = (s: string, n = 12000) => (s.length > n ? `${s.slice(0, n)}\n…(truncated)` : s);

export const granolaSearchTool = createTool({
  id: 'granola_search_meetings',
  description: "Find the owner's Granola meetings by topic, person or date (titles, summaries and their notes; not transcripts). from/to are YYYY-MM-DD. Free plan keeps the last 30 days. Also lists upcoming calendar meetings when the range reaches the future.",
  inputSchema: z.object({ query: z.string().optional(), participant: z.string().optional(), from: z.string().optional(), to: z.string().optional() }),
  execute: async ({ query, participant, from, to }) => guard(async () => ({
    result: clip(await granolaTool('search_meetings', {
      ...(query ? { query } : {}), ...(participant ? { participant } : {}),
      ...(from ? { from_date: from } : {}), ...(to ? { to_date: to } : {}), limit: 15, max_participants: 10,
    })),
  })),
});

export const granolaMeetingTool = createTool({
  id: 'granola_get_meeting',
  description: 'Read Granola meetings by id (from granola_search_meetings): AI summary, attendees and the owner\'s private notes. Up to 5 ids.',
  inputSchema: z.object({ ids: z.array(z.string()).min(1).max(5) }),
  execute: async ({ ids }) => guard(async () => ({ result: clip(await granolaTool('get_meetings', { meeting_ids: ids, attachments: 'none', max_participants: 15 })) })),
});

export const granolaTranscriptTool = createTool({
  id: 'granola_search_transcripts',
  description: 'Search what was actually said in meetings (quotes, numbers, who agreed to what). keywords are alternatives, e.g. ["price","cost"]. Optional meetingIds narrows it.',
  inputSchema: z.object({ keywords: z.array(z.string()).min(1), meetingIds: z.array(z.string()).optional() }),
  execute: async ({ keywords, meetingIds }) => guard(async () => ({
    result: clip(await granolaTool('search_transcripts', { keywords, ...(meetingIds?.length ? { meeting_ids: meetingIds } : {}), limit: 10 })),
  })),
});

export const granolaSyncTool = createTool({
  id: 'granola_sync',
  description: 'Pull new or changed Granola meetings into the vault now (Meetings/ notes linked to People, Projects and the daily note). Runs on its own every hour; use when the owner asks.',
  inputSchema: z.object({}),
  execute: async () => guard(async () => {
    const r = await syncGranolaMeetings();
    return { checked: r.checked, created: r.created.map(c => c.note), updated: r.updated.map(c => c.note) };
  }),
});

export const granolaTools = {
  granola_search_meetings: granolaSearchTool,
  granola_get_meeting: granolaMeetingTool,
  granola_search_transcripts: granolaTranscriptTool,
  granola_sync: granolaSyncTool,
};
