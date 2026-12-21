/**
 * Spotify (read-only): recently played, now playing, top artists/tracks.
 * PKCE sign-in (no client secret): `npm run auth:spotify`.
 * Plays are collected into data/spotify-plays.json, because Spotify only remembers the last 50.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

export const SPOTIFY_SCOPES = ['user-read-recently-played', 'user-top-read', 'user-read-currently-playing'];
export const SPOTIFY_REDIRECT = 'http://127.0.0.1:8888/callback';

const tokenPath = () => config.spotifyTokenPath;
const playsPath = () => path.join(config.dataDir, 'spotify-plays.json');

export const spotifyConfigured = () => Boolean(config.spotifyClientId) && fs.existsSync(tokenPath());

interface Token { access_token: string; refresh_token: string; expires_at: number; scope?: string }

export function saveToken(t: { access_token: string; refresh_token?: string; expires_in: number; scope?: string }, prev?: Token) {
  const tok: Token = {
    access_token: t.access_token,
    refresh_token: t.refresh_token ?? prev?.refresh_token ?? '', // Spotify may rotate the refresh token
    expires_at: Date.now() + (t.expires_in - 60) * 1000,
    scope: t.scope ?? prev?.scope,
  };
  fs.mkdirSync(path.dirname(tokenPath()), { recursive: true });
  fs.writeFileSync(tokenPath(), JSON.stringify(tok, null, 2));
  return tok;
}

async function accessToken(): Promise<string> {
  if (!spotifyConfigured()) throw new Error('Spotify is not connected yet. Run `npm run auth:spotify`.');
  const tok: Token = JSON.parse(fs.readFileSync(tokenPath(), 'utf8'));
  if (Date.now() < tok.expires_at) return tok.access_token;
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: config.spotifyClientId }),
  });
  const j: any = await res.json();
  if (!res.ok) throw new Error(`Spotify sign-in expired (${j.error_description ?? j.error ?? res.status}). Run \`npm run auth:spotify\`.`);
  return saveToken(j, tok).access_token;
}

async function api(pathAndQuery: string): Promise<any> {
  const res = await fetch(`https://api.spotify.com/v1${pathAndQuery}`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  if (res.status === 204) return null; // nothing playing
  if (res.status === 429) throw new Error(`Spotify rate limit, retry after ${res.headers.get('retry-after') ?? '?'}s`);
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Spotify ${res.status}: ${j?.error?.message ?? res.statusText}`);
  return j;
}

export interface Play { playedAt: string; track: string; artists: string[]; album: string; durationMs: number; id: string }

const toPlay = (i: any): Play => ({
  playedAt: i.played_at, id: i.track?.id ?? '', track: i.track?.name ?? '?',
  artists: (i.track?.artists ?? []).map((a: any) => a.name), album: i.track?.album?.name ?? '', durationMs: i.track?.duration_ms ?? 0,
});

export async function recentlyPlayed(afterMs?: number): Promise<Play[]> {
  const j = await api(`/me/player/recently-played?limit=50${afterMs ? `&after=${afterMs}` : ''}`);
  return (j?.items ?? []).map(toPlay);
}

export async function nowPlaying() {
  const j = await api('/me/player/currently-playing');
  if (!j?.item) return { playing: false };
  const it = j.item;
  return {
    playing: Boolean(j.is_playing), type: j.currently_playing_type,
    track: it.name, artists: (it.artists ?? []).map((a: any) => a.name), album: it.album?.name ?? it.show?.name,
    progress: `${Math.round((j.progress_ms ?? 0) / 60000)}/${Math.round((it.duration_ms ?? 0) / 60000)} min`,
  };
}

export type TopRange = 'short_term' | 'medium_term' | 'long_term';
export async function topItems(type: 'artists' | 'tracks', range: TopRange = 'short_term', limit = 10) {
  const j = await api(`/me/top/${type}?time_range=${range}&limit=${limit}`);
  return (j?.items ?? []).map((x: any) => type === 'artists'
    ? { name: x.name, genres: (x.genres ?? []).slice(0, 3) }
    : { name: x.name, artists: (x.artists ?? []).map((a: any) => a.name) });
}

// ── Local play log ───────────────────────────────────────────────────────────
function loadPlays(): Play[] {
  try { return JSON.parse(fs.readFileSync(playsPath(), 'utf8')); } catch { return []; }
}

/** Fetch new plays since the last one we saved. Keeps about 400 days. */
export async function collectPlays(): Promise<number> {
  const plays = loadPlays();
  const last = plays.length ? Date.parse(plays[plays.length - 1].playedAt) : undefined;
  const fresh = (await recentlyPlayed(last)).filter(p => !last || Date.parse(p.playedAt) > last);
  if (!fresh.length) return 0;
  const seen = new Set(plays.map(p => p.playedAt));
  const merged = [...plays, ...fresh.filter(p => !seen.has(p.playedAt))]
    .sort((a, b) => a.playedAt.localeCompare(b.playedAt))
    .filter(p => Date.parse(p.playedAt) > Date.now() - 400 * 86_400_000);
  fs.mkdirSync(path.dirname(playsPath()), { recursive: true });
  fs.writeFileSync(playsPath(), JSON.stringify(merged));
  return merged.length - plays.length;
}

const localDate = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: config.timezone }).format(new Date(iso));
const localHour = (iso: string) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, hour: '2-digit', hour12: false }).format(new Date(iso)));

/** Listening summary for local dates from..to (YYYY-MM-DD, inclusive). */
export function listeningSummary(from: string, to = from, topN = 5) {
  const plays = loadPlays().filter(p => { const d = localDate(p.playedAt); return d >= from && d <= to; });
  const count = <T extends string>(xs: T[]) => {
    const m = new Map<T, number>(); xs.forEach(x => m.set(x, (m.get(x) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const hours = plays.map(p => localHour(p.playedAt));
  const parts = { morning: hours.filter(h => h >= 5 && h < 12).length, afternoon: hours.filter(h => h >= 12 && h < 17).length,
    evening: hours.filter(h => h >= 17 && h < 22).length, lateNight: hours.filter(h => h >= 22 || h < 5).length };
  return {
    from, to, plays: plays.length,
    minutes: Math.round(plays.reduce((s, p) => s + p.durationMs, 0) / 60000),
    topArtists: count(plays.flatMap(p => p.artists.slice(0, 1))).slice(0, topN).map(([name, n]) => ({ name, plays: n })),
    topTracks: count(plays.map(p => `${p.track} by ${p.artists[0] ?? '?'}`)).slice(0, topN).map(([name, n]) => ({ name, plays: n })),
    whenYouListened: parts,
    note: 'Built from plays collected every 30 minutes; minutes are track lengths, so skips count as full plays.',
  };
}

/** Markdown block for a daily note, or '' if nothing was played. */
export function dailyListeningMarkdown(date: string): string {
  const s = listeningSummary(date);
  if (!s.plays) return '';
  const h = Math.floor(s.minutes / 60), m = s.minutes % 60;
  return [
    `- ${s.plays} tracks, about ${h ? `${h}h ` : ''}${m}m`,
    `- Top artists: ${s.topArtists.map(a => `${a.name} (${a.plays})`).join(', ')}`,
    `- On repeat: ${s.topTracks.filter(t => t.plays > 1).map(t => `${t.name} (${t.plays}×)`).join(', ') || 'nothing'}`,
  ].join('\n');
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const hm = (min: number) => `${Math.floor(min / 60) ? `${Math.floor(min / 60)}h ` : ''}${min % 60}m`;

/** Full note for Music/YYYY-MM.md, or '' if nothing was played that month. */
export function monthlyMusicMarkdown(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const from = `${month}-01`, to = `${month}-${String(last).padStart(2, '0')}`;
  const s = listeningSummary(from, to, 10);
  if (!s.plays) return '';
  const days = Array.from({ length: last }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)
    .map(d => ({ d, s: listeningSummary(d, d, 1) })).filter(x => x.s.plays);
  const w = s.whenYouListened, pct = (n: number) => `${Math.round((100 * n) / s.plays)}%`;
  return [
    '---', 'type: music', `month: "${month}"`, `tracks: ${s.plays}`, `minutes: ${s.minutes}`, '---',
    `# Music: ${MONTHS[m - 1]} ${y}`, '',
    `- **${s.plays} tracks**, about **${hm(s.minutes)}**, over ${days.length} day${days.length === 1 ? '' : 's'}`,
    `- When: morning ${pct(w.morning)}, afternoon ${pct(w.afternoon)}, evening ${pct(w.evening)}, late night ${pct(w.lateNight)}`, '',
    '## Top artists', ...s.topArtists.map((a, i) => `${i + 1}. ${a.name} (${a.plays})`), '',
    '## Top tracks', ...s.topTracks.map((t, i) => `${i + 1}. ${t.name} (${t.plays})`), '',
    '## By day', ...days.map(x => `- [[${x.d}]]: ${x.s.plays} tracks, ${hm(x.s.minutes)}, mostly ${x.s.topArtists[0]?.name ?? '?'}`), '',
    '> Rebuilt every night at 23:55 from your Spotify plays. Edits here get overwritten: put your own thoughts in daily notes.',
  ].join('\n');
}
