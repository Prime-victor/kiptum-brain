/**
 * Granola via its official MCP server (https://mcp.granola.ai/mcp), OAuth sign-in once
 * with `npm run auth:granola`. Works on the free plan (last 30 days of meetings).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import { config } from '../config.js';

export const GRANOLA_MCP_URL = 'https://mcp.granola.ai/mcp';
export const GRANOLA_REDIRECT = 'http://127.0.0.1:8890/callback';
const statePath = () => config.granolaTokenPath;

type Saved = Record<string, any>;
const load = (): Saved => { try { return JSON.parse(fs.readFileSync(statePath(), 'utf8')); } catch { return {}; } };
const save = (patch: Saved) => {
  fs.mkdirSync(path.dirname(statePath()), { recursive: true });
  fs.writeFileSync(statePath(), JSON.stringify({ ...load(), ...patch }, null, 2));
};

export const granolaConfigured = () => Boolean(load().tokens?.refresh_token || load().tokens?.access_token);

/** Stores OAuth state in secrets/granola-oauth.json. Opens the browser only when interactive. */
export class GranolaAuth implements OAuthClientProvider {
  constructor(private interactive = false) {}
  get redirectUrl() { return GRANOLA_REDIRECT; }
  get clientMetadata() {
    return {
      client_name: 'Kiptum Brain', redirect_uris: [GRANOLA_REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none',
    };
  }
  clientInformation() { return load().client; }
  saveClientInformation(client: any) { save({ client }); }
  tokens() { return load().tokens; }
  saveTokens(tokens: any) { save({ tokens }); }
  saveCodeVerifier(verifier: string) { save({ verifier }); }
  codeVerifier() { return load().verifier as string; }
  saveDiscoveryState(discovery: any) { save({ discovery }); }
  discoveryState() { return load().discovery; }
  invalidateCredentials(scope: string) {
    const s = load();
    if (scope === 'all' || scope === 'tokens') delete s.tokens;
    if (scope === 'all' || scope === 'client') delete s.client;
    if (scope === 'all' || scope === 'verifier') delete s.verifier;
    if (scope === 'all' || scope === 'discovery') delete s.discovery;
    fs.writeFileSync(statePath(), JSON.stringify(s, null, 2));
  }
  redirectToAuthorization(url: URL) {
    if (!this.interactive) throw new Error('Granola sign-in expired. Run `npm run auth:granola`.');
    console.log('Opening Granola sign-in in your browser. If it does not open, visit:\n' + url.toString());
    if (process.platform === 'win32') execFile('rundll32', ['url.dll,FileProtocolHandler', url.toString()]);
    else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url.toString()]);
  }
}

export function newTransport(auth: GranolaAuth) {
  return new StreamableHTTPClientTransport(new URL(GRANOLA_MCP_URL), { authProvider: auth });
}

/** Run fn with a connected Granola MCP client, then close it. */
export async function withGranola<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const client = new Client({ name: 'kiptum-brain', version: '0.1.0' });
  await client.connect(newTransport(new GranolaAuth(false)));
  try { return await fn(client); } finally { await client.close().catch(() => {}); }
}

/** Call a Granola tool and return its text output. */
export async function granolaTool(name: string, args: Record<string, unknown> = {}): Promise<string> {
  return withGranola(async c => {
    const r: any = await c.callTool({ name, arguments: args });
    const text = (r.content ?? []).filter((x: any) => x.type === 'text').map((x: any) => x.text).join('\n');
    if (r.isError) throw new Error(`Granola ${name}: ${text.slice(0, 300)}`);
    return text;
  });
}
