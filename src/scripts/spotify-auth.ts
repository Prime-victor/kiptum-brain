/** One-time Spotify sign-in (PKCE, no client secret). Saves a refresh token to SPOTIFY_TOKEN_PATH. */
import crypto from 'node:crypto';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { config } from '../config.js';
import { SPOTIFY_REDIRECT, SPOTIFY_SCOPES, saveToken } from '../integrations/spotify.js';

if (!config.spotifyClientId) {
  console.error('Add SPOTIFY_CLIENT_ID to .env first (from your app at developer.spotify.com/dashboard).');
  process.exit(1);
}

const verifier = crypto.randomBytes(64).toString('base64url').slice(0, 96);
const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
const state = crypto.randomBytes(16).toString('hex');
const redirect = new URL(SPOTIFY_REDIRECT);

const url = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
  client_id: config.spotifyClientId, response_type: 'code', redirect_uri: SPOTIFY_REDIRECT,
  code_challenge_method: 'S256', code_challenge: challenge, state, scope: SPOTIFY_SCOPES.join(' '),
});

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url ?? '/', SPOTIFY_REDIRECT);
  if (u.pathname !== redirect.pathname) { res.end('Waiting for Spotify…'); return; }
  const done = (msg: string) => { res.end(msg); server.close(); };
  if (u.searchParams.get('state') !== state) return done('Sign-in failed: state mismatch. Run npm run auth:spotify again.');
  const err = u.searchParams.get('error');
  if (err) { console.error('Spotify said:', err); return done(`Sign-in failed: ${err}`); }
  try {
    const r = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: u.searchParams.get('code') ?? '',
        redirect_uri: SPOTIFY_REDIRECT, client_id: config.spotifyClientId, code_verifier: verifier }),
    });
    const j: any = await r.json();
    if (!r.ok) throw new Error(j.error_description ?? j.error ?? String(r.status));
    saveToken(j);
    console.log(`✅ Saved Spotify token to ${config.spotifyTokenPath}`);
    done('Kiptum Brain is connected to Spotify. You can close this tab.');
  } catch (e: any) {
    console.error(e);
    done('Sign-in failed: ' + e.message);
  }
});

server.listen(Number(redirect.port), '127.0.0.1', () => {
  console.log('Opening Spotify sign-in in your browser. If it does not open, visit:\n' + url);
  if (process.platform === 'win32') execFile('rundll32', ['url.dll,FileProtocolHandler', url]);
  else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
});
server.on('error', e => { console.error(`Port ${redirect.port} is busy: ${e.message}`); process.exit(1); });
