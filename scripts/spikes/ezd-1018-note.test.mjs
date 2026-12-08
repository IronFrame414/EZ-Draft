// EZD-1018 (AC-EZD-1018-1 "A note in vault/spikes/EZD-1018.md says go or no-go and names the approach";
// vault/build/assumptions/EZD-1018.md Settled "What the spike note must hold": two verdicts, viewing and editing, each
// naming its approach). Reads the note itself. The Verdict line form is the one vault/tools/next_ticket.mjs spikeNote reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const note = readFileSync(path.join(root, 'vault/spikes/EZD-1018.md'), 'utf8');

test('AC-EZD-1018-1: the note has a Verdict line saying go or no-go', () => {
  assert.match(note, /^Verdict:\s*(go|no-go)\b/im);
});

test('AC-EZD-1018-1: the note gives a viewing verdict and an editing verdict, each go or no-go', () => {
  assert.match(note, /^Viewing verdict: \*\*(go|no-go)\*\*/m);
  assert.match(note, /^Editing verdict: \*\*(go|no-go)\*\*/m);
});

test('AC-EZD-1018-1: the note names the approach for EZD-1019 and for EZD-1020', () => {
  const decision = note.slice(note.indexOf('## Decision'));
  assert.ok(decision.length > 0 && note.includes('## Decision'), 'has a Decision section');
  const viewing = decision.slice(decision.indexOf('### Viewing (EZD-1019)'), decision.indexOf('### Editing (EZD-1020)'));
  const editing = decision.slice(decision.indexOf('### Editing (EZD-1020)'));
  assert.ok(decision.includes('### Viewing (EZD-1019)') && decision.includes('### Editing (EZD-1020)'));
  // Each part names its API or markup, as the Settled row asks.
  assert.match(viewing, /\*\*API and markup\.\*\*/);
  assert.match(viewing, /<a rel="ar"/);
  assert.match(editing, /\*\*API\.\*\*/);
  // A no-go editing verdict names where it goes instead (Q-0777).
  if (/^Editing verdict: \*\*no-go\*\*/m.test(note)) assert.match(editing, /Q-0777/);
});
