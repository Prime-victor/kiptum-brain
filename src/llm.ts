import { anthropic } from '@ai-sdk/anthropic';
import type { Agent } from '@mastra/core/agent';
import { config } from './config.js';

type ModelConfig = ConstructorParameters<typeof Agent>[0]['model'];

/**
 * Pick the model for a role. LLM_PROVIDER switches every agent at once:
 * - openrouter: Mastra's built-in OpenRouter gateway (reads OPENROUTER_API_KEY), ids like "qwen/qwen4-max"
 * - anthropic:  direct Anthropic API (reads ANTHROPIC_API_KEY), ids like "claude-opus-5-5"
 */
export function modelFor(role: 'chat' | 'scorer'): ModelConfig {
  const id = role === 'scorer' ? config.scorerModel : config.model;
  if (config.provider === 'anthropic') return anthropic(id);
  // Free models get rate-limited upstream at busy times, so fall back to other models in order.
  const fallbacks = (process.env.FALLBACK_MODELS ?? (id.endsWith(':free') ? DEFAULT_FREE_FALLBACKS : ''))
    .split(',').map(x => x.trim()).filter(x => x && x !== id);
  if (!fallbacks.length) return `openrouter/${id}`;
  return [id, ...fallbacks].map(m => ({ model: `openrouter/${m}` as const, maxRetries: 1 }));
}

/** Tried in order when the main free model is busy. "openrouter/free" lets OpenRouter pick any free model. */
const DEFAULT_FREE_FALLBACKS = 'nvidia/nemotron-3.5-super-vl:free,openrouter/free';

/** Cap reply length: OpenRouter reserves credit for max_tokens up front, so huge defaults fail on small balances. */
export const outputLimit = (role: 'chat' | 'scorer') =>
  ({ modelSettings: { maxOutputTokens: Number(process.env.MAX_OUTPUT_TOKENS ?? (role === 'scorer' ? 6000 : 4000)) } });

export const providerKeyName = () => (config.provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'OPENROUTER_API_KEY');
export const providerKeySet = () => Boolean((process.env[providerKeyName()] ?? '').trim());
