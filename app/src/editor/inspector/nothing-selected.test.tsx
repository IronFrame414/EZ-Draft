// EZD-3066 (2.5D build spec "Input and editing > Inspector fields", Nothing selected row; "Device mounting defaults
// (editable)"; "Project and levels" defaults.islandBaseHeight "Default 34 1/2"; "Acceptance tests > Sample model" and
// "Expected results" Floor area 171.3 SF; AC-EZD-3066-1..3). Expected numbers are the spec's: 16", 48", 48", 66", 12"
// and 34 1/2"; the AC's 18"; the sample kitchen's 171.3 SF, five wall segments (a rectangle whose south wall's west 90"
// is demo), one door and one window, and 16 cabinets (north run 6 base and 4 wall, east REF36, W3615 and T2484, island
// 3). Markup through renderToStaticMarkup (MessagesProvider, L-020). No browser, no live service.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import { effectiveDefaults } from '../../lib/defaults/values';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { catalogFor } from '../../server/messages/catalog';
import { placeToolbarDevice } from '../electrical/device-toolbar';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { createProjectDefaults } from '../project-defaults';
import { NothingSelected } from './NothingSelected';
import {
  editProjectDefault,
  modelCounts,
  roomAreas,
  saveProjectDefaults,
} from './nothing-selected';

const PROJECT = '0e000000-0000-4000-8000-000000000001';

const kitchen = (): Objects =>
  new Map<string, ObjectValue>(
    sampleKitchenModel().map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );
const levelOf = (objects: Objects) => [...objects].find(([, v]) => v.type === 'floor')![0];

const decode = (s: string) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&');
const strip = (s: string) =>
  decode(s.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
const inner = (html: string, testId: string): string => {
  const at = html.indexOf(`data-testid="${testId}"`);
  if (at < 0) return '';
  const start = html.lastIndexOf('<', at);
  const name = html.slice(start + 1).match(/^\w+/)![0];
  let depth = 0;
  const re = new RegExp(`<(/?)${name}\\b[^>]*>`, 'g');
  re.lastIndex = start;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, m.index + m[0].length);
  }
  return html.slice(start);
};
const valueOf = (html: string, testId: string): string | null => {
  const m = html.match(
    new RegExp(
      `data-testid="${testId}"[^>]*value="([^"]*)"|value="([^"]*)"[^>]*data-testid="${testId}"`,
    ),
  );
  return m ? decode(m[1] ?? m[2]!) : null;
};

const fresh = () =>
  createProjectDefaults({ projectId: PROJECT, initial: effectiveDefaults({}, {}) });

function render(o: {
  objects?: Objects;
  canEdit?: boolean;
  defaults?: ReturnType<typeof fresh> | null;
}): string {
  const objects = o.objects ?? kitchen();
  const store = createModelStore({ objects });
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <NothingSelected
        store={store}
        objects={objects}
        level={levelOf(objects)}
        canEdit={o.canEdit ?? true}
        coarse={false}
        defaults={o.defaults === undefined ? fresh() : o.defaults}
        save={async () => true}
      />
    </MessagesProvider>,
  );
}

const MOUNTING: readonly (readonly [string, string, string])[] = [
  ['mounting_receptacle', 'Receptacle', '16"'],
  ['mounting_switch', 'Switch, 3-way, dimmer', '48"'],
  ['mounting_dedicated_receptacle', 'Dedicated receptacle', '48"'],
  ['mounting_wall_sconce', 'Wall sconce', '66"'],
  ['mounting_ice_maker_box', 'Ice maker box', '12"'],
];

describe('EZD-3066 AC-EZD-3066-1: the default mounting heights and island height of a new project', () => {
  it('lists the five mounting defaults 16", 48", 48", 66", 12" and island height 34 1/2", editable', () => {
    const html = render({});
    for (const [key, label, value] of MOUNTING) {
      const row = inner(html, `inspector-nothing-${key}`);
      expect(strip(row), key).toContain(label);
      expect(valueOf(row, `inspector-nothing-${key}-input`), key).toBe(value);
    }
    const island = inner(html, 'inspector-nothing-island_base_height');
    expect(strip(island)).toContain('Island height');
    expect(valueOf(island, 'inspector-nothing-island_base_height-input')).toBe('34 1/2"');
    expect(strip(inner(html, 'inspector-nothing-mounting'))).toContain('Default mounting heights');
  });

  it('without Edit model the same values are read only; the empty inspector words stay on top', () => {
    const html = render({ canEdit: false });
    expect(html).not.toContain('inspector-nothing-mounting_receptacle-input');
    expect(strip(inner(html, 'inspector-nothing-mounting_receptacle-value'))).toBe('16"');
    expect(strip(inner(html, 'inspector-nothing-island_base_height-value'))).toBe('34 1/2"');
    expect(strip(inner(html, 'inspector-empty'))).toContain(
      'Select something on the plan to see its details here.',
    );
    expect(html).toContain('data-inspector-kind="empty"');
  });

  it('with no project Defaults (none loaded) it shows the spec numbers', () => {
    const html = render({ defaults: null, canEdit: false });
    expect(strip(inner(html, 'inspector-nothing-mounting_wall_sconce-value'))).toBe('66"');
  });
});

describe('EZD-3066 AC-EZD-3066-2: changing the receptacle default is one undo step and moves later placements only', () => {
  it('a receptacle placed before stays at 16", one placed after lands at 18"; Undo walks back in order', async () => {
    const objects = kitchen();
    const level = levelOf(objects);
    const store = createModelStore({ objects });
    const defaults = fresh();
    const saved: Record<string, number>[] = [];
    const save = async (v: Record<string, number>) => {
      saved.push(v);
      return true;
    };
    // Open floor, away from every counter run: the middle of the room's south half.
    const at = { x: 72, y: 30 };
    const place = (id: string) => {
      const c = placeToolbarDevice('receptacle', 'receptacle_duplex', at, {
        level,
        newId: () => id,
        status: 'new',
        protection: null,
        mounting: defaults.get(),
      })!;
      store.applyEdit([c]);
    };
    const A = '0e000000-0000-4000-8000-00000000000a';
    const B = '0e000000-0000-4000-8000-00000000000b';
    const height = (id: string) =>
      (store.getState().objects.get(id)?.data.attributes as { height?: number } | undefined)
        ?.height;

    place(A);
    const pastBefore = store.getState().past.length;
    expect(editProjectDefault({ store, defaults, save }, 'mounting_receptacle', '18')).toBeNull();
    expect(store.getState().past.length).toBe(pastBefore + 1);
    expect(defaults.get().mounting_receptacle).toBe(18);
    place(B);
    expect(height(A)).toBe(16);
    expect(height(B)).toBe(18);

    store.undo(); // B
    expect(store.getState().objects.has(B)).toBe(false);
    expect(defaults.get().mounting_receptacle).toBe(18);
    store.undo(); // the default
    expect(defaults.get().mounting_receptacle).toBe(16);
    expect(height(A)).toBe(16);
    store.undo(); // A
    expect(store.getState().objects.has(A)).toBe(false);

    store.redo(); // A
    store.redo(); // the default
    expect(defaults.get().mounting_receptacle).toBe(18);
    expect(height(A)).toBe(16);
    await Promise.resolve();
    expect(saved).toEqual([
      { mounting_receptacle: 18 },
      { mounting_receptacle: 16 },
      { mounting_receptacle: 18 },
    ]);
  });

  it('an unchanged or refused value is no step and no save', () => {
    const store = createModelStore({ objects: kitchen() });
    const defaults = fresh();
    const save = vi.fn(async () => true);
    expect(editProjectDefault({ store, defaults, save }, 'mounting_receptacle', '16"')).toBeNull();
    expect(editProjectDefault({ store, defaults, save }, 'mounting_receptacle', 'abc')).toBe(
      'office.length.refused',
    );
    expect(editProjectDefault({ store, defaults, save }, 'island_base_height', '0')).toBe(
      'office.length.refused',
    );
    expect(store.getState().past).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
  });

  it('a refused save reads the project values back and says so', async () => {
    const store = createModelStore({ objects: kitchen() });
    const fetchImpl = vi.fn(async () =>
      Response.json({ defaults: effectiveDefaults({}, {}) }, { status: 200 }),
    );
    const defaults = createProjectDefaults({
      projectId: PROJECT,
      initial: effectiveDefaults({}, {}),
      fetchImpl: fetchImpl as never,
    });
    const onFailed = vi.fn();
    editProjectDefault(
      { store, defaults, save: async () => false, onFailed },
      'mounting_switch',
      '44',
    );
    expect(defaults.get().mounting_switch).toBe(44);
    await vi.waitFor(() => expect(onFailed).toHaveBeenCalled());
    expect(defaults.get().mounting_switch).toBe(48);
  });

  it('the save is the project settings PATCH of the value, with this tab’s lock epoch', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    const ok = await saveProjectDefaults(
      PROJECT,
      () => 7,
      fetchImpl as never,
    )({ mounting_receptacle: 18 });
    expect(ok).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`/api/projects/${PROJECT}/settings`);
    expect(init.method).toBe('PATCH');
    expect(JSON.parse(init.body as string)).toEqual({
      defaults: { mounting_receptacle: 18 },
      lockEpoch: 7,
    });
    const refused = vi.fn(async () => new Response('{}', { status: 409 }));
    expect(await saveProjectDefaults(PROJECT, () => 7, refused as never)({ x: 1 })).toBe(false);
  });
});

describe('EZD-3066 AC-EZD-3066-3: model counts and room area on the sample kitchen', () => {
  it('the room area line reads Kitchen 171.3 SF', () => {
    const objects = kitchen();
    expect(roomAreas(objects, levelOf(objects)).map((r) => [r.name, r.areaSqFt])).toEqual([
      ['Kitchen', 171.3],
    ]);
    const html = render({ objects });
    expect(strip(inner(html, 'inspector-nothing-room'))).toBe('Kitchen 171.3 SF');
    expect(strip(inner(html, 'inspector-nothing-room-area'))).toBe('171.3 SF');
  });

  it('counts walls, openings and cabinets of the sample kitchen', () => {
    const objects = kitchen();
    const c = modelCounts(objects, levelOf(objects));
    expect([c.walls, c.openings, c.cabinets]).toEqual([5, 2, 16]);
    const html = render({ objects });
    expect(strip(inner(html, 'inspector-nothing-count-walls'))).toBe('Walls 5');
    expect(strip(inner(html, 'inspector-nothing-count-openings'))).toBe('Openings 2');
    expect(strip(inner(html, 'inspector-nothing-count-cabinets'))).toBe('Cabinets 16');
    expect(strip(inner(html, 'inspector-nothing-count-devices'))).toBe(`Devices ${c.devices}`);
  });

  it('each count changes by one when a wall, opening, cabinet or device is added or deleted', () => {
    const base = kitchen();
    const level = levelOf(base);
    const before = modelCounts(base, level);
    const sample = (type: string) => [...base].find(([, v]) => v.type === type)!;
    const types = [
      ['wall', 'walls'],
      ['opening', 'openings'],
      ['cabinet_box', 'cabinets'],
      ['device', 'devices'],
    ] as const;
    for (const [type, key] of types) {
      const [id, value] = sample(type);
      const added = new Map(base).set('0e000000-0000-4000-8000-0000000000ff', value);
      expect(modelCounts(added, level)[key], `${type} added`).toBe(before[key] + 1);
      const deleted = new Map(base);
      deleted.delete(id);
      expect(modelCounts(deleted, level)[key], `${type} deleted`).toBe(before[key] - 1);
      for (const other of types.filter((t) => t[1] !== key)) {
        expect(modelCounts(added, level)[other[1]]).toBe(before[other[1]]);
      }
    }
  });

  it('objects on another floor are not counted, and a floor with no rooms says so', () => {
    const objects = kitchen();
    const level = levelOf(objects);
    const other = '0e000000-0000-4000-8000-0000000000f2';
    const moved = new Map(objects);
    for (const [id, v] of objects)
      if (v.type === 'wall' || v.type === 'room')
        moved.set(id, { ...v, data: { ...v.data, level: other } });
    expect(modelCounts(moved, level).walls).toBe(0);
    expect(roomAreas(moved, level)).toEqual([]);
    const html = render({ objects: moved });
    expect(strip(inner(html, 'inspector-nothing-no-rooms'))).toBe('No rooms on this floor.');
  });
});
