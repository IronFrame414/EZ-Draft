// EZD-3086 (spec additions 2026-12-19-model-2-5d-audit.md "Decisions after the audit" "Heights on plans: mounting
// heights never print on plan sheets"; build spec "Generated views > Flattened plan sheets" "No mounting height prints
// on a plan sheet"; behavior test 9; AC-EZD-3086-1 to -3). The model is the sample kitchen with one more device: a
// microwave receptacle on the east wall at 66" to centre, its own height note toggle on with the label MW, so the
// working plan's note reads "MW +66"" (EZD-603). Expected values come from the acceptance criteria: no "+66" on any
// plan sheet (A-1, A-2, D-1, E-1, P-1, K-1, X-1) or in the E-1 PDF page's text; the east wall's elevation prints 66" as
// that device's height to centre (EZD-3047); the working plan's Height notes switch still shows and hides the note.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  MODEL_LAYERS,
  type DrawingItem,
  type DrawingList,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { sampleKitchenModel } from '@ezdraft/geometry/fixtures';
import type { EditorFeatureContext, FeatureReady } from '../../editor/features/types';
import { heightNotesShown } from '../../editor/electrical/height-notes-shown';
import { createFloorView } from '../../editor/floors/floors';
import { createLayerSetting } from '../../editor/layers/layer-setting';
import { createModelLayerState } from '../../editor/layers/model-layer-state';
import type { Objects } from '../../editor/model/patches';
import { createFeaturePage } from '../../editor/shared/feature-page';
import { cabinetViewportDrawingList } from '../../lazy/cabinet-sheet';
import { customViewportDrawingList } from '../../lazy/custom-sheet';
import { electricalViewportDrawingList } from '../../lazy/electrical-sheet';
import { ElevationPart } from '../../lazy/elevation-view/ElevationView';
import { mechanicalViewportDrawingList } from '../../lazy/mechanical-sheet';
import { plumbingViewportDrawingList } from '../../lazy/plumbing-sheet';
import { planDetailItems } from '../../lazy/room-fields';
import { MessagesProvider } from '../messages';
import { catalogFor } from '../../server/messages/catalog';
import { SCREEN_MESSAGES } from '../../server/messages/screen-prefixes';
import { writePdf } from '../../server/jobs/pdf-export/write-pdf';
import { viewportDrawingList } from '../../workers/sheet-job';

const MW = '00000000-0000-4000-8000-000000003086';

type DeviceData = {
  geometry: { point: { x: number; y: number }; host?: { kind: string; height?: number; [k: string]: unknown } };
  status: string;
  level: string;
  attributes: Record<string, unknown>;
};

// The sample kitchen and the microwave receptacle, a copy of the east wall's receptacle at 66" with its note on.
function model(): StoredObject[] {
  const base = sampleKitchenModel();
  const east = base.find((o) => {
    const d = o.data as DeviceData;
    return o.type === 'device' && d.attributes.kind === 'receptacle_duplex' && d.geometry.host?.height === 48;
  })!;
  const d = east.data as DeviceData;
  const mw: DeviceData = {
    ...d,
    geometry: { ...d.geometry, host: { ...d.geometry.host!, height: 66 } },
    status: 'existing',
    attributes: { ...d.attributes, heightNote: true, heightLabel: 'MW' },
  };
  return [...base, { ...east, id: MW, data: mw }];
}
const MODEL = model();
const LEVEL = MODEL.find((o) => o.type === 'floor')!.id;

const texts = (items: readonly DrawingItem[]) =>
  items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));
const heights = (list: DrawingList) => texts(list.items).filter((t) => t.includes('+66'));

describe('EZD-3086 AC-EZD-3086-1 no mounting height on any plan sheet', () => {
  const sheets: [string, () => DrawingList][] = [
    ['A-1', () => viewportDrawingList(MODEL, LEVEL, 'existing', 'existing_layout')],
    ['A-2', () => viewportDrawingList(MODEL, LEVEL, 'proposed', 'floor_plan')],
    ['D-1', () => viewportDrawingList(MODEL, LEVEL, 'demo', 'demolition')],
    ['E-1', () => electricalViewportDrawingList(MODEL, LEVEL, 'proposed')],
    ['P-1', () => plumbingViewportDrawingList(MODEL, LEVEL, 'proposed')],
    ['K-1', () => cabinetViewportDrawingList(MODEL, LEVEL, 'proposed')],
    ['X-1', () => customViewportDrawingList(MODEL, LEVEL, [...MODEL_LAYERS])],
    ['mechanical plan', () => mechanicalViewportDrawingList(MODEL, LEVEL, 'proposed')],
  ];
  for (const [sheet, list] of sheets)
    it(`${sheet}'s drawing list has no "+66"`, () => {
      expect(heights(list())).toEqual([]);
    });

  // P-1 draws no receptacle, so its own device, an ice maker box at 18" with its note on, proves it there.
  it('P-1 draws an ice maker box whose note is on with no "+18"', () => {
    const mw = MODEL.find((o) => o.id === MW)!;
    const d = mw.data as DeviceData;
    const IM = '00000000-0000-4000-8000-000000003087';
    const box: StoredObject = {
      ...mw,
      id: IM,
      data: {
        ...d,
        geometry: { ...d.geometry, host: { ...d.geometry.host!, height: 18 } },
        attributes: { kind: 'ice_maker_box', heightNote: true, heightLabel: 'IM' },
      },
    };
    const list = plumbingViewportDrawingList([...MODEL, box], LEVEL, 'proposed');
    expect(list.items.some((i) => i.objectId === IM)).toBe(true);
    expect(texts(list.items).filter((t) => t.includes('+18'))).toEqual([]);
  });

  it('E-1 still draws the microwave receptacle itself', () => {
    const items = electricalViewportDrawingList(MODEL, LEVEL, 'proposed').items;
    expect(items.some((i) => i.objectId === MW)).toBe(true);
  });

  it('the E-1 PDF page has no "+66" in its text', async () => {
    const bytes = await writePdf({
      size: '24x36',
      title: 'set',
      bookmarks: true,
      sheets: [
        {
          number: 'E-1',
          title: 'Electrical and lighting plan',
          scaleLabel: 'AS NOTED',
          stampAreas: false,
          viewports: [
            {
              list: electricalViewportDrawingList(MODEL, LEVEL, 'proposed'),
              scale: 0.25 / 12,
              area: { x: 1, y: 1, width: 20, height: 14 },
            },
          ],
        },
      ],
    });
    const pdf = await getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false })
      .promise;
    const content = await (await pdf.getPage(1)).getTextContent();
    const text = (content.items as { str?: string }[]).map((i) => i.str ?? '').join(' ');
    // The page's own text is there (its title block), and no height note.
    expect(text).toContain('E-1');
    expect(text).not.toContain('+66');
  });
});

// The Elevation screen over the model, showing the east wall's room face (EZD-3047 elevation-dimensions.test.tsx).
type ObjectValue = Objects extends ReadonlyMap<string, infer V> ? V : never;
const PREFIXES: readonly string[] = SCREEN_MESSAGES['elevation-view'];
const messages = Object.fromEntries(
  Object.entries(catalogFor('office', 'en')).filter(([k]) => PREFIXES.some((p) => k.startsWith(p))),
);
function objectsOf(list: readonly StoredObject[]): Objects {
  const out = new Map<string, ObjectValue>();
  for (const o of list) out.set(o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data } as ObjectValue);
  return out;
}

describe('EZD-3086 AC-EZD-3086-2 the elevation prints the height', () => {
  it("the microwave receptacle's wall elevation prints its height to centre, 66\"", () => {
    const objects = objectsOf(MODEL);
    const host = (MODEL.find((o) => o.id === MW)!.data as DeviceData).geometry.host!;
    const layers = createLayerSetting({ version: () => 0, subscribe: () => () => {} });
    layers.attachModelLayers(createModelLayerState(), () => objects);
    const page = createFeaturePage('elevation');
    page.elevationFace.set({ wallId: host.wallId as string, side: host.side as 'left' | 'right' });
    const ctx = {
      projectId: 'p',
      tool: null,
      store: null,
      floors: createFloorView(),
      mayEdit: true,
      defaults: null,
      canManageDefaults: false,
      page,
      ready: {
        controllers: { routed: { getState: () => ({ objects }), subscribe: () => () => {} }, layers },
      } as unknown as FeatureReady,
      chosenView: 'elevation',
      shownView: 'elevation',
    } as unknown as EditorFeatureContext;
    const canvas = renderToStaticMarkup(
      <MessagesProvider language="en" messages={messages}>
        <ElevationPart part="canvas" ctx={ctx} />
      </MessagesProvider>,
    );
    const deviceHeights = [...canvas.matchAll(/<g data-testid="elevation-dimension"([^>]*)>/g)]
      .map((m) => m[1]!)
      .filter((a) => a.includes('data-kind="device_height"'))
      .map((a) => [/data-length="([^"]*)"/.exec(a)?.[1], /data-text="([^"]*)"/.exec(a)?.[1]]);
    expect(deviceHeights).toContainEqual(['66', '5&#x27; 6&quot;']);
  });
});

// AC-EZD-3086-3 at the editor level is app/e2e/electrical.spec.ts "EZD-603 device height notes" (the left panel's
// Height notes Off hides "MW +66"", On shows it again), unchanged by this ticket; here the working plan's details read
// the same switch (editor/plan/controller.ts passes heightNotesShown.get() to planDetailItems).
describe('EZD-3086 AC-EZD-3086-3 the working plan keeps its Height notes switch', () => {
  const objs = MODEL.map(
    (o) => ({ id: o.id, type: o.type, schemaVersion: o.schema_version, data: o.data }) as unknown as ModelObject,
  );
  const before = heightNotesShown.get();

  it('Height notes on shows "MW +66"" beside the microwave receptacle; off hides it', () => {
    try {
      heightNotesShown.set(true);
      const on = planDetailItems(objs, LEVEL, 10.5, { heightNotes: heightNotesShown.get() });
      expect(on.filter((i) => i.objectId === MW).flatMap((i) => (i.kind === 'text' ? [i.text] : []))).toContain(
        'MW +66"',
      );
      heightNotesShown.set(false);
      const off = planDetailItems(objs, LEVEL, 10.5, { heightNotes: heightNotesShown.get() });
      expect(texts(off).filter((t) => t.includes('+66'))).toEqual([]);
    } finally {
      heightNotesShown.set(before);
    }
  });
});
