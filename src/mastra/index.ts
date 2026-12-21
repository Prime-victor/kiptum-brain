import { Mastra } from '@mastra/core';
import { brain, storage } from './agent.js';
import { jobScorer } from '../jobs-scout/scout.js';

export const mastra = new Mastra({
  agents: { brain, jobScorer },
  storage,
});
