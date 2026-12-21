import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { allUpcomingBirthdays, birthdayLabel, listBirthdays, markCalendarEvent, setBirthday } from '../vault/birthdays.js';
import { createBirthdayEvent, googleConfigured } from '../integrations/google.js';

export const addBirthdayTool = createTool({
  id: 'add_birthday',
  description: "Save a person's birthday in their People note (creating it if needed) and add a yearly all-day event to Google Calendar " +
    'with a reminder the day before. Kiptum Brain also messages the owner on Telegram a week before and on the day. ' +
    'Date can be 1990-03-14, 14/03/1990 (day first), 03-14 or "14 March".',
  inputSchema: z.object({
    name: z.string().describe('Full name as used for the People note, e.g. "Mary Wanjiku"'),
    date: z.string(),
    relation: z.string().optional().describe('e.g. mum, brother, friend, colleague'),
  }),
  execute: async ({ name, date, relation }) => {
    try {
      const existing = (await listBirthdays()).find(b => b.name.toLowerCase() === name.trim().toLowerCase());
      const saved = await setBirthday(name, date, relation);
      let calendar: string;
      if (!googleConfigured()) calendar = 'Google Calendar not connected: saved in the vault only.';
      else if ((await allUpcomingBirthdays(366)).birthdays.some(b =>
        b.source === 'calendar' && b.month === saved.month && b.day === saved.day &&
        b.name.toLowerCase().split(' ')[0] === name.trim().toLowerCase().split(' ')[0]))
        calendar = 'Google Calendar already has this birthday, so no new event was added. Saved in the vault too.';
      else if (existing) calendar = 'Birthday was already recorded; updated the note but did not add a second calendar event. If the date changed, edit the event in Google Calendar.';
      else {
        const ev = await createBirthdayEvent(name.trim(), saved.month, saved.day, saved.year);
        await markCalendarEvent(name, ev.id);
        calendar = 'Added a yearly Google Calendar event.';
      }
      return { saved: saved.saved, birthday: birthdayLabel(saved), year: saved.year, calendar };
    } catch (e: any) { return { error: String(e?.message ?? e) }; }
  },
});

export const upcomingBirthdaysTool = createTool({
  id: 'upcoming_birthdays',
  description: 'Birthdays from BOTH the People notes in the vault and Google Calendar (including Google contact birthdays). ' +
    'Pass name to look one person up across the whole year; otherwise lists the next N days (default 30). Always use this before saying a birthday is unknown.',
  inputSchema: z.object({ name: z.string().optional(), days: z.number().optional() }),
  execute: async ({ name, days }) => {
    const { birthdays, calendarError } = await allUpcomingBirthdays(name ? 366 : days ?? 30);
    const q = name?.toLowerCase().trim();
    const list = q ? birthdays.filter(b => b.name.toLowerCase().includes(q) || q.includes(b.name.toLowerCase())) : birthdays;
    return { birthdays: list.map(b => ({ ...b, date: birthdayLabel(b) })), ...(calendarError ? { calendarError } : {}) };
  },
});

export const peopleTools = { addBirthdayTool, upcomingBirthdaysTool };
