// EZD-1502 (EZD-021 Step 3 "a later ticket adds its own entries"; assumptions EZD-1502 Settled "AI in tests"): the
// built-in stub reply for the Spanish drafting, one POST /v1/messages exchange. Synthetic test data, not product
// wording: the Spanish of one phrase, "Install GFCI" (the Settled "Test numbers" phrase).
import type { Recording } from '../../ai/test-harness/recorded-fetch';
import { TRANSLATION_DRAFT_PURPOSE } from './translation-draft-purpose';

export const TRANSLATION_STUB_ES = ['Instale el GFCI'] as const;

export const translationDraftRecording = (es: readonly string[] = TRANSLATION_STUB_ES): Recording => ({
  provider: 'anthropic',
  purpose: TRANSLATION_DRAFT_PURPOSE,
  source: 'synthetic',
  exchanges: [
    {
      match: { method: 'POST', url: 'https://api.anthropic.com/v1/messages' },
      response: {
        status: 200,
        headers: { 'request-id': 'req_stub_translation_draft' },
        json: {
          id: 'msg_stub_translation_draft',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          content: [{ type: 'text', text: JSON.stringify({ es }) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 400, output_tokens: 40 },
        },
      },
    },
  ],
});

export const translationRecordings: Record<string, Recording> = {
  [`anthropic/${TRANSLATION_DRAFT_PURPOSE}`]: translationDraftRecording(),
};
