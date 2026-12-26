// EZD-3153 (AC-EZD-3153-2; spec "Starting a model" item 2 "The user then sets wall heights"): the Wall heights step
// rendered in the real office catalog. One field for all the walls, prefilled with the project's wall height (96 in.
// shows 8' 0"), and the first floor's walls listed with their own heights; Done closes it. The edits themselves are
// wall-heights.test.ts; typing and Done in a browser are app/e2e/import-layout-heights.spec.ts.
import { createWallData, CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { planAfterFinish } from '../import-review/ImportReview';
import { createModelStore } from '../model/model-store';
import { WallHeightsStep } from './WallHeightsStep';

const FLOOR = '00000000-0000-4000-8000-0000000000f1';
const wall = (n: number, height: number): [string, ObjectValue] => {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 12 * n, y: 0 },
    level: FLOOR,
    height,
  });
  if (!made.ok) throw new Error('wall');
  const data = { ...made.data, attributes: { ...made.data.attributes, number: n } };
  return [
    `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data },
  ];
};

const decoded = (v: string | null) => v?.replace(/&#x27;/g, "'").replace(/&quot;/g, '"') ?? null;

const render = (canEdit = true) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <WallHeightsStep
        store={createModelStore({
          objects: new Map<string, ObjectValue>([
            [
              FLOOR,
              {
                type: 'floor',
                schemaVersion: CURRENT_SCHEMA_VERSION,
                data: { name: 'First floor', order: 1 },
              },
            ],
            wall(1, 96),
            wall(2, 108),
          ]),
        })}
        defaultHeight={96}
        canEdit={canEdit}
        onDone={() => {}}
      />
    </MessagesProvider>,
  );

describe('EZD-3153 WallHeightsStep', () => {
  it('shows one field for all the walls prefilled with the default, each wall with its height, and Done', () => {
    const html = render();
    const [panel] = elements(html, 'wall-heights');
    expect(attr(panel!.attrs, 'role')).toBe('dialog');
    expect(html).toContain('Wall heights');
    // The plan's length format (formatLength): 96 in. is 8' 0", 108 in. is 9' 0".
    expect(decoded(attr(elements(html, 'wall-heights-all')[0]!.attrs, 'value'))).toBe(`8' 0"`);
    const rows = elements(html, 'wall-heights-row');
    expect(rows.map((r) => attr(r.attrs, 'data-height'))).toEqual(['96', '108']);
    expect(
      elements(html, 'wall-heights-input').map((i) => decoded(attr(i.attrs, 'value'))),
    ).toEqual([`8' 0"`, `9' 0"`]);
    expect(elements(html, 'wall-heights-input').map((i) => attr(i.attrs, 'aria-label'))).toEqual([
      'Height of Wall 1',
      'Height of Wall 2',
    ]);
    expect(textOf(elements(html, 'wall-heights-done')[0]!.inner)).toBe('Done');
  });

  it('without Edit model the fields and Set are disabled', () => {
    const html = render(false);
    expect(attr(elements(html, 'wall-heights-all')[0]!.attrs, 'disabled')).not.toBeNull();
    expect(attr(elements(html, 'wall-heights-all-set')[0]!.attrs, 'disabled')).not.toBeNull();
  });

  it("a layout import's Confirm opens Plan with the step; other imports open Plan without it", () => {
    const counts = { walls: 4, windows: 0, doors: 1, rooms: 1 };
    expect(planAfterFinish('p1', counts, true)).toBe('/projects/p1?imported=4.0.1.1&heights=1');
    expect(planAfterFinish('p1', counts)).toBe('/projects/p1?imported=4.0.1.1');
  });
});
