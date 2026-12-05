// EZD-1603 (EZD-021 Step 3 "a later ticket adds its own entries"; AC-EZD-1603-1 "A recorded product page served by the
// fixture server fills the fields with confidence dots"; CLAUDE.md rule 5): the purpose names of the Add product reads,
// the recorded product page the tests serve, and the built-in stub reply of Claude for it. Imports no AI code, so the
// recordings (loaded by the AI client) can name the purposes. Synthetic test data: a made-up supplier and faucet
// shaped like the board S09Catalog card (mockup sample data is not a decision). The reply reads all eight rows:
// W x D x H is "check" (depth read as spout reach) and Lead time a "guess" (from a banner, not the spec table), the
// S09 Confidence dot examples.
import type { Recording } from '../recorded-fetch';

import {
  CATALOG_READ_PAGE_PURPOSE,
  CATALOG_READ_SCREENSHOT_PURPOSE,
  CATALOG_READ_TEXT_PURPOSE,
} from '../../../../lib/catalog/catalog-read';
import { CATALOG_CHECK_PRICE_PURPOSE } from '../../../../lib/catalog/price-check';

export { CATALOG_READ_PAGE_PURPOSE, CATALOG_READ_SCREENSHOT_PURPOSE, CATALOG_READ_TEXT_PURPOSE };

// The path the fixture server serves the page at, and its image.
export const PRODUCT_PAGE_PATH = '/kitchen/faucets/pull-down-kitchen-faucet-7594-mb';
export const PRODUCT_IMAGE_PATH = '/media/7594-mb.png';

export const PRODUCT_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Pull-down kitchen faucet, 1 handle | Larkspur Supply</title>
<meta property="og:title" content="Pull-down kitchen faucet, 1 handle">
<meta property="og:image" content="${PRODUCT_IMAGE_PATH}">
<style>.banner{font-weight:700}</style>
<script>window.analytics = { track() {} };</script>
</head>
<body>
<div class="banner">Ships in 2-4 days</div>
<h1>Pull-down kitchen faucet, 1 handle</h1>
<p>Larkspur · Model 7594-MB · Matte black</p>
<p class="price">$289.00</p>
<table class="specs">
<tr><th>Brand</th><td>Larkspur</td></tr>
<tr><th>Model</th><td>7594-MB</td></tr>
<tr><th>Finish</th><td>Matte black</td></tr>
<tr><th>Spout reach</th><td>9 3/4 in</td></tr>
<tr><th>Base width</th><td>2 1/4 in</td></tr>
<tr><th>Overall height</th><td>17 1/2 in</td></tr>
<tr><th>Category</th><td>Kitchen faucets</td></tr>
</table>
</body>
</html>
`;

// Claude's answer for the page above.
export const PRODUCT_PAGE_REPLY = {
  name: { value: 'Pull-down kitchen faucet, 1 handle', confidence: 'high', reason: null },
  brand: { value: 'Larkspur', confidence: 'high', reason: null },
  model: { value: '7594-MB', confidence: 'high', reason: null },
  size: {
    value: { width: 2.25, depth: 9.75, height: 17.5 },
    confidence: 'check',
    reason: 'Depth read as spout reach',
  },
  finish: { value: 'Matte black', confidence: 'high', reason: null },
  price: { value: 289, confidence: 'high', reason: null },
  leadTime: { value: 'Ships in 2–4 days', confidence: 'guess', reason: 'From banner, not spec table' },
  category: { value: { category: 'plumbing_fixtures', subcategory: 'faucet' }, confidence: 'high', reason: null },
  imageUrl: null,
};

export const productPageRecording = (purpose: string, reply: unknown = PRODUCT_PAGE_REPLY): Recording => ({
  provider: 'anthropic',
  purpose,
  source: 'synthetic',
  exchanges: [
    {
      match: { method: 'POST', url: 'https://api.anthropic.com/v1/messages' },
      response: {
        status: 200,
        headers: { 'request-id': `req_stub_${purpose.replace('.', '_')}` },
        json: {
          id: `msg_stub_${purpose.replace('.', '_')}`,
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          content: [{ type: 'text', text: JSON.stringify(reply) }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 1400, output_tokens: 260 },
        },
      },
    },
  ],
});

export const productPageRecordings: Record<string, Recording> = {
  [`anthropic/${CATALOG_READ_PAGE_PURPOSE}`]: productPageRecording(CATALOG_READ_PAGE_PURPOSE),
  [`anthropic/${CATALOG_READ_TEXT_PURPOSE}`]: productPageRecording(CATALOG_READ_TEXT_PURPOSE),
  [`anthropic/${CATALOG_READ_SCREENSHOT_PURPOSE}`]: productPageRecording(CATALOG_READ_SCREENSHOT_PURPOSE),
  // EZD-1608: the price check reads the same page; the reply names no "discontinued", read as false.
  [`anthropic/${CATALOG_CHECK_PRICE_PURPOSE}`]: productPageRecording(CATALOG_CHECK_PRICE_PURPOSE),
};
