// EZD-738 (Q-0763 "P1.0 fixture layout"; R-012 section 6 recommendation 1 "fixture locations (new, moved, existing) on
// the proposed plan"; vault/build/assumptions/EZD-738.md Settled "Which sheets"; AC-EZD-738-1; 11 rule 7): the
// plumbing layout drawn on P-1 (and P-2 ... for further floors), a lazy module loaded by import() from the sheet
// worker (workers/sheet-job.ts runSheetJob) and the PDF export job only when a set has a plumbing layout sheet, so
// both print the same list (R7). A plan viewport on a plumbing layout sheet draws the floor plan of its view with each
// fixture's supply and drain locations (EZD-729, the plan's Plumbing layer diamonds).
//
// EZD-3079 (spec "Sheets and export" row P1 "Plumbing plan: walls, openings, base and tall cabinets, plumbing;
// printed dark: plumbing"; behavior test 7 "On E1 and P1, walls, doors and windows print gray"; AC-EZD-3079-1 to -3;
// vault/build/assumptions/EZD-3079.md): the plan prints through the plumbing row of the EZD-3074 layer table
// (sheet-layers.ts): walls, doors and windows and base and tall cabinets in the gray pen, the plumbing layer dark, wall
// cabinets, electrical and lighting not drawn. The plumbing items draw the symbols the catalog seed gives them
// (EZD-3032, EZD-3033; drawing/symbols.ts): a sink, toilet, tub or prefab shower its library mark, a water or drain
// point the supply and drain tag (one tag where a water and a drain point share a spot, as an appliance creates them,
// EZD-3034), an ice maker box its IM box with no height note. Appliance fixtures (no model layer) are left off. The
// riser sheet is not drawn here.
//
// EZD-3083 (spec "Flattened plan sheets" "a supply-and-drain tag on the plumbing sheet"; AC-EZD-3083-1 to -3): each
// catalog-linked appliance and cabinet box draws the symbol its catalog item gives the plumbing sheet
// (lib/sheets/catalog-symbols.ts): a dishwasher its box in the gray pen and its supply and drain tag dark at its place.
// That tag stands for the water and drain points the appliance created (sourceCabinetId), so they draw no second tag.
import {
  buildDrawingList,
  cabinetPlanItems,
  modelLayerOf,
  P1_FIXTURE_SYMBOLS as KEY_P1_FIXTURE_SYMBOLS,
  planSymbol,
  plumbingLocationItems,
  sheetLayerDrawing,
  sheetShowsObject,
  SHEET_ANNOTATION_SCALE,
  valvePlanItems,
  type DrawingItem,
  type DrawingList,
  type FixtureObject,
  type ModelObject,
  type SheetSvg,
  type SheetView,
  type StoredObject,
  type SymbolId,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { SHEET_LABEL_PT, drawInArea, readInput, viewObjects } from '../../workers/sheet-job';
import { catalogSymbolDrawing, withoutReplaced, type SheetPlanSymbols } from '../../lib/sheets/catalog-symbols';

/** The fixture kinds that print a seeded library symbol on P-1, and that symbol (the seed's sub-category). EZD-2244:
 * the map lives with the symbol key (@ezdraft/geometry symbol-key.ts), so P-1's key draws the same symbol. */
export const P1_FIXTURE_SYMBOLS: Readonly<Record<string, SymbolId>> = KEY_P1_FIXTURE_SYMBOLS;

/** The utility point kinds that print the supply and drain tag on P-1. */
const TAGGED_UTILITY_KINDS: ReadonlySet<string> = new Set(['water', 'drain']);

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (typeof v === 'object' && v !== null ? (v as Rec) : {});
const attrs = (o: ModelObject): Rec => rec(rec(o.data).attributes);
const statusOf = (o: ModelObject) => (o.data as { status: DrawingItem['layer'] }).status;

const symbolFixture = (o: ModelObject): boolean =>
  o.type === 'fixture' && Object.hasOwn(P1_FIXTURE_SYMBOLS, String(attrs(o).kind));
const taggedUtility = (o: ModelObject): boolean =>
  o.type === 'utility_point' && TAGGED_UTILITY_KINDS.has(String(attrs(o).kind));

const asStored = (o: ModelObject): StoredObject => ({ id: o.id, type: o.type, schema_version: 0, data: o.data });

// The seeded symbol of a sink, toilet, tub or prefab shower at its centre, turned with its axis (the library marks
// face +y as their back, the fixture's back is the axis's left), and its supply and drain locations.
function fixtureSymbol(o: FixtureObject, textPt: number): DrawingItem[] {
  const { center, axis } = o.data.geometry;
  const rotation = (Math.atan2(axis.y, axis.x) * 180) / Math.PI;
  return [
    ...planSymbol(P1_FIXTURE_SYMBOLS[o.data.attributes.kind]!, center, rotation, {
      layer: o.data.status,
      objectId: o.id,
      textPt,
    }),
    ...plumbingLocationItems(o),
  ];
}

// The supply and drain tag of each water and drain point, one per spot.
function utilityTags(points: readonly ModelObject[], textPt: number): DrawingItem[] {
  const seen = new Set<string>();
  const out: DrawingItem[] = [];
  for (const o of points) {
    const p = rec(rec(o.data).geometry).point as { x: number; y: number };
    const key = `${p.x.toFixed(3)},${p.y.toFixed(3)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(...planSymbol('supply_drain_tag', p, 0, { layer: statusOf(o), objectId: o.id, textPt }));
  }
  return out;
}

// The ice maker boxes' IM marks at their plan points, with no height note (AC-EZD-3079-3).
function iceMakerBoxes(onFloor: readonly ModelObject[], model: readonly ModelObject[], textPt: number): DrawingItem[] {
  return onFloor.flatMap((o) => {
    if (o.type !== 'device' || o.data.attributes.kind !== 'ice_maker_box') return [];
    const at = devicePlanPoint(o, model);
    if (at === null) return [];
    return planSymbol('ice_maker_box', at, 0, { layer: o.data.status, objectId: o.id, textPt });
  });
}

// The plumbing plan of one viewport (its floor, its view), as P-1 prints it.
export function plumbingViewportDrawingList(
  objects: readonly StoredObject[],
  level: string,
  view?: SheetView,
  planSymbols?: SheetPlanSymbols,
): DrawingList {
  const viewed = viewObjects(objects, view);
  const catalog = catalogSymbolDrawing(viewed, level, 'plumbing', planSymbols, SHEET_LABEL_PT);
  // A point the appliance created is drawn by the appliance's own tag.
  const sourceOf = (o: ModelObject) => String(attrs(o).sourceCabinetId ?? '').toLowerCase();
  const model = viewed.map(asStored);
  const lvl = level.toLowerCase();
  const onLevel = (o: ModelObject) => String(rec(o.data).level ?? '').toLowerCase() === lvl;
  // Appliance fixtures have no model layer: P-1's row does not show them.
  const appliance = (o: ModelObject) => o.type === 'fixture' && modelLayerOf(asStored(o), model) === null;
  const symbols = viewed.filter((o) => onLevel(o) && symbolFixture(o));
  const tags = viewed.filter((o) => onLevel(o) && taggedUtility(o) && !catalog.drew.has(sourceOf(o)));
  const drawn = withoutReplaced(viewed, catalog).filter((o) => !symbolFixture(o) && !taggedUtility(o) && !appliance(o));
  const list = buildDrawingList(
    { objects: drawn },
    { level, dimensionTextPt: SHEET_LABEL_PT, roomHatch: null, roomLabelPt: SHEET_LABEL_PT },
    [],
    {
      // EZD-3085: the devices P-1 prints (its plumbing layer: the ice maker boxes) are stacked 10" apart with leaders.
      stackSymbols: sheetShowsObject('plumbing'),
      extraItems: (onFloor, _lvl, pt) => [
        ...symbols.flatMap((o) => fixtureSymbol(o as FixtureObject, pt)),
        ...utilityTags(tags, pt),
        ...iceMakerBoxes(onFloor, viewed, pt),
        ...onFloor.flatMap((o) => (o.type === 'fixture' ? plumbingLocationItems(o as FixtureObject) : [])),
        // EZD-662: and the valves.
        ...valvePlanItems(onFloor, SHEET_ANNOTATION_SCALE),
        // The hosted cabinets as the working plan draws them (EZD-3039); the row keeps base and tall.
        ...cabinetPlanItems(onFloor, level, viewed),
      ],
    },
  );
  const printed = sheetLayerDrawing(list, 'plumbing', objects);
  return catalog.items.length === 0 ? printed : { ...printed, items: [...printed.items, ...catalog.items] };
}

// One plumbing viewport's sheet SVG (a `plumbing` sheet job input), with its print marks.
export function plumbingSheetJob(input: unknown): SheetSvg {
  const { objects, level, scale, fit, area, view, planSymbols } = readInput(input);
  return drawInArea(plumbingViewportDrawingList(objects, level, view, planSymbols), scale, area, undefined, fit);
}
