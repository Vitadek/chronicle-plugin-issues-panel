import { authFetch } from './api';

export interface AiIssue {
  /** Exact substring of the text the model flagged. */
  quote: string;
  message: string;
  suggestion?: string;
}

/**
 * The on-demand AI grammar pass (server endpoint /api/ai/grammar): catches
 * structural errors — fragments, missing verbs — that the rule engine can't.
 * Requires a Gemini key configured on the server.
 */
export async function aiGrammarPass(text: string): Promise<AiIssue[]> {
  const res = await authFetch('/api/ai/grammar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    let msg = 'AI grammar pass failed';
    try {
      const e = await res.json();
      msg = e?.error?.message || msg;
    } catch { /* non-JSON */ }
    throw new Error(msg);
  }
  const data = (await res.json()) as { issues?: AiIssue[] };
  return data.issues || [];
}
