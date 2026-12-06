// EZD-920 (EZD-021 Step 3 "a later ticket adds its own entries"; CLAUDE.md rule 5; vault/build/assumptions/EZD-920.md
// Settled "Numbers for tests" "Stub recording with 2 door-style and 1 counter suggestion against seeded test items"):
// the purpose name of Suggested finishes and its built-in stub reply, one POST /v1/messages exchange. This module
// imports no AI code, so the recordings (loaded by the AI client) can name the purpose. The reply names catalog items
// by the short refs the prompt gives them (k = cabinet line and finish, t = countertop, h = hardware), so it does not
// depend on the ids a test seeds: k1 and k2 are the first two cabinet candidates, t1 the first countertop.
import type { Recording } from '../recorded-fetch';

export const SUGGEST_FINISHES_PURPOSE = 'supplier.suggest_finishes';

/** The stub reply, as Claude would answer it for the fixture rendering. */
export const SUGGEST_FINISHES_STUB_REPLY = {
  door_style: [
    { ref: 'k1', confidence: 0.86 },
    { ref: 'k2', confidence: 0.41 },
  ],
  color: [],
  counter: [{ ref: 't1', confidence: 0.72 }],
  hardware: [],
};

export const suggestFinishesRecording = (reply: unknown = SUGGEST_FINISHES_STUB_REPLY): Recording => ({
  provider: 'anthropic',
  purpose: SUGGEST_FINISHES_PURPOSE,
  source: 'synthetic',
  exchanges: [
    {
      match: { method: 'POST', url: 'https://api.anthropic.com/v1/messages' },
      response: {
        status: 200,
        headers: { 'request-id': 'req_stub_supplier_suggest_finishes' },
        json: {
          id: 'msg_stub_supplier_suggest_finishes',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          content: [{ type: 'text', text: JSON.stringify(reply) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 1900, output_tokens: 90 },
        },
      },
    },
  ],
});

export const suggestFinishesRecordings: Record<string, Recording> = {
  [`anthropic/${SUGGEST_FINISHES_PURPOSE}`]: suggestFinishesRecording(),
};
