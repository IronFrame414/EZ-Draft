// EZD-918 (EZD-021 Step 3 "a later ticket adds its own entries"; CLAUDE.md rule 5; vault/build/assumptions/EZD-918.md
// Settled "Numbers for tests" "A recorded stub returns 3 suggestions for the fixture PNG"): the purpose name of Read
// codes and its built-in stub reply, one POST /v1/messages exchange. This module imports no AI code, so the recordings
// (loaded by the AI client) can name the purpose. Synthetic test data: three codes of the fixture order report
// (order-report.ts lines 7 SB36, 4 B21 and 11 W3030), at points of a rendering.
import type { Recording } from '../recorded-fetch';

export const READ_CODES_PURPOSE = 'supplier.read_codes';

/** The stub reply's tags, as Claude would answer them for the fixture rendering. */
export const READ_CODES_STUB_TAGS = [
  { x: 0.44, y: 0.52, code: 'SB36', lineNo: 7, confidence: 0.92 },
  { x: 0.8, y: 0.55, code: 'B21', lineNo: 4, confidence: 0.81 },
  { x: 0.3, y: 0.24, code: 'W3030', lineNo: 11, confidence: 0.77 },
];

export const readCodesRecording = (reply: unknown = { tags: READ_CODES_STUB_TAGS }): Recording => ({
  provider: 'anthropic',
  purpose: READ_CODES_PURPOSE,
  source: 'synthetic',
  exchanges: [
    {
      match: { method: 'POST', url: 'https://api.anthropic.com/v1/messages' },
      response: {
        status: 200,
        headers: { 'request-id': 'req_stub_supplier_read_codes' },
        json: {
          id: 'msg_stub_supplier_read_codes',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          content: [{ type: 'text', text: JSON.stringify(reply) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 1800, output_tokens: 160 },
        },
      },
    },
  ],
});

export const readCodesRecordings: Record<string, Recording> = {
  [`anthropic/${READ_CODES_PURPOSE}`]: readCodesRecording(),
};
