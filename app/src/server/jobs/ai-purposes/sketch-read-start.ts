// Under server/jobs because server/ai is imported only by jobs and the assistant (server/ai/index.ts).
// EZD-3155 (decision "Spec Q3. Layout import"; ticket states (3) "No AI key" and (4) "Cost line"; AC-EZD-3155-2, -4):
// what the start of a layout read needs to know before detection starts, worked out on the server.
// - Whether an AI key is set for the read (layout.read_sketch runs on Claude, server/ai/config.ts getProviderKey). In
//   stub mode the stub's own key is used, so a key is always set there; in live mode an empty Anthropic key setting is
//   ai_key_not_set (server/ai/errors.ts), and detection is not started.
// - The estimated cost of one read: the sketch read's largest reply (8,000 tokens, ai-purposes/sketch-read.ts) and
//   2,000 input tokens (the prompt and one image the provider scales to about 1,600 tokens) at the Sonnet prices of
//   lib/assistant/cost.ts (09l: $2 input, $10 output per million tokens): 2,000 x 2 + 8,000 x 10 = 84,000
//   micro-dollars, shown as $0.08. Only members with See company costs get it (13b R2).
import { assistantCostMicroUsd } from '../../../lib/assistant/cost';
import { AiError } from '../../ai';
import { getAiMode, getProviderKey } from '../../ai/config';

/** The tokens one sketch read is estimated at (input: prompt and image; output: the read's reply limit). */
export const LAYOUT_READ_TOKENS = { inputTokens: 2000, outputTokens: 8000 } as const;

/** The estimated cost of one sketch read, in whole micro-dollars. */
export const layoutReadCostMicroUsd = (): number => assistantCostMicroUsd('sonnet', LAYOUT_READ_TOKENS);

export type LayoutReadKey = 'set' | 'not_set';

type Env = Record<string, string | undefined>;

/** Whether the sketch read has an AI key to run with. Never reads the key's value beyond checking it is set. */
export function layoutReadKey(env: Env = process.env): LayoutReadKey {
  try {
    if (getAiMode(env) === 'stub') return 'set';
    getProviderKey('anthropic', env);
    return 'set';
  } catch (error) {
    if (error instanceof AiError && error.code === 'ai_key_not_set') return 'not_set';
    throw error;
  }
}

/** What the start of a layout read shows: the key state, and the cost only with See company costs. */
export type LayoutReadStart = { aiKey: LayoutReadKey; costUsd?: number };

export function layoutReadStart(opts: { costs: boolean; env?: Env }): LayoutReadStart {
  const aiKey = layoutReadKey(opts.env);
  return opts.costs ? { aiKey, costUsd: layoutReadCostMicroUsd() / 1_000_000 } : { aiKey };
}
