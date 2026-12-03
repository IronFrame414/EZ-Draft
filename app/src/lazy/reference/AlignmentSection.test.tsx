// EZD-903 (S11 Decisions 2 "Offset and rotation fields sit in the Files tab"; S11 "Aligned readout"; S11 Permissions;
// vault/build/assumptions/EZD-903.md Settled "Aligned readout", "Who may align, lock, undo", "Floor"): the Files tab's
// alignment and the status bar's Aligned item, rendered with the reference screen's messages. Readout texts come from
// the Settled row; the worked example (rotation 90°, offset (100, 50), residual 0") from Settled "Worked example".
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { createFloorView } from '../../editor/floors/floors';
import { createModelStore } from '../../editor/model/model-store';
import type { ReferenceStatusStore } from '../../editor/plan/ReferenceDrawing';
import { screenSlice } from '../../server/messages/screen-messages';
import { AlignmentSection } from './AlignmentSection';
import { ReferenceStatusItems } from './ReferenceStatusItems';
import { createReferenceView } from './reference-view';
import type { ReferenceAlignment } from './alignment';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={screenSlice('reference')}>
      {ui}
    </MessagesProvider>,
  );

const F1 = '00000000-0000-4000-8000-000000000001';
const F2 = '00000000-0000-4000-8000-000000000002';
const floorObjects = () =>
  new Map<string, ObjectValue>([
    [
      F1,
      {
        type: 'floor',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: { name: 'First floor', order: 1 },
      },
    ],
    [
      F2,
      {
        type: 'floor',
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: { name: 'Second floor', order: 2 },
      },
    ],
  ]);

const WORKED: ReferenceAlignment = {
  method: 'two_point',
  offset_x: 100,
  offset_y: 50,
  rotation_deg: 90,
  residual_in: 0,
};

function viewWith(alignment: ReferenceAlignment | null, floorId: string | null = null) {
  const view = createReferenceView();
  view.setFiles('r1', 'A-101.dxf', [{ name: 'A-WALL', color: '#ffffff', visible: true, count: 9 }]);
  view.setAlignment(alignment, floorId);
  return view;
}

const statusOf = (): ReferenceStatusStore => ({
  get: () => ({ units: 'inches', loading: null }),
  set: () => {},
  subscribe: () => () => {},
});

const align = (floors = createFloorView()) => ({
  projectId: 'p1',
  plan: { pickPoint: vi.fn(() => () => {}) },
  floors,
});

describe('EZD-903 Aligned readout', () => {
  it('reads "Not aligned" before alignment, in the panel and the status bar', () => {
    const view = viewWith(null);
    expect(render(<AlignmentSection view={view} align={null} store={null} />)).toContain(
      'Not aligned',
    );
    const status = render(<ReferenceStatusItems status={statusOf()} view={view} />);
    expect(status).toContain('Aligned');
    expect(status).toContain('data-testid="status-reference-aligned">Not aligned<');
  });

  it('reads "2 points · 0" offset" after the worked two-point align, and 1" with a 1" residual', () => {
    const status = render(<ReferenceStatusItems status={statusOf()} view={viewWith(WORKED)} />);
    expect(status).toContain('2 points · 0&quot; offset');
    const off = render(
      <ReferenceStatusItems status={statusOf()} view={viewWith({ ...WORKED, residual_in: 1 })} />,
    );
    expect(off).toContain('2 points · 1&quot; offset');
  });

  it('reads "1 point · 90° · 0" offset" after a one-point align', () => {
    const status = render(
      <ReferenceStatusItems
        status={statusOf()}
        view={viewWith({ ...WORKED, method: 'one_point' })}
      />,
    );
    expect(status).toContain('1 point · 90° · 0&quot; offset');
  });

  it('outside reference mode (no view) there is no Aligned item', () => {
    expect(render(<ReferenceStatusItems status={statusOf()} />)).not.toContain('Aligned');
  });
});

describe('EZD-903 Files tab alignment', () => {
  it('without Upload references: the readout only, no pick, fields or floor', () => {
    const html = render(
      <AlignmentSection
        view={viewWith(WORKED)}
        align={null}
        store={createModelStore({ objects: floorObjects() })}
      />,
    );
    expect(html).toContain('Alignment');
    expect(html).toContain('2 points · 0&quot; offset');
    expect(html).not.toContain('reference-align-pick');
    expect(html).not.toContain('reference-align-offset-x');
    expect(html).not.toContain('reference-align-floor');
  });

  it('with Upload references: method, Pick points, the offset and rotation as saved, and the floor select', () => {
    const html = render(
      <AlignmentSection
        view={viewWith(WORKED, F2)}
        align={align()}
        store={createModelStore({ objects: floorObjects() })}
      />,
    );
    expect(html).toContain('>2 points<');
    expect(html).toContain('>1 point<');
    expect(html).toContain('data-testid="reference-align-method-two_point"');
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="reference-align-method-two_point"/);
    expect(html).toContain('>Pick points<');
    // Offset (100, 50) is 8' 4" and 4' 2"; rotation 90°.
    expect(html).toMatch(/data-testid="reference-align-offset-x"[^>]*value="8&#x27; 4&quot;"/);
    expect(html).toMatch(/data-testid="reference-align-offset-y"[^>]*value="4&#x27; 2&quot;"/);
    expect(html).toMatch(/data-testid="reference-align-rotation"[^>]*value="90°"/);
    expect(html).toContain('>Floor<');
    expect(html).toContain('>First floor<');
    expect(html).toContain('>Second floor<');
    expect(html).toMatch(new RegExp(`<option value="${F2}" selected="">Second floor`));
  });

  it('a reference with no floor yet shows the open floor in the select', () => {
    const floors = createFloorView();
    floors.setOpenFloor(F2);
    const html = render(
      <AlignmentSection
        view={viewWith(null)}
        align={align(floors)}
        store={createModelStore({ objects: floorObjects() })}
      />,
    );
    expect(html).toMatch(new RegExp(`<option value="${F2}" selected="">Second floor`));
    expect(html).toMatch(/data-testid="reference-align-offset-x"[^>]*value="0&quot;"/);
    expect(html).toMatch(/data-testid="reference-align-rotation"[^>]*value="0°"/);
  });
});
