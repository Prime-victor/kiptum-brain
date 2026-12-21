/** Nightly: commit and push the vault (its own git repo) if anything changed. No LLM. */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { config, today } from '../config.js';

const run = promisify(execFile);
const git = (...args: string[]) => run('git', args, { cwd: config.vaultDir, windowsHide: true, timeout: 120_000 });

export const vaultIsRepo = () => fs.existsSync(path.join(config.vaultDir, '.git'));

export async function backupVault(): Promise<{ changed: number; pushed: boolean; message?: string }> {
  if (!vaultIsRepo()) return { changed: 0, pushed: false, message: 'vault is not a git repo' };
  await git('add', '-A');
  const { stdout } = await git('status', '--porcelain');
  const changed = stdout.split('\n').filter(Boolean).length;
  if (changed) {
    const msg = `Vault backup ${today()}: ${changed} file${changed === 1 ? '' : 's'} changed`;
    await git('commit', '-q', '-m', msg);
  }
  // Push even with nothing new, in case an earlier push failed (e.g. offline).
  const ahead = (await git('rev-list', '--count', '@{u}..HEAD').catch(() => ({ stdout: '1' }))).stdout.trim();
  if (ahead === '0') return { changed, pushed: false };
  await git('push', '-q');
  return { changed, pushed: true };
}
