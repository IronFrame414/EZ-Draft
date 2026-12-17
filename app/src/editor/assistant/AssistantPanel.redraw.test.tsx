// EZD-2187 (AC-EZD-2187-2; flaky-test audit 2026-12-17 T2): the panel drawn from a real session keeps the text typed
// into its one prompt box through every redraw: the key answer arriving (present, none, failed), a model pick, and
// the panel closing and opening again. Typing is `session.setDraft`, the box's own onChange (AssistantPanel.tsx).
// Static markup, as the EZD-5603a panel tests; the key read is a held promise on a fetch stub, no live service.
// Send needs a present key, an idle phase and a draft (assistant-ui.ts canSendPrompt).
import { describe, expect, it, vi } from 'vitest';
import { AssistantPanel } from './AssistantPanel';
import { createAssistantSession } from './assistant-session';
import { disabled, els, render, text } from './preview-markup.test-helpers';

const PROMPT = 'add a door';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((a) => {
    resolve = a;
  });
  return { promise, resolve };
}

function setup(profile: () => Promise<Response>) {
  const fetchImpl = vi.fn((url: string) => {
    if (url !== '/api/profile') throw new Error('unexpected url ' + url);
    return profile();
  });
  return createAssistantSession({
    projectId: 'p-1',
    sync: { flush: () => Promise.resolve(), getState: () => ({ status: 'saved' }) } as never,
    getFloorId: () => 'floor-1',
    getSelectedIds: () => [],
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
}

// What the panel shows now: its prompt boxes, the first one's text, and whether the box and Send are off.
function shown(session: ReturnType<typeof setup>) {
  const html = render(<AssistantPanel session={session} />);
  const boxes = els(html, 'assistant-prompt');
  return {
    boxes: boxes.length,
    text: text(boxes[0]!.inner),
    boxOff: disabled(boxes[0]!.open),
    sendOff: disabled(els(html, 'assistant-send')[0]!.open),
    loading: els(html, 'assistant-key-loading').length,
    noKey: els(html, 'assistant-no-key').length,
    keyFailed: els(html, 'assistant-key-failed').length,
  };
}

describe('EZD-2187 the panel keeps typed text when it redraws', () => {
  it('R1 typed while the key is read: the same one box holds the text before and after the answer, and Send turns on', async () => {
    const held = deferred<Response>();
    const session = setup(() => held.promise);
    const reading = session.refreshKey();
    expect(shown(session)).toMatchObject({ boxes: 1, text: '', boxOff: false, loading: 1 });
    session.setDraft(PROMPT);
    expect(shown(session)).toMatchObject({
      boxes: 1,
      text: PROMPT,
      boxOff: false,
      sendOff: true,
      loading: 1,
    });
    held.resolve(json({ aiKey: { last4: '7Qx2' } }));
    await reading;
    expect(shown(session)).toMatchObject({
      boxes: 1,
      text: PROMPT,
      boxOff: false,
      sendOff: false,
      loading: 0,
    });
  });

  it('R2 typed in two parts around the key answer: both parts are in the box', async () => {
    const held = deferred<Response>();
    const session = setup(() => held.promise);
    const reading = session.refreshKey();
    session.setDraft('add a');
    held.resolve(json({ aiKey: { last4: '7Qx2' } }));
    await reading;
    expect(shown(session).text).toBe('add a');
    session.setDraft(PROMPT);
    expect(shown(session)).toMatchObject({ boxes: 1, text: PROMPT, sendOff: false });
  });

  it('R3 a no-key answer turns the box off with the typed text still in it', async () => {
    const held = deferred<Response>();
    const session = setup(() => held.promise);
    const reading = session.refreshKey();
    session.setDraft(PROMPT);
    held.resolve(json({ aiKey: null }));
    await reading;
    expect(shown(session)).toMatchObject({
      boxes: 1,
      text: PROMPT,
      boxOff: true,
      sendOff: true,
      noKey: 1,
    });
  });

  it('R4 a failed key read shows its error with the typed text still in the box', async () => {
    const session = setup(() => Promise.resolve(json({}, 500)));
    const reading = session.refreshKey();
    session.setDraft(PROMPT);
    await reading;
    expect(shown(session)).toMatchObject({
      boxes: 1,
      text: PROMPT,
      boxOff: false,
      sendOff: true,
      keyFailed: 1,
    });
  });

  it('R5 a model pick, and closing and opening the panel, keep the typed text', async () => {
    const session = setup(() => Promise.resolve(json({ aiKey: { last4: '7Qx2' } })));
    await session.refreshKey();
    session.setDraft(PROMPT);
    session.setModel('opus');
    expect(shown(session)).toMatchObject({ boxes: 1, text: PROMPT, sendOff: false });
    session.setOpen(false);
    session.setOpen(true);
    expect(shown(session)).toMatchObject({ boxes: 1, text: PROMPT, sendOff: false });
  });
});
