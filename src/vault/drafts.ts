import { today } from '../config.js';
import { exists, writeNote } from './vault.js';

const safeName = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const yamlStr = (s: string) => JSON.stringify(s.replace(/[\r\n]+/g, ' ').trim());

/**
 * Save an email draft as a note in Drafts/. Nothing is sent: Kiptum Brain only has
 * read access to Gmail. the owner copies the text into Gmail and sends it.
 */
export async function saveEmailDraft(d: {
  to: string; subject: string; body: string; cc?: string; replyToId?: string; context?: string;
}) {
  const base = `Drafts/${today()} ${safeName(d.subject || 'email') || 'email'}`;
  let rel = base, n = 2;
  while (await exists(rel)) rel = `${base} (${n++})`;
  const fm = [
    '---', 'type: email-draft', 'status: draft', `created: ${today()}`,
    `to: ${yamlStr(d.to)}`, d.cc ? `cc: ${yamlStr(d.cc)}` : '', `subject: ${yamlStr(d.subject)}`,
    d.replyToId ? `reply_to_gmail: "https://mail.google.com/mail/u/0/#all/${d.replyToId}"` : '',
    '---',
  ].filter(Boolean).join('\n');
  const lines = [
    fm, `# ${d.subject}`, '',
    `**To:** ${d.to}${d.cc ? `  \n**Cc:** ${d.cc}` : ''}`,
    d.replyToId ? `**Replying to:** [open the original in Gmail](https://mail.google.com/mail/u/0/#all/${d.replyToId})` : '',
    d.context ? `**Context:** ${d.context}` : '',
    '', '## Draft', '', d.body, '',
    '> Review, edit, then copy into Gmail and send it yourself. Kiptum Brain never sends email.',
  ];
  const saved = await writeNote(rel, lines.filter((l, i) => l !== '' || lines[i - 1] !== '').join('\n'));
  return { saved, note: 'Saved in the vault as a draft. Nothing was sent.' };
}
