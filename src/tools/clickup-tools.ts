import { createTool } from '@mastra/core/tools';
import { z } from 'zod';
import { clickupConfigured, createTask, lists, tasks, updateTask } from '../integrations/clickup.js';

const notConnected = { error: 'ClickUp is not connected yet. Add CLICKUP_API_TOKEN to .env.' };
const guard = async <T>(fn: () => Promise<T>) => {
  if (!clickupConfigured()) return notConnected;
  try { return await fn(); } catch (e: any) { return { error: String(e?.message ?? e) }; }
};

export const clickupTasksTool = createTool({
  id: 'clickup_tasks',
  description: 'List ClickUp tasks. Filters: mine (assigned to the owner), dueBy (YYYY-MM-DD, due on or before), list (list name), includeClosed.',
  inputSchema: z.object({ mine: z.boolean().optional(), dueBy: z.string().optional(), list: z.string().optional(), includeClosed: z.boolean().optional() }),
  execute: async (input) => guard(async () => ({ tasks: await tasks(input) })),
});

export const clickupListsTool = createTool({
  id: 'clickup_lists',
  description: 'All ClickUp lists (with space and folder), to pick where a task belongs.',
  inputSchema: z.object({}),
  execute: async () => guard(async () => ({ lists: await lists() })),
});

export const clickupCreateTool = createTool({
  id: 'clickup_create_task',
  description: 'Create a ClickUp task, only when the owner asks for one. list is a list name (see clickup_lists). due YYYY-MM-DD. priority urgent|high|normal|low. Assigned to the owner by default.',
  inputSchema: z.object({
    list: z.string(), name: z.string(), description: z.string().optional(), due: z.string().optional(),
    priority: z.enum(['urgent', 'high', 'normal', 'low']).optional(), assignToMe: z.boolean().optional(),
  }),
  execute: async (input) => guard(() => createTask(input)),
});

export const clickupUpdateTool = createTool({
  id: 'clickup_update_task',
  description: "Update a ClickUp task by id, only when the owner asks: status (use the list's own status names, e.g. 'complete'), name, due, priority.",
  inputSchema: z.object({
    id: z.string(), status: z.string().optional(), name: z.string().optional(), due: z.string().optional(),
    priority: z.enum(['urgent', 'high', 'normal', 'low']).optional(),
  }),
  execute: async ({ id, ...change }) => guard(() => updateTask(id, change)),
});

export const clickupTools = { clickupTasksTool, clickupListsTool, clickupCreateTool, clickupUpdateTool };
