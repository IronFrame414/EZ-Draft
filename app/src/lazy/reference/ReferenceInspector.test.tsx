// EZD-911 (S11 Layout "Inspector: ... Keep / Accept buttons; Send markup back; Export markup"; S11 States "Permission
// denied: controls the user lacks are hidden (no Export hides Export markup)"; vault/build/assumptions/EZD-911.md Open
// "Where Send markup back sits"): what reference mode puts in the inspector's place.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createDiffStore } from './diff';
import { LoneSendMarkupBack, referenceInspector } from './ReferenceInspector';
import { ReferenceDiff } from './ReferenceDiff';
import { createReferenceView } from './reference-view';

const P = 'proj-1';
const V = '33333333-3333-4333-8333-333333333333';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {ui}
    </MessagesProvider>,
  );

const one = { references: [{ id: V, status: 'ready' as const, referenceId: V }], converting: [] };
const two = {
  references: [
    { id: 'c', status: 'ready' as const, isCurrent: false, referenceId: V },
    { id: V, status: 'ready' as const, referenceId: V },
  ],
  converting: [],
};

const input = (listing: typeof one | typeof two, canExport: boolean) => ({
  projectId: P,
  listing,
  view: createReferenceView(),
  diff: createDiffStore(),
  markup: null,
  canExport,
});

describe('EZD-911 the reference inspector', () => {
  it('one version without Export keeps the plan inspector (nothing here)', () => {
    expect(referenceInspector(input(one, false))).toBeNull();
  });

  it('one version with Export is Send markup back alone, for the drawn version', () => {
    const el = referenceInspector(input(one, true));
    expect(el?.type).toBe(LoneSendMarkupBack);
    const view = createReferenceView();
    // Nothing until the drawing names its version.
    expect(render(<LoneSendMarkupBack projectId={P} view={view} markup={null} />)).not.toContain(
      'send-markup-back',
    );
    view.setFiles(V, 'A-101.dxf', [], { revLabel: 'C' });
    const out = render(<LoneSendMarkupBack projectId={P} view={view} markup={null} />);
    expect(out).toContain('data-testid="send-markup-back"');
    expect(out).toContain('Send markup back');
    expect(out).toContain('Export markup');
    expect(out).toContain('over Arch rev C');
  });

  it('two versions is the diff view, which is told whether the viewer holds Export', () => {
    const without = referenceInspector(input(two, false));
    expect(without?.type).toBe(ReferenceDiff);
    expect((without?.props as { canExport: boolean }).canExport).toBe(false);
    const withExport = referenceInspector(input(two, true));
    expect(withExport?.type).toBe(ReferenceDiff);
    expect((withExport?.props as { canExport: boolean }).canExport).toBe(true);
  });
});
