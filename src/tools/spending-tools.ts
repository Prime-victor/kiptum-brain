import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { CATEGORIES, formatSpending, logExpense, spendingSummary } from '../vault/spending.js';

export const logExpenseTool = createTool({
  id: 'log_expense',
  description:
    `Record money the user spent (not savings: use log_savings for those). Budget categories: ${CATEGORIES.join(', ') || 'none set, use a short word like food, transport, rent'}. ` +
    'Map what they bought to the closest category (lunch → food, matatu/uber → transport); use a new one-word category only when nothing fits. ' +
    'Returns a warning when the category is near or over budget: pass it on.',
  inputSchema: z.object({
    amount: z.number().positive(), category: z.string(), note: z.string().optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD, e.g. 2027-01-05').optional().describe('YYYY-MM-DD, defaults to today'),
  }),
  execute: async ({ amount, category, note, date }) => {
    const r = await logExpense(category, amount, note ?? '', date);
    return { ...r, summary: formatSpending(await spendingSummary((date ?? r.line.slice(2, 12)).slice(0, 7))) };
  },
});

export const spendingSummaryTool = createTool({
  id: 'spending_summary',
  description: 'Spending for a month (YYYY-MM, default this month) by category against the budget, plus last month to the same day.',
  inputSchema: z.object({ month: z.string().regex(/^\d{4}-\d{2}$/, 'Use YYYY-MM, e.g. 2027-01').optional() }),
  execute: async ({ month }) => {
    const s = await spendingSummary(month);
    return { ...s, text: formatSpending(s) };
  },
});

export const spendingTools = { logExpenseTool, spendingSummaryTool };
