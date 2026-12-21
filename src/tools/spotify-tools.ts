import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { collectPlays, listeningSummary, nowPlaying, spotifyConfigured, topItems } from '../integrations/spotify.js';
import { today } from '../config.js';

const notConnected = { error: 'Spotify is not connected yet. Add SPOTIFY_CLIENT_ID to .env and run `npm run auth:spotify`.' };
const guard = async <T>(fn: () => Promise<T>) => {
  try { return await fn(); } catch (e: any) { return { error: String(e?.message ?? e) }; }
};

export const nowPlayingTool = createTool({
  id: 'spotify_now_playing',
  description: "What the owner is playing on Spotify right now.",
  inputSchema: z.object({}),
  execute: async () => spotifyConfigured() ? guard(nowPlaying) : notConnected,
});

export const listeningTool = createTool({
  id: 'spotify_listening',
  description: 'Summary of what the owner listened to on Spotify between two dates (YYYY-MM-DD, inclusive; default today): ' +
    'number of tracks, approximate minutes, top artists and tracks, time of day.',
  inputSchema: z.object({ from: z.string().optional(), to: z.string().optional() }),
  execute: async ({ from, to }) => {
    if (!spotifyConfigured()) return notConnected;
    return guard(async () => {
      await collectPlays().catch(() => 0); // pick up the latest plays first
      return listeningSummary(from ?? today(), to ?? from ?? today());
    });
  },
});

export const topTool = createTool({
  id: 'spotify_top',
  description: "the owner's top Spotify artists or tracks. range: short_term (about 4 weeks), medium_term (6 months), long_term (about a year).",
  inputSchema: z.object({
    type: z.enum(['artists', 'tracks']),
    range: z.enum(['short_term', 'medium_term', 'long_term']).optional(),
  }),
  execute: async ({ type, range }) => spotifyConfigured() ? guard(async () => ({ top: await topItems(type, range ?? 'short_term') })) : notConnected,
});

export const spotifyTools = { nowPlayingTool, listeningTool, topTool };
