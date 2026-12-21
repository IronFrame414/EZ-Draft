// EZD-3150 (AC-EZD-3150-1; EZD-021 Step 3 "a later ticket adds its own entries"; CLAUDE.md rule 5): the sketch read's
// stub reply, one POST /v1/messages exchange. This module imports no AI code, so the recordings (loaded by the AI
// client) can name the purpose. Synthetic test data, not product wording: a four-wall room drawn by hand, 10' along
// the top and 8' down the right side, with a 3' door on the bottom wall.
import type { Recording } from '../../ai/test-harness/recorded-fetch';
import { SKETCH_READ_PURPOSE } from '../../../lib/sketch/sketch-read';

export { SKETCH_READ_PURPOSE };

export const SKETCH_READ_STUB = {
  corners: [
    { id: 'c1', x: 120, y: 80 },
    { id: 'c2', x: 610, y: 95 },
    { id: 'c3', x: 600, y: 470 },
    { id: 'c4', x: 110, y: 460 },
  ],
  walls: [
    { id: 'w1', from: 'c1', to: 'c2' },
    { id: 'w2', from: 'c2', to: 'c3' },
    { id: 'w3', from: 'c3', to: 'c4' },
    { id: 'w4', from: 'c4', to: 'c1' },
  ],
  openings: [{ kind: 'door', wall: 'w3', at: 0.4, width: "3'" }],
  dimensions: [
    { text: "10'", wall: 'w1' },
    { text: "8'", wall: 'w2' },
  ],
};

export const sketchRecording = (reply: unknown): Recording => ({
  provider: 'anthropic',
  purpose: SKETCH_READ_PURPOSE,
  source: 'synthetic',
  exchanges: [
    {
      match: { method: 'POST', url: 'https://api.anthropic.com/v1/messages' },
      response: {
        status: 200,
        headers: { 'request-id': 'req_stub_layout_read_sketch' },
        json: {
          id: 'msg_stub_layout_read_sketch',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          content: [{ type: 'text', text: JSON.stringify(reply) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 1800, output_tokens: 240 },
        },
      },
    },
  ],
});

export const sketchRecordings: Record<string, Recording> = {
  [`anthropic/${SKETCH_READ_PURPOSE}`]: sketchRecording(SKETCH_READ_STUB),
};
