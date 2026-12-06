// EZD-652 (Q-0789; phase-57 EZD-652 "Turns on RC-030, RC-031, RC-032, RC-033, RC-034. Panel size is wall length times
// height, or window width times height"; AC-EZD-652-1 to -3; vault/build/assumptions/EZD-652.md): the glass block
// rules, switched on against a glass block wall (a wall with a Glass block layer) and a glass block window (an opening
// whose infill is glass_block), both from EZD-644. The construction rule file (./fbc-construction-rules.ts) takes these
// bodies; this file imports no rule file.
//
// The unit (type and thickness) is the wall's or the opening's own `glassBlockUnit` (schema/wall.ts), null until set,
// never a pass, and named in the inspector's own words (Settled wording row: Unit type, Unit thickness, Design wind
// pressure). An exterior infill's design wind pressure is the opening's `designPressure` (psf).
import type { CodeRule, ModelObject, RuleContext, RuleOutcome } from '@ezdraft/geometry';
import { isNew, modelIndex, type OpeningObject, type WallObject } from './model-index';

type Body = Pick<CodeRule, 'appliesTo' | 'when' | 'test'>;

const PASS: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({ status: 'fail', values });
const missing = (need: string): RuleOutcome => ({ status: 'missing', need });
const tol = 1e-6;
const SQ_IN_PER_SQ_FT = 144;

// The inspector's own field words (Settled wording row) and the RC-032 code figure (Settled row "Panel size and the
// RC-032 code figure").
export const GLASS_BLOCK_NEED = {
  unit: 'Unit type and unit thickness',
  designPressure: 'Design wind pressure',
  figure: 'Standard-unit panel size above 20 psf (FBC-R Figure R607.4.2)',
} as const;
const NEED = GLASS_BLOCK_NEED;

// Numbers from the catalog's check text (inches, square feet, psf).
export const GLASS_BLOCK_NUMBERS = {
  // RC-030: standard units at least 3-7/8 in. thick; thin units at least 3-1/8 in. (hollow) or 3 in. (solid).
  minThickness: { standard: 3.875, thin: 3.125, solid_thin: 3 },
  // RC-031: interior panels at most 250 sq ft standard or 150 sq ft thin, 25 ft wide and 20 ft high.
  interiorStandardSqFt: 250,
  interiorThinSqFt: 150,
  interiorWidth: 300,
  interiorHeight: 240,
  // RC-032: exterior thin-unit panels at most 85 sq ft, 15 ft wide, 10 ft high, and none above 20 psf; standard-unit
  // panels 144 sq ft at 20 psf (above it, the code figure).
  exteriorThinSqFt: 85,
  exteriorThinWidth: 180,
  exteriorThinHeight: 120,
  exteriorStandardSqFt: 144,
  pressurePsf: 20,
} as const;
const N = GLASS_BLOCK_NUMBERS;

export const isGlassBlockWall = (o: ModelObject): o is WallObject =>
  o.type === 'wall' && o.data.attributes.layers.some((l) => l.material === 'glass_block');
export const isGlassBlockInfill = (o: ModelObject): o is OpeningObject =>
  o.type === 'opening' && o.data.attributes.infill === 'glass_block';
const isGlassBlock = (o: ModelObject) => isGlassBlockWall(o) || isGlassBlockInfill(o);
/** A New glass block wall or glass block window: the panel the rules name. */
export const isNewGlassBlock = (o: ModelObject) => isGlassBlock(o) && isNew(o);

const unitOf = (o: ModelObject) =>
  (o as WallObject | OpeningObject).data.attributes.glassBlockUnit ?? null;

/** The panel's width and height (inches): a wall's length and height, or a window's width and height. */
export function panelSize(o: ModelObject): { width: number; height: number } {
  if (o.type === 'wall') {
    const { start, end } = o.data.geometry;
    return { width: Math.hypot(end.x - start.x, end.y - start.y), height: o.data.attributes.height };
  }
  const a = (o as OpeningObject).data.attributes;
  return { width: a.width, height: a.height };
}
const sqFt = (s: { width: number; height: number }) => Math.round((s.width * s.height * 1e4) / SQ_IN_PER_SQ_FT) / 1e4;

// RC-030: the unit is at least its type's thickness.
export function unitThickness(o: ModelObject): RuleOutcome {
  const unit = unitOf(o);
  if (unit === null) return missing(NEED.unit);
  const min = N.minThickness[unit.unitType];
  return unit.thickness < min - tol ? fail({ unitType: unit.unitType, thicknessIn: unit.thickness, minIn: min }) : PASS;
}

// RC-031: an interior panel at most 25 ft wide and 20 ft high (read first: neither needs the unit), and at most 250 sq
// ft with standard units or 150 sq ft with thin ones.
export function interiorPanel(o: ModelObject): RuleOutcome {
  const size = panelSize(o);
  if (size.width > N.interiorWidth + tol) return fail({ widthIn: size.width, maxIn: N.interiorWidth });
  if (size.height > N.interiorHeight + tol) return fail({ heightIn: size.height, maxIn: N.interiorHeight });
  const unit = unitOf(o);
  if (unit === null) return missing(NEED.unit);
  const max = unit.unitType === 'standard' ? N.interiorStandardSqFt : N.interiorThinSqFt;
  const area = sqFt(size);
  return area > max + tol ? fail({ unitType: unit.unitType, areaSqFt: area, maxSqFt: max }) : PASS;
}

// RC-032: an exterior thin-unit panel at most 85 sq ft, 15 ft wide and 10 ft high (read before the pressure), and not
// above 20 psf; a standard-unit panel at most 144 sq ft at 20 psf or less, and above 20 psf the code figure decides,
// which the catalog does not give (Settled row).
export function exteriorPanel(o: ModelObject): RuleOutcome {
  const unit = unitOf(o);
  if (unit === null) return missing(NEED.unit);
  const size = panelSize(o);
  const area = sqFt(size);
  const pressure = (o as OpeningObject).data.attributes.designPressure ?? null;
  if (unit.unitType !== 'standard') {
    if (area > N.exteriorThinSqFt + tol) return fail({ unitType: unit.unitType, areaSqFt: area, maxSqFt: N.exteriorThinSqFt });
    if (size.width > N.exteriorThinWidth + tol) return fail({ widthIn: size.width, maxIn: N.exteriorThinWidth });
    if (size.height > N.exteriorThinHeight + tol) return fail({ heightIn: size.height, maxIn: N.exteriorThinHeight });
    if (pressure === null) return missing(NEED.designPressure);
    return pressure > N.pressurePsf + tol ? fail({ unitType: unit.unitType, pressurePsf: pressure, maxPsf: N.pressurePsf }) : PASS;
  }
  if (pressure === null) return missing(NEED.designPressure);
  if (pressure > N.pressurePsf + tol) return missing(NEED.figure);
  return area > N.exteriorStandardSqFt + tol
    ? fail({ unitType: unit.unitType, areaSqFt: area, maxSqFt: N.exteriorStandardSqFt })
    : PASS;
}

const isOutside = (o: ModelObject, ctx: RuleContext): boolean => {
  const index = modelIndex(ctx.model);
  return o.type === 'wall' ? index.isOuterWall(o) : index.isExteriorOpening(o);
};

export const GLASS_BLOCK_RC_030: Body = {
  appliesTo: ['wall', 'opening'],
  when: (o) => isNewGlassBlock(o),
  test: (o) => unitThickness(o),
};

// RC-031 on an interior panel: a glass block wall with drawn rooms on both sides (or marked not exterior) or a glass
// block window in an interior opening. An outside glass block wall is neither interior nor an infill (Open row).
export const GLASS_BLOCK_RC_031: Body = {
  appliesTo: ['wall', 'opening'],
  when: (o, ctx) => isNewGlassBlock(o) && !isOutside(o, ctx),
  test: (o) => interiorPanel(o),
};

// RC-032 on a glass block window in an exterior wall opening (its applies_to).
export const GLASS_BLOCK_RC_032: Body = {
  appliesTo: ['opening'],
  when: (o, ctx) => isNewGlassBlock(o) && isGlassBlockInfill(o) && isOutside(o, ctx),
  test: (o) => exteriorPanel(o),
};
