import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { addReminder, cancelReminder, listReminders, REPEATS, reminderLine, whenLabel } from '../vault/reminders.js';

export const setReminderTool = createTool({
  id: 'set_reminder',
  description:
    'Set a reminder that Kiptum Brain sends to the user on Telegram at a given time (works without Google). ' +
    'Use it for "remind me to…", "ping me at…", "every weekday at 9…". Work out the exact time from the current date and time in your instructions. ' +
    'Give `at` as ISO with the offset, e.g. 2027-01-05T17:00:00+03:00 (a time without an offset is read in the user\'s timezone). ' +
    'Write `text` as the message the user should see, e.g. "Call Mum about the land title".',
  inputSchema: z.object({
    text: z.string().describe('What to remind about, phrased for the user'),
    at: z.string().describe('When, ISO 8601 with offset'),
    repeat: z.enum(REPEATS as [string, ...string[]]).default('none').describe('none, daily, weekdays, weekly or monthly'),
  }),
  execute: async ({ text, at, repeat }) => {
    const r = addReminder(text, at, repeat as any);
    if ('error' in r) return r;
    return { saved: r.id, when: whenLabel(r.due), repeat: r.repeat, text: r.text };
  },
});

export const listRemindersTool = createTool({
  id: 'list_reminders',
  description: 'List upcoming Telegram reminders with their ids, soonest first.',
  inputSchema: z.object({}),
  execute: async () => {
    const all = listReminders();
    return { count: all.length, reminders: all.map(r => ({ id: r.id, when: whenLabel(r.due), repeat: r.repeat, text: r.text })), text: all.map(reminderLine).join('\n') };
  },
});

export const cancelReminderTool = createTool({
  id: 'cancel_reminder',
  description: 'Cancel a reminder by its id (from list_reminders). For a repeating reminder this stops all future ones.',
  inputSchema: z.object({ id: z.string() }),
  execute: async ({ id }) => {
    const r = cancelReminder(id.trim().replace(/^\[|\]$/g, ''));
    return r ? { cancelled: r.id, text: r.text } : { error: `No reminder with id "${id}". Use list_reminders.` };
  },
});

export const reminderTools = { setReminderTool, listRemindersTool, cancelReminderTool };
