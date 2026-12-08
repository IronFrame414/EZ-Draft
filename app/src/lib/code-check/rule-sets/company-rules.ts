// EZD-2034 slot · Company rules C-01 to C-10 (code: company; part: C-01 to C-10). Q-0913 (Josh, "913 A";
// vault/spec/code-check-rules.md "Company rules"): Worth Properties standards, not code, each run only while its switch
// in Settings > Defaults is on (on by default). The results carry code 'company', so the Check panel's reference reads
// "Company rule" and each rule's own line starts "Company rule" (en.ts office.check_detail.c_*). C-01 to C-06, C-08
// and C-10 are the geometry package's (packages/geometry/src/code-check/rules/company-rules/index.ts); C-07 and C-09
// are built here, since they read the permit set and the rooms along a wall. Registered on every edition, as the bath
// clearance company rules are (assumptions EZD-611a, EZD-228). vault/build/assumptions/EZD-2034.md records the readings.
import type { CodeRule, ModelObject, RuleContext, RuleOutcome } from '@ezdraft/geometry';
import {
  COMPANY_RULE_IDS,
  COMPANY_RULES,
  companyRule,
} from '@ezdraft/geometry/code-check/rules/company-rules';
import { isAnchorRoom, isDemo, isNew, modelIndex, type ModelIndex, type WallObject } from '../model-index';
import { defineRuleSetSlot, slotRuleSets } from './slot';

const lower = (s: string) => s.toLowerCase();
const pass: RuleOutcome = { status: 'pass' };

// C-07 EC verification note: the project value check-run.ts sets from the permit set, the numbers of its electrical
// sheets that print no "electrical contractor of record verifies" note (lib/sheets/electrical-kinds.ts ecNoteFor). A run
// that did not read the set gives none and is not checked. Reported once, on the project's anchor room.
export const EC_NOTE_MISSING_SHEETS = 'ec_note_missing_sheets';
function ecNoteMissing(_o: ModelObject, ctx: RuleContext): RuleOutcome {
  const v = ctx.project[EC_NOTE_MISSING_SHEETS];
  const sheets = Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : [];
  return sheets.length === 0 ? pass : { status: 'fail', values: { sheets: sheets.join(', ') } };
}

// C-09 Bearing wall opened (EZD-215's change rule makes an engineer_note per wall and action): a bearing wall given a
// New opening with no 'opening' note for it, or set to Demo with no 'demo' or 'delete' note. Unlike RC-015, any note
// clears it (its letter is RC-015's to ask for). The engine never checks a Demo wall, so that one is reported on the
// first room along it, once per wall; a wall deleted outright is gone, and EZD-215 always leaves its note.
type Note = Extract<ModelObject, { type: 'engineer_note' }>;
const notedFor = (index: ModelIndex, wallId: string, actions: readonly string[]): boolean =>
  index.model.objects.some(
    (n): n is Note =>
      n.type === 'engineer_note' &&
      lower(n.data.attributes.wallId) === lower(wallId) &&
      actions.includes(n.data.attributes.action),
  );
const isBearingWall = (o: ModelObject): o is WallObject => o.type === 'wall' && o.data.attributes.bearing;
const unnotedOpening = (index: ModelIndex, w: WallObject): boolean =>
  !isDemo(w) && index.openingsOn(w).some(isNew) && !notedFor(index, w.id, ['opening']);
const UNNOTED_DEMO = new WeakMap<ModelIndex, Set<string>>();
function unnotedDemoRooms(index: ModelIndex): Set<string> {
  let rooms = UNNOTED_DEMO.get(index);
  if (rooms !== undefined) return rooms;
  rooms = new Set();
  for (const w of index.model.objects) {
    if (!isBearingWall(w) || !isDemo(w) || notedFor(index, w.id, ['demo', 'delete'])) continue;
    const first = index.bordersOf(w)[0]?.room;
    if (first !== undefined) rooms.add(lower(first.id));
  }
  UNNOTED_DEMO.set(index, rooms);
  return rooms;
}
const bearingOpened = (o: ModelObject, ctx: RuleContext): boolean => {
  const index = modelIndex(ctx.model);
  if (isBearingWall(o)) return unnotedOpening(index, o);
  return o.type === 'room' && unnotedDemoRooms(index).has(lower(o.id));
};
const bearingFail = (o: ModelObject): RuleOutcome => ({
  status: 'fail',
  values: { action: o.type === 'room' ? 'demo' : 'opening' },
});

const APP_RULES: readonly CodeRule[] = [
  companyRule({ id: 'C-07', appliesTo: ['room'], trigger: 'whole_dwelling', when: isAnchorRoom, test: ecNoteMissing }),
  companyRule({ id: 'C-09', appliesTo: ['wall', 'room'], when: bearingOpened, test: bearingFail }),
];

/** C-01 to C-10 in order. */
export const COMPANY_RULE_SET: readonly CodeRule[] = COMPANY_RULE_IDS.map((id) => {
  const rule = [...COMPANY_RULES, ...APP_RULES].find((r) => r.id === id);
  if (rule === undefined) throw new Error(`EZD-2034: ${id} has no rule`);
  return rule;
});

export const slot = defineRuleSetSlot({
  ticket: 'EZD-2034',
  code: 'company',
  part: 'C-01 to C-10',
  ruleSets: (editions) => slotRuleSets(editions, COMPANY_RULE_SET),
});
