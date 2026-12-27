/** Nightly: commit the vault (its own git repo), merge edits pushed from other devices, and push. No LLM. */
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
  // Merge what other devices (e.g. Obsidian on the phone) pushed; otherwise our push is rejected.
  if (await git('rev-parse', '--abbrev-ref', '@{u}').then(() => true, () => false)) {
    await git('fetch', '-q');
    try {
      await git('merge', '-q', '--no-edit', '@{u}');
    } catch (e: any) {
      const conflicts = (await git('diff', '--name-only', '--diff-filter=U')).stdout.trim();
      // Never leave conflict markers in notes the agent reads.
      await git('merge', '--abort').catch(() => {});
      if (conflicts) throw new Error(`same lines edited here and on another device: ${conflicts.split('\n').join(', ')}`);
      throw e;
    }
  }
  // Push even with nothing new, in case an earlier push failed (e.g. offline).
  const ahead = (await git('rev-list', '--count', '@{u}..HEAD').catch(() => ({ stdout: '1' }))).stdout.trim();
  if (ahead === '0') return { changed, pushed: false };
  await git('push', '-q');
  return { changed, pushed: true };
}
