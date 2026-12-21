/** One-time Google sign-in: opens a browser, saves a refresh token to GOOGLE_TOKEN_PATH. */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { google } from 'googleapis';
import { config } from '../config.js';
import { GOOGLE_SCOPES, loadClientSecrets } from '../integrations/google.js';

if (!fs.existsSync(config.googleCredentialsPath)) {
  console.error(`Put your Google OAuth "Desktop app" client JSON at ${config.googleCredentialsPath}`);
  process.exit(1);
}
const { clientId, clientSecret } = loadClientSecrets();

const server = http.createServer();
server.listen(0, '127.0.0.1', () => {
  const port = (server.address() as any).port;
  const redirect = `http://127.0.0.1:${port}`;
  const client = new google.auth.OAuth2(clientId, clientSecret, redirect);
  const url = client.generateAuthUrl({ access_type: 'offline', prompt: 'consent', scope: GOOGLE_SCOPES });

  server.on('request', async (req, res) => {
    const code = new URL(req.url ?? '/', redirect).searchParams.get('code');
    if (!code) { res.end('Waiting for Google…'); return; }
    try {
      const { tokens } = await client.getToken(code);
      fs.mkdirSync(path.dirname(config.googleTokenPath), { recursive: true });
      fs.writeFileSync(config.googleTokenPath, JSON.stringify(tokens, null, 2));
      res.end('Kiptum Brain is connected to Google. You can close this tab.');
      console.log(`✅ Saved token to ${config.googleTokenPath}`);
    } catch (e: any) {
      res.end('Sign-in failed: ' + e.message);
      console.error(e);
    } finally {
      server.close();
    }
  });

  console.log('Opening Google sign-in in your browser. If it does not open, visit:\n' + url);
  // No shell: cmd.exe would expand the %XX escapes in the URL and Google answers 400.
  if (process.platform === 'win32') execFile('rundll32', ['url.dll,FileProtocolHandler', url]);
  else execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
});
