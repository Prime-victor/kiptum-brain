import { config } from '../config.js';

/**
 * Speech-to-text for Telegram voice notes. Any OpenAI-compatible /audio/transcriptions endpoint works:
 * Groq (default, has a free tier: set GROQ_API_KEY) or OpenAI (set OPENAI_API_KEY), or STT_URL + STT_API_KEY + STT_MODEL.
 */
export const speechConfigured = () => Boolean(config.sttApiKey);

export async function transcribe(audio: ArrayBuffer, filename = 'voice.ogg', mime = 'audio/ogg'): Promise<string> {
  if (!speechConfigured()) throw new Error('Voice notes need speech-to-text: set GROQ_API_KEY (free at console.groq.com) or OPENAI_API_KEY in .env.');
  const form = new FormData();
  form.append('file', new Blob([audio], { type: mime }), filename);
  form.append('model', config.sttModel);
  form.append('response_format', 'json');
  const res = await fetch(config.sttUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.sttApiKey}` },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`Transcription failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const body = (await res.json()) as { text?: string };
  return (body.text ?? '').trim();
}
