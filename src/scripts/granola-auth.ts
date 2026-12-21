/** One-time Granola sign-in (OAuth through its MCP server). Saves tokens to secrets/granola-oauth.json. */
import http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { GRANOLA_REDIRECT, GranolaAuth, newTransport } from '../integrations/granola.js';

const redirect = new URL(GRANOLA_REDIRECT);
const auth = new GranolaAuth(true);

const codePromise = new Promise<string>((resolve, reject) => {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', GRANOLA_REDIRECT);
    if (u.pathname !== redirect.pathname) { res.end('Waiting for Granola…'); return; }
    const code = u.searchParams.get('code');
    const err = u.searchParams.get('error');
    res.end(code ? 'Kiptum Brain is connected to Granola. You can close this tab.' : `Sign-in failed: ${err ?? 'no code'}`);
    server.close();
    code ? resolve(code) : reject(new Error(err ?? 'no code'));
  });
  server.on('error', reject);
  server.listen(Number(redirect.port), '127.0.0.1');
});

async function connect() {
  const client = new Client({ name: 'kiptum-brain', version: '0.1.0' });
  const transport = newTransport(auth);
  try {
    await client.connect(transport);
    return client;
  } catch (e) {
    if (!(e instanceof UnauthorizedError)) throw e;
    const code = await codePromise; // browser was opened by the auth provider
    await transport.finishAuth(code);
    const again = new Client({ name: 'kiptum-brain', version: '0.1.0' });
    await again.connect(newTransport(auth));
    return again;
  }
}

const client = await connect();
const { tools } = await client.listTools();
console.log(`✅ Connected to Granola. ${tools.length} tools: ${tools.map(t => t.name).join(', ')}`);
await client.close();
process.exit(0);
