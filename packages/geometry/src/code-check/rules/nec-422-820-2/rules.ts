// EZD-639 (phase-06 EZD-639; 09c Code check engine, Code rules catalog; R26 R34; AC-EZD-639-1..4; vault/build/
// assumptions/EZD-630.md Settled rows for EZD-630 to EZD-639; assumptions/EZD-639.md Settled and Open rows): catalog
// rules NE4-063 to NE4-137 (vault/spec/code-rules.json, no NE4-124): NEC Art. 440 air conditioning, 445 and 702
// generators and standby, 690, 705, 706 and 480 solar and batteries, 625 EV charging, 680 hydromassage tubs, spas and
// pools, 725 and 800-820 low voltage and communications, FBC-R R314 smoke alarms and R328 energy storage, Chapter 9
// tables and the voltage-drop note. 16 Automatic, 8 Needs data and 50 Reminder rules. Pure.
//
// Sections per edition come from the catalog's section_now (8th Edition with the 2020 NEC) and section_next (9th
// Edition with the 2023 NEC) columns, the code (NEC, or FBC-R for NE4-085 and NE4-121 to 123), trigger and link from
// its code, trigger and url columns. The catalog itself is never imported at run time (CLAUDE.md rule 11):
// ./nec-422-820-2.test.ts compares this table with it. NE4-064's sentence is new in the 2023 NEC, so it is registered
// for the 9th Edition only (EZD-630 Settled "Edition sentinels for NEC").
//
// What runs (the rest is registered and never run, NOT_CHECKED_IDS):
//   NE4-098, 099 (hydromassage tub circuit and nearby receptacles; Settled "NE4-098, 099, 101"), NE4-135 (voltage
//   drop, an information note led by NE2-072; Settled "NE4-135 voltage drop"), and NE4-101 as the Checklist item
//   "Show an access panel for the tub pump" (registered as a Reminder, the NE2-103 pattern).
//   NE4-121 to 123 (smoke alarms) read EZD-617's R3-117 upgrade trigger, so the app builds them
//   (app/src/lib/code-check/rule-sets/nec-422-820-2.ts, APP_RULE_IDS) with nec422820Part2Rule.
// Reminder triggers (EZD-630 Settled "Reminder triggers for NEC"; the full list is an Open row of
// assumptions/EZD-639.md). Each appears once, on the first object in model order that meets it, except NE4-101 and
// NE4-132, which appear on each object:
//   NE4-063, 068, 069: a New condenser (the compressor; NE4-068 only when its MOCP is not typed, "without MOCP
//     marking"). NE4-064 (9th only), 065: a New air handler or condenser, or (EZD-669) a New disconnect serving one.
// EZD-669 (Q-0791; ./disconnect.ts): NE4-067 runs on each New air handler and condenser: a disconnect serving it within
//   sight, with a clear working space in front of it. It leaves the not-checked list.
//   NE4-096: a panel whose load calc holds a New EV charger load, or (EZD-672) a New EV charger.
//   NE4-097, 100, 102, 103: a New hydromassage tub.
//   NE4-115 to 120: a New low-voltage device (data, TV, doorbell, speaker). NE4-127, 128: a New data or TV outlet.
//     NE4-130: a New TV outlet (coax).
//   NE4-129: service work (a New main panel, or the Service upgrade or Like-for-like case). NE4-132: each circuit wired
//     in EMT or PVC conduit. NE4-133, 134: a circuit with a run length (the voltage-drop calculation runs).
//   NE4-136, 137: a panel with a New load in its load calc, a New panel, or the Service upgrade case.
//   EZD-660 (./pool-spa.ts): NE4-104, 109 a New indoor spa; NE4-111 to 114 a live pool, New or Existing (the rules are
//     about work near a pool, which is most often Existing; AC-EZD-660-3 "a project with a pool").
// EZD-660 also runs NE4-105 to 108 (an indoor spa against receptacles, lights, fans and switches in its room) and
//   NE4-110 (Needs data: a New spa's Listed integral GFCI, then its electric point's or circuit's GFCI).
// Not checked (EZD-630 Settled "Rules on things the model cannot draw", "Ids that phase 57 switches on", "Triggers"):
//   NE4-066, 070 to 073 (room A/C), 074 to 078 and 081 (standby generator, EZD-658),
//   079, 080 (portable generator inlet), 082, 083 (solar PV), 084 to 086 (home battery),
//   125 (fire alarm panel), 126 (new dwellings only), 131 (fiber).
// EZD-672 (Q-0791; vault/build/assumptions/EZD-672.md): NE4-087 to NE4-095 run on each New EV charger (the device kind
//   ev_charger of EZD-665, its fields in the EZD-671 inspector); NE4-089 is its Checklist item "Label the adjusted
//   rating durably" when Load management is set (registered as a Reminder, the NE4-101 pattern). See "EV charger".
import { fixtureOutline } from '../../../fixtures/fixtures';
import { generalCircuitAmps, voltageDrop } from '../../../rules/voltage-drop';
import type { ModelDocument, ModelObject, ObjectType } from '../../../schema';
import type {
  CodeRule,
  RuleContext,
  RuleOutcome,
  RuleSet,
  RuleTrigger,
  RuleType,
} from '../../engine';
import { reach } from '../nec-100-230-2/rules';
import { serviceWork } from '../nec-100-230-4/rules';
import {
  codeValue,
  deviceLocation,
  deviceRooms,
  distanceToOutline,
  gfciProtected,
  isDeviceOf,
  isFixtureOf,
  devicePoint,
  isNew,
  live,
  numberOf,
  outdoorsIn,
  roomsAt,
  sameId,
  sameLevel,
  textOf,
  tol,
  yesNo,
  type Circuit,
  type Device,
  DEDICATED_RECEPTACLE,
  FLOOR_RECEPTACLE,
  is240Receptacle,
} from '../nec-240-410-3/nec';
import {
  isPool,
  newIndoorSpa,
  newSpa,
  spaGfci,
  spaLightHeight,
  spaNearLight,
  spaNearReceptacle,
  spaNearSwitch,
  spaReceptacle,
  spaReceptacleDistance,
  spaReceptacleWhen,
  spaSwitchDistance,
} from './pool-spa';
import { disconnectWorkingSpace, disconnectsServing, inSight, isDisconnect, servedBy } from './disconnect';

export const FBC8 = 'fbc8_nec2020';
export const FBC9 = 'fbc9_nec2023';

// ---------------------------------------------------------------------------------------------------------------
// The catalog's numbers (check text and notes of each rule).

export const NEC_422_820_2_NUMBERS = {
  // NE4-099 (680.71): receptacles within 6 ft horizontally of the tub's inside walls; 72 in. is within 6 ft (EZD-630
  // Settled "Distances 'within 6 ft'").
  jettedTubReachIn: 72,
  // NE4-123 (R314.3): at least 36 in. horizontally from a supply register and from the tip of a ceiling fan blade.
  alarmClearanceIn: 36,
  // NE4-135 (210.19(A) Informational Note No. 4): 3 percent on a branch circuit (recommended, not mandatory).
  voltageDropPercent: 3,
  // NE4-087 (625.40, 2023): "EVSE rated over 16 A or over 120 V" (EZD-672 Settled "Ratings the check text names").
  evSharedMaxAmps: 16,
  evSharedMaxVolts: 120,
  // NE4-088 (625.41): "not less than 125 percent of the EVSE maximum load".
  evCircuitFactor: 1.25,
  // NE4-090 (625.43): "EVSE rated over 60 A".
  evDisconnectOverAmps: 60,
  // NE4-092 (625.50): "at least 18 in. above the floor indoors and at least 24 in. above grade outdoors".
  holsterIndoorIn: 18,
  holsterOutdoorIn: 24,
  // EZD-610 / 09b: a one-pole circuit is 120 V, a two-pole one 240 V.
  volts1: 120,
  volts2: 240,
} as const;
const N = NEC_422_820_2_NUMBERS;

// The names a cannot-check result gives: the inspector's own field labels (en.ts office.code_object.field.*,
// office.device.blade_span) and the texts of the Settled rows ("Electric point").
export const NEC_422_820_2_NEED = {
  electric_point: 'Electric point',
  circuit: 'Circuit',
  blade_span: 'Blade span',
  // EZD-669 (NE4-067): the room's ceiling height over the disconnect's working space (NE2-022's name).
  ceiling_height: 'Ceiling height',
  // EZD-672: the EV charger's inspector labels (en.ts office.inspector.ev_charger.*, office.inspector.disconnect.lockable)
  // and, for NE4-091, the 625.44 list the catalog does not transcribe (Settled "NE4-091 and NE4-089").
  output_amps: 'Output amps',
  volts: 'Volts',
  connection: 'Connection',
  in_use_cover: 'In-use cover',
  holster_height: 'Holster height',
  lockable: 'Lockable',
  receptacle_list: '625.44 receptacle list',
} as const;
type NeedKey = keyof typeof NEC_422_820_2_NEED;
export const missing2 = (key: NeedKey): RuleOutcome => ({
  status: 'missing',
  need: NEC_422_820_2_NEED[key],
});
const pass: RuleOutcome = { status: 'pass' };
const fail = (values: Record<string, string | number | boolean>): RuleOutcome => ({
  status: 'fail',
  values,
});

// ---------------------------------------------------------------------------------------------------------------
// The catalog's columns for the range.

type Meta = {
  code: string;
  type: RuleType;
  trigger: RuleTrigger;
  now: string;
  next: string;
  url: string | null;
};
const A: RuleType = 'automatic';
const D: RuleType = 'needs_data';
const R: RuleType = 'reminder';
const m = (type: RuleType, now: string, url: string | null = null, next = now): Meta => ({
  code: 'NEC',
  type,
  trigger: 'new_work',
  now,
  next,
  url,
});
const fbcR = (meta: Meta, trigger: RuleTrigger = 'new_work'): Meta => ({
  ...meta,
  code: 'FBC-R',
  trigger,
});
const newDwellingsOnly = (meta: Meta): Meta => ({ ...meta, trigger: 'new_dwellings_only' });

export const NEC_422_820_2_META: Readonly<Record<string, Meta>> = {
  'NE4-063': m(
    R,
    '440.9',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21139531/a-c-and-refrigeration-equipment',
  ),
  'NE4-064': m(R, '440.11', 'https://captaincode2023.leviton.com/node/347'),
  'NE4-065': m(R, '440.12', null),
  'NE4-066': m(
    R,
    '440.13',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20897833/air-conditioning-and-refrigeration-equipment',
  ),
  'NE4-067': m(
    A,
    '440.14',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/55252750/nec-requirements-for-ac-and-refrigeration-equipment',
  ),
  'NE4-068': m(
    R,
    '440.22(A)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21139531/a-c-and-refrigeration-equipment',
  ),
  'NE4-069': m(
    R,
    '440.32, 440.33, 440.35',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21139531/a-c-and-refrigeration-equipment',
  ),
  'NE4-070': m(
    D,
    '440.62',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20897833/air-conditioning-and-refrigeration-equipment',
  ),
  'NE4-071': m(
    R,
    '440.63',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20897833/air-conditioning-and-refrigeration-equipment',
  ),
  'NE4-072': m(
    A,
    '440.64',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20897833/air-conditioning-and-refrigeration-equipment',
  ),
  'NE4-073': m(
    R,
    '440.65',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20897833/air-conditioning-and-refrigeration-equipment',
  ),
  'NE4-074': m(R, '445.18(D)', 'https://captaincode2023.leviton.com/node/349', '445.19(C)'),
  'NE4-075': m(R, '445.18', null),
  'NE4-076': m(
    D,
    '702.4(B)',
    'https://ncosfm.gov/electrical/articles-702-705-706-710-optional-standby-systems-stand-alone-systems-energy-storage-systems/open',
    '702.4(A)',
  ),
  'NE4-077': m(
    R,
    '702.5',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903929/a-trio-of-standby-power-system-options',
  ),
  'NE4-078': m(R, '702.7(A)', 'https://captaincode2020.leviton.com/node/282'),
  'NE4-079': m(R, '702.7(B), 702.7(C)', null),
  'NE4-080': m(
    R,
    '702.11',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20892968/installation-and-operation-of-optional-standby-systems',
  ),
  'NE4-081': m(
    R,
    '702.12',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903929/a-trio-of-standby-power-system-options',
  ),
  'NE4-082': m(R, '705.11, 705.12', null),
  'NE4-083': m(R, '690.12', null),
  'NE4-084': m(R, '706.15', 'https://captaincode2020.leviton.com/node/264'),
  'NE4-085': fbcR(
    m(D, 'R328', 'https://floridasolardesigngroup.com/residential-battery-ess-size-limits'),
  ),
  'NE4-086': m(R, '480.7', 'https://captaincode2020.leviton.com/node/264'),
  'NE4-087': m(A, '625.40', 'https://captaincode2023.leviton.com/node/357'),
  'NE4-088': m(
    D,
    '625.41',
    'https://www.ecmweb.com/national-electrical-code/article/21277122/the-apprentices-guide-to-article-625',
  ),
  'NE4-089': m(D, '625.42', 'https://captaincode2023.leviton.com/node/357'),
  'NE4-090': m(A, '625.43', 'https://captaincode2023.leviton.com/node/357'),
  'NE4-091': m(
    D,
    '625.44',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21276414/nec-requirements-for-ev-equipment',
  ),
  'NE4-092': m(
    A,
    '625.50',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21276414/nec-requirements-for-ev-equipment',
  ),
  'NE4-093': m(
    R,
    '625.52',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21276414/nec-requirements-for-ev-equipment',
  ),
  'NE4-094': m(A, '625.54', 'https://captaincode2020.leviton.com/node/276'),
  'NE4-095': m(
    A,
    '625.56',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21276414/nec-requirements-for-ev-equipment',
  ),
  'NE4-096': m(
    R,
    '625.48, 625.60',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21276414/nec-requirements-for-ev-equipment',
  ),
  'NE4-097': m(
    R,
    '680.70',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21239561/keeping-pools-and-spas-safe-part-2-of-2',
  ),
  'NE4-098': m(
    A,
    '680.71',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21239561/keeping-pools-and-spas-safe-part-2-of-2',
  ),
  'NE4-099': m(
    A,
    '680.71',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21239561/keeping-pools-and-spas-safe-part-2-of-2',
  ),
  'NE4-100': m(
    R,
    '680.72',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903256/spas-hot-tubs-and-hydromassage-tubs',
  ),
  'NE4-101': m(
    A,
    '680.73',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903256/spas-hot-tubs-and-hydromassage-tubs',
  ),
  'NE4-102': m(
    R,
    '680.74(A)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903256/spas-hot-tubs-and-hydromassage-tubs',
  ),
  'NE4-103': m(
    R,
    '680.74(B)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903256/spas-hot-tubs-and-hydromassage-tubs',
  ),
  'NE4-104': m(
    R,
    '680.43',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21239561/keeping-pools-and-spas-safe-part-2-of-2',
  ),
  'NE4-105': m(
    A,
    '680.43(A)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21239561/keeping-pools-and-spas-safe-part-2-of-2',
  ),
  'NE4-106': m(
    A,
    '680.43(A)(1)-(3)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21239561/keeping-pools-and-spas-safe-part-2-of-2',
  ),
  'NE4-107': m(
    A,
    '680.43(B)',
    'https://open-exam-prep.com/study-guides/mn-electrician/ch19-specific-equipment/spas-hot-tubs-fountains',
  ),
  'NE4-108': m(
    A,
    '680.43(C)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/21239561/keeping-pools-and-spas-safe-part-2-of-2',
  ),
  'NE4-109': m(
    R,
    '680.43(D), 680.43(E)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903256/spas-hot-tubs-and-hydromassage-tubs',
  ),
  'NE4-110': m(
    D,
    '680.44',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903256/spas-hot-tubs-and-hydromassage-tubs',
  ),
  'NE4-111': m(
    R,
    '680.22(A)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903154/swimming-pool-safety',
  ),
  'NE4-112': m(
    R,
    '680.22(B)',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903154/swimming-pool-safety',
  ),
  'NE4-113': m(R, '680.22(C), 680.22(D)', null),
  'NE4-114': m(
    R,
    '680.26',
    'https://www.ecmweb.com/national-electrical-code/code-basics/article/20903154/swimming-pool-safety',
  ),
  'NE4-115': m(R, '725.3, 300.21', null),
  'NE4-116': m(R, '725.121', null),
  'NE4-117': m(
    R,
    '725.136(A),(B)',
    'https://industrialmonitordirect.com/blogs/knowledgebase/nec-725136-class-2-cable-tray-separation-requirements',
  ),
  'NE4-118': m(R, '725.136(D),(I)', null),
  'NE4-119': m(R, '725.24', null, '725.24, 300.11'),
  'NE4-120': m(R, '725.154', null, '725.135, 300.22(C)'),
  'NE4-121': fbcR(
    m(D, 'R314.6', 'https://fhba.com/wp-content/uploads/2025/04/Smoke-Carbon-Monoxide-Alarms.pdf'),
    'whole_dwelling',
  ),
  'NE4-122': fbcR(
    m(R, 'R314.4', 'https://fhba.com/wp-content/uploads/2025/04/Smoke-Carbon-Monoxide-Alarms.pdf'),
    'whole_dwelling',
  ),
  'NE4-123': fbcR(
    m(A, 'R314.3', 'https://fhba.com/wp-content/uploads/2025/04/Smoke-Carbon-Monoxide-Alarms.pdf'),
    'whole_dwelling',
  ),
  'NE4-125': m(R, '760.41(B), 760.121(B)', 'https://www.ecmweb.com/qampa/code-qa-46'),
  'NE4-126': newDwellingsOnly(
    m(
      R,
      '805.156',
      'https://www.ecmweb.com/national-electrical-code/article/55276934/practically-speaking-breaking-down-communications-outlet-requirements',
    ),
  ),
  'NE4-127': m(
    R,
    '800.24',
    'https://open-exam-prep.com/study-guides/va-electrician/utilization-lighting-low-voltage/communication-systems',
  ),
  'NE4-128': m(
    R,
    '800.133(A)',
    'https://open-exam-prep.com/study-guides/va-electrician/utilization-lighting-low-voltage/communication-systems',
  ),
  'NE4-129': m(
    R,
    '800.100, 250.94',
    'https://open-exam-prep.com/study-guides/va-electrician/utilization-lighting-low-voltage/communication-systems',
  ),
  'NE4-130': m(
    R,
    '820.100',
    'https://open-exam-prep.com/study-guides/va-electrician/utilization-lighting-low-voltage/communication-systems',
  ),
  'NE4-131': m(R, '770.24, 770.113', null),
  'NE4-132': m(R, 'Chapter 9 Table 1', null),
  'NE4-133': m(
    R,
    'Chapter 9 Table 8',
    'https://open-exam-prep.com/study-guides/mn-electrician/ch02-theory-calculations/voltage-drop-calculations',
  ),
  'NE4-134': m(
    R,
    'Chapter 9 Table 8',
    'https://open-exam-prep.com/study-guides/mn-electrician/ch02-theory-calculations/voltage-drop-calculations',
  ),
  'NE4-135': m(
    A,
    '210.19(A) Informational Note No. 4, 215.2(A)(1) Informational Note No. 2',
    null,
    '210.19 Informational Note, 215.2 Informational Note',
  ),
  'NE4-136': m(R, 'Annex D', null),
  'NE4-137': m(R, '220.82, 220.83, 220.87', null),
};

/** New in the 2023 NEC / 9th Edition: registered for the 9th Edition only. */
export const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['NE4-064']);

/**
 * Registered as a Reminder: its Checklist item. NE4-101 is typed Automatic in the catalog (Settled "NE4-098, 099, 101");
 * NE4-089 Needs data (EZD-672 Settled "NE4-091 and NE4-089": None sizes from Output amps in NE4-088, an Energy
 * management system or Adjustable setting gives "Label the adjusted rating durably").
 */
export const AS_REMINDER: ReadonlySet<string> = new Set(['NE4-101', 'NE4-089']);

/** The smoke alarm rules the app builds, since they read EZD-617's R3-117 upgrade trigger. */
export const APP_RULE_IDS: readonly string[] = ['NE4-121', 'NE4-122', 'NE4-123'];

/** Registered, never run: the model cannot draw their object, or phase 57 writes their check (closing line). */
export const NOT_CHECKED_IDS: readonly string[] = [
  'NE4-066',
  'NE4-070',
  'NE4-071',
  'NE4-072',
  'NE4-073',
  'NE4-074',
  'NE4-075',
  'NE4-076',
  'NE4-077',
  'NE4-078',
  'NE4-079',
  'NE4-080',
  'NE4-081',
  'NE4-082',
  'NE4-083',
  'NE4-084',
  'NE4-085',
  'NE4-086',
  'NE4-125',
  'NE4-126',
  'NE4-131',
];

// ---------------------------------------------------------------------------------------------------------------
// Rule building.

export type Nec422820Part2Spec = {
  id: string;
  appliesTo: readonly ObjectType[];
  when?: CodeRule['when'];
  test?: CodeRule['test'];
  replaces?: CodeRule['replaces'];
  severity?: CodeRule['severity'];
};

/** One rule of the range with its catalog columns (also used by the app for NE4-121 to 123). */
export function nec422820Part2Rule(s: Nec422820Part2Spec): CodeRule {
  const meta = NEC_422_820_2_META[s.id];
  if (meta === undefined) throw new Error(`EZD-639: ${s.id} is not in the range`);
  const r: CodeRule = {
    id: s.id,
    code: meta.code,
    type: AS_REMINDER.has(s.id) ? R : meta.type,
    trigger: meta.trigger,
    sections: { [FBC8]: meta.now, [FBC9]: meta.next },
    url: meta.url,
    appliesTo: s.appliesTo,
  };
  if (s.when) r.when = s.when;
  if (s.test) r.test = s.test;
  if (s.replaces) r.replaces = s.replaces;
  if (s.severity) r.severity = s.severity;
  return r;
}
const rule = nec422820Part2Rule;

// Per-model memo of the first object that meets each once-only Reminder's trigger.
const firsts = new WeakMap<ModelDocument, Map<string, string | null>>();
function firstOf(key: string, pred: (o: ModelObject, model: ModelDocument) => boolean) {
  return (o: ModelObject, ctx: RuleContext): boolean => {
    let byKey = firsts.get(ctx.model);
    if (byKey === undefined) {
      byKey = new Map();
      firsts.set(ctx.model, byKey);
    }
    if (!byKey.has(key))
      byKey.set(key, ctx.model.objects.find((x) => live(x) && pred(x, ctx.model))?.id ?? null);
    const id = byKey.get(key);
    return id !== null && id !== undefined && sameId(id, o.id);
  };
}

/** A Reminder shown once, on the first object `pred` picks. */
const once = (
  id: string,
  appliesTo: readonly ObjectType[],
  pred: (o: ModelObject, model: ModelDocument) => boolean,
) => rule({ id, appliesTo, when: firstOf(id, pred) });

/** A Reminder on each object `pred` picks. */
const each = (
  id: string,
  appliesTo: readonly ObjectType[],
  pred: (o: ModelObject, ctx: RuleContext) => boolean,
) => rule({ id, appliesTo, when: (o, ctx) => live(o) && pred(o, ctx) });

/** A rule whose object the model cannot draw: registered, never run, listed as not checked. */
const notChecked = (id: string) => {
  const meta = NEC_422_820_2_META[id];
  // An Automatic or Needs data rule must carry a test to be registered; it never runs (it applies to nothing).
  return meta?.type === 'reminder'
    ? rule({ id, appliesTo: [] })
    : rule({ id, appliesTo: [], test: () => pass });
};

// ---------------------------------------------------------------------------------------------------------------
// Model readings.

type Fixture = Extract<ModelObject, { type: 'fixture' }>;
type Hvac = Extract<ModelObject, { type: 'hvac' }>;
type Panel = Extract<ModelObject, { type: 'panel' }>;
type UtilityPoint = Extract<ModelObject, { type: 'utility_point' }>;

const isCircuit = (o: ModelObject): o is Circuit => o.type === 'circuit';
const isPanel = (o: ModelObject): o is Panel => o.type === 'panel';
const isHvacOf =
  (...k: string[]) =>
  (o: ModelObject): o is Hvac =>
    o.type === 'hvac' && k.includes(o.data.attributes.kind);
const isCondenser = isHvacOf('condenser');
const isAcUnit = isHvacOf('air_handler', 'condenser');
const newOf = (pred: (o: ModelObject) => boolean) => (o: ModelObject) => isNew(o) && pred(o);
// EZD-669: a New disconnect serving an air handler or condenser.
const newAcDisconnect = (o: ModelObject, model: ModelDocument) => {
  if (!isDisconnect(o) || !isNew(o)) return false;
  const unit = servedBy(model, o);
  return unit !== null && isAcUnit(unit);
};
const newAcOrItsDisconnect = (o: ModelObject, model: ModelDocument) => newOf(isAcUnit)(o) || newAcDisconnect(o, model);

// The tub fixture's Hydromassage (jetted) field (EZD-630 Settled "Values the Automatic rules read": "Tub fixture:
// Hydromassage (NE4-098, 099, 101)"). Not ticked, or not set, is an ordinary tub, as Replacement on a receptacle is
// (assumptions/EZD-639.md Open row).
const isTub = isFixtureOf(new Set(['tub']));
export const isHydromassageTub = (o: ModelObject): o is Fixture =>
  isTub(o) && yesNo(o, 'hydromassage') === true;
const newHydromassageTub = (o: ModelObject) => isHydromassageTub(o) && isNew(o);

// EZD-602's low-voltage device kinds (Settled "Reminder triggers for NEC": "Low voltage ... a New low-voltage device
// (EZD-602 kinds; coax means TV)").
const isLowVoltage = isDeviceOf(new Set(['data', 'tv', 'doorbell', 'speaker']));
const isCommunications = isDeviceOf(new Set(['data', 'tv']));
const isCoax = isDeviceOf(new Set(['tv']));
// NE4-099: 125 V receptacles of 30 A or less (the duplex receptacle; a 240 V receptacle is not one).
const isDuplex = isDeviceOf(new Set(['receptacle_duplex']));
// EZD-2243 (vault/build/assumptions/EZD-2243.md): NE4-099 reads "all 125 V single-phase receptacles", so also the floor
// receptacle and a dedicated one not on a 2-pole circuit (the tub's own receptacle among them).
const isFloorReceptacle = isDeviceOf(new Set([FLOOR_RECEPTACLE]));
const is125Receptacle = (model: ModelDocument, o: ModelObject): o is Device => {
  if (o.type !== 'device') return false;
  if (o.data.attributes.kind === DEDICATED_RECEPTACLE) return !is240Receptacle(model, o);
  return isDuplex(o) || isFloorReceptacle(o);
};

/** The live electric utility point that serves the object. */
function pointServing(model: ModelDocument, o: ModelObject): UtilityPoint | null {
  return (
    model.objects.find(
      (u): u is UtilityPoint =>
        u.type === 'utility_point' &&
        live(u) &&
        u.data.attributes.kind === 'electric' &&
        u.data.attributes.servesObjectId !== null &&
        sameId(u.data.attributes.servesObjectId, o.id),
    ) ?? null
  );
}

const circuitById = (model: ModelDocument, id: string | null | undefined): Circuit | null =>
  id == null
    ? null
    : (model.objects.find((x): x is Circuit => isCircuit(x) && sameId(x.id, id)) ?? null);

/** What else a circuit feeds besides one object: live devices and other live electric points on it. */
function othersOn(model: ModelDocument, c: Circuit, self: ModelObject): ModelObject[] {
  return model.objects.filter((x) => {
    if (!live(x) || sameId(x.id, self.id)) return false;
    if (x.type === 'device')
      return x.data.attributes.circuit != null && sameId(x.data.attributes.circuit, c.id);
    if (x.type === 'utility_point')
      return (
        x.data.attributes.kind === 'electric' &&
        x.data.attributes.circuit != null &&
        sameId(x.data.attributes.circuit, c.id)
      );
    return false;
  });
}

const hasGfci = (p: unknown) => p === 'gfci' || p === 'dual';

// ---------------------------------------------------------------------------------------------------------------
// Hydromassage tub (NE4-098, 099).

// NE4-098 (Settled "NE4-098, 099, 101"): a tub with Hydromassage ticked is alone on its circuit (its electric point)
// and GFCI protected (at its electric point or by its circuit's breaker). The circuit is tested first.
function jettedTubCircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const point = pointServing(ctx.model, o);
  if (point === null) return missing2('electric_point');
  const c = circuitById(ctx.model, point.data.attributes.circuit);
  if (c === null) return missing2('circuit');
  const others = othersOn(ctx.model, c, point);
  if (others.length > 0) return fail({ measure: 'individual_circuit', others: others.length });
  return hasGfci(point.data.attributes.protection) || hasGfci(c.data.attributes.protection)
    ? pass
    : fail({ measure: 'gfci' });
}

// NE4-099 (Settled "NE4-098, 099, 101"; EZD-630 Settled "Distances 'within 6 ft'"): a receptacle whose shortest path
// to a hydromassage tub's outline is 72 in. or less (through a door, or at the 9th Edition a window, when a wall is
// between: nec-100-230-2 `reach`) needs GFCI. Checked on a New receptacle, or any receptacle near a New tub. Its
// failure carries measure gfci, so NE2-043 to 047 (GFCI group, EZD-630) stand in for it where they also fail.
function jettedTubsNear(model: ModelDocument, d: Device, edition: string): Fixture[] {
  return model.objects.filter(
    (t): t is Fixture =>
      isHydromassageTub(t) &&
      live(t) &&
      sameLevel(t, d) &&
      reach(model, d, edition, [fixtureOutline(t.data)]) <= N.jettedTubReachIn + tol,
  );
}
const jettedTubReceptacle = (o: ModelObject, ctx: RuleContext): boolean => {
  if (!is125Receptacle(ctx.model, o) || !live(o)) return false;
  const tubs = jettedTubsNear(ctx.model, o as Device, ctx.edition);
  return tubs.length > 0 && (isNew(o) || tubs.some(isNew));
};
const jettedTubGfci = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  gfciProtected(ctx.model, o as Device) ? pass : fail({ measure: 'gfci' });

// ---------------------------------------------------------------------------------------------------------------
// Smoke alarm clearances (NE4-123; Settled "Smoke alarms beside EZD-617"). The bath-door part is R3-121's one result
// (EZD-617), so NE4-123 tests the other two: 36 in. horizontally from a forced-air supply register (an HVAC supply
// placed on the plan or ceiling, measured to its outline; registers count only where placed, Q-0780) and from the tip
// of a ceiling fan's blade (its center plus half its Blade span, EZD-630 Settled "Tub and shower zone"). Fans are
// looked for in the alarm's own room (as NE4-030 does); a fan there with no Blade span gives cannot-check.

const isSupplyRegister = isHvacOf('supply');
const isCeilingFan = isDeviceOf(new Set(['ceiling_fan']));
const r2 = (n: number) => Math.round(n * 100) / 100;

export function alarmClearance(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const d = o as Device;
  const p = devicePoint(ctx.model, d);
  if (p === null) return pass;
  const required = N.alarmClearanceIn;
  let register = Infinity;
  for (const h of ctx.model.objects)
    if (isSupplyRegister(h) && live(h) && sameLevel(h, d))
      register = Math.min(register, distanceToOutline(p, fixtureOutline(h.data)));
  if (register < required - tol)
    return fail({ measure: 'supply_register', measured: r2(register), required });
  const rooms = roomsAt(ctx.model, p, d);
  if (rooms.length === 0) return pass;
  let blade = Infinity;
  let unset = false;
  for (const f of ctx.model.objects) {
    if (!isCeilingFan(f) || !live(f) || !sameLevel(f, d)) continue;
    const fan = f as Device;
    const q = devicePoint(ctx.model, fan);
    if (q === null) continue;
    if (
      !roomsAt(ctx.model, q, fan).some((r) =>
        rooms.some((x) => sameId(x.id, r.id)),
      )
    )
      continue;
    const span = fan.data.attributes.bladeSpan;
    if (typeof span !== 'number') {
      unset = true;
      continue;
    }
    blade = Math.min(blade, Math.hypot(q.x - p.x, q.y - p.y) - span / 2);
  }
  if (blade < required - tol)
    return fail({ measure: 'fan_blade', measured: r2(Math.max(blade, 0)), required });
  return unset ? missing2('blade_span') : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// Voltage drop (NE4-135; Settled "NE4-135 voltage drop": EZD-610's formula with the 3 percent of the check text, an
// information note; one result with NE2-072, which runs the same test and replaces it by measure voltage_drop).

// A circuit named as a subpanel's Fed from circuit is a feeder: NE2-128 tests it (as nec-100-230-2 NE2-072 does).
function feedsPanel(model: ModelDocument, c: Circuit): boolean {
  const name = c.data.attributes.name.trim().toLowerCase();
  return model.objects.some((p) => {
    if (p.type !== 'panel' || !live(p)) return false;
    const typed = textOf(codeValue(p, 'fed_from_circuit'))?.trim().toLowerCase();
    if (typed === undefined) return false;
    if (name !== '' && typed === name) return true;
    const parent = p.data.attributes.parentPanel;
    return (
      /^\d+$/.test(typed) &&
      Number(typed) === c.data.attributes.space &&
      parent !== null &&
      sameId(parent, c.data.attributes.panel)
    );
  });
}
const branchWithRun = (o: ModelObject, ctx: RuleContext): boolean =>
  isCircuit(o) &&
  live(o) &&
  numberOf(o.data.attributes.runLength) !== null &&
  !feedsPanel(ctx.model, o);

// The 09b drop: a dedicated circuit at its appliance's electric point amps and volts, else 80 percent of the breaker
// at 120 V (one pole) or 240 V (two poles). A circuit with no wire set has no drop to give: NE2-072 names the wire,
// so the one result stays NE2-072's.
export function branchDropPercent(model: ModelDocument, c: Circuit): number | null {
  const wire = c.data.attributes.wire;
  if (wire === undefined) return null;
  const served = c.data.attributes.dedicated
    ? model.objects.find(
        (p): p is UtilityPoint =>
          p.type === 'utility_point' &&
          live(p) &&
          p.data.attributes.kind === 'electric' &&
          p.data.attributes.circuit != null &&
          sameId(p.data.attributes.circuit, c.id) &&
          p.data.attributes.amps !== null,
      )
    : undefined;
  const amps = served?.data.attributes.amps ?? generalCircuitAmps(c.data.attributes.breaker);
  const volts =
    served?.data.attributes.volts ?? (c.data.attributes.poles === 2 ? N.volts2 : N.volts1);
  return voltageDrop({
    wire,
    material: c.data.attributes.material ?? 'copper',
    amps,
    runFt: c.data.attributes.runLength as number,
    volts,
  }).percent;
}
function voltageDropNote(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const percent = branchDropPercent(ctx.model, o as Circuit);
  if (percent === null) return pass;
  return percent > N.voltageDropPercent
    ? fail({ measure: 'voltage_drop', percent: Math.round(percent * 10) / 10 })
    : pass;
}

// ---------------------------------------------------------------------------------------------------------------
// A/C disconnect (NE4-067; EZD-669, ./disconnect.ts). No disconnect serving the unit, none within sight, or the
// working space in front of the one within sight not clear each warn; a room with no ceiling height known names it.
// Any disconnect serving the unit that meets every part passes.
function acDisconnect(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const all = disconnectsServing(ctx.model, o);
  if (all.length === 0) return fail({ measure: 'no_disconnect' });
  const seen = all.filter((d) => inSight(ctx.model, d, o));
  if (seen.length === 0) return fail({ measure: 'in_sight' });
  const spaces = seen.map((d) => disconnectWorkingSpace(ctx.model, d));
  if (spaces.includes('clear')) return pass;
  if (spaces.includes('ceiling_unknown')) return missing2('ceiling_height');
  return fail({ measure: 'working_space', part: spaces.includes('floor') ? 'floor' : 'height' });
}

// ---------------------------------------------------------------------------------------------------------------
// EV charger (NE4-087 to NE4-095; EZD-672, Q-0791; vault/build/assumptions/EZD-672.md Settled and Open rows). Each runs
// on a live New EV charger (device kind ev_charger) and reads its own fields (EZD-665): Connection, Receptacle, In-use
// cover, Volts, Output amps, Load management and Holster height, its circuit and protection (EZD-601), and the
// disconnects whose Serves names it (EZD-669). A value a rule needs that is not set gives cannot-check naming its
// inspector label. Indoors, outdoors and wet follow the EZD-630 to 639 location row and EZD-670's Porch or lanai row
// (nec-240-410-3 deviceRooms, outdoorsIn and deviceLocation), as every other device rule reads them.

export const isEvCharger = isDeviceOf(new Set(['ev_charger']));
export const newEvCharger = (o: ModelObject): o is Device => isEvCharger(o) && live(o) && isNew(o);
const evAttrs = (o: ModelObject) => (o as Device).data.attributes;
const evAmps = (o: ModelObject): number | null => numberOf(evAttrs(o).outputAmps);
const isManaged = (o: ModelObject) => {
  const lm = evAttrs(o).loadManagement;
  return lm === 'ems' || lm === 'adjustable_setting';
};
const isReceptacleCharger = (o: ModelObject) => newEvCharger(o) && evAttrs(o).connection === 'receptacle';
const evCircuit = (model: ModelDocument, o: ModelObject): Circuit | null => circuitById(model, evAttrs(o).circuit);
const evIndoors = (model: ModelDocument, o: ModelObject) => !outdoorsIn(deviceRooms(model, o as Device));

// NE4-087 (625.40; Settled "NE4-087 by edition"): the charger's circuit feeds no other live device or electric point
// (a disconnect aside).
// 8th Edition (2020): every EV outlet, no exception. 9th (2023): only a charger over 16 A or over 120 V, and several
// chargers may share one circuit when every one of them has Load management set to an Energy management system or
// an Adjustable setting.
function evIndividualCircuit(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const c = evCircuit(ctx.model, o);
  if (c === null) return missing2('circuit');
  // A disconnect is not an outlet ("no other outlets"): the lockable one NE4-090 asks for may sit on the same circuit.
  const others = othersOn(ctx.model, c, o).filter((x) => !isDisconnect(x));
  if (others.length === 0) return pass;
  if (ctx.edition === FBC9) {
    const amps = evAmps(o);
    const volts = evAttrs(o).volts;
    const over = (amps !== null && amps > N.evSharedMaxAmps + tol) || (volts != null && volts > N.evSharedMaxVolts);
    if (!over) {
      if (volts == null) return missing2('volts');
      if (amps === null) return missing2('output_amps');
      return pass;
    }
    if (others.every(isEvCharger) && [o, ...others].every(isManaged)) return pass;
  }
  return fail({ measure: 'individual_circuit', others: others.length });
}

// NE4-088 (625.41; Settled "Ratings the check text names"): the circuit's breaker is at least 125 percent of Output
// amps (48 A on 60 A passes, on 50 A warns; 40 A on 50 A passes).
function evCircuitSize(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const amps = evAmps(o);
  if (amps === null) return missing2('output_amps');
  const c = evCircuit(ctx.model, o);
  if (c === null) return missing2('circuit');
  const needed = Math.round(amps * N.evCircuitFactor * 100) / 100;
  const breaker = c.data.attributes.breaker;
  return breaker < needed - tol ? fail({ measure: 'breaker', breaker, needed }) : pass;
}

// NE4-090 (625.43; Settled "Ratings the check text names": by Output amps only): a charger over 60 A needs a lockable
// disconnect serving it. 60 A or less passes; Output amps not set is NE4-088's question too, so it names it here as
// well.
function evDisconnect(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const amps = evAmps(o);
  if (amps === null) return missing2('output_amps');
  if (amps <= N.evDisconnectOverAmps + tol) return pass;
  const all = disconnectsServing(ctx.model, o);
  if (all.length === 0) return fail({ measure: 'no_disconnect' });
  if (all.some((d) => d.data.attributes.lockable === true)) return pass;
  if (all.some((d) => d.data.attributes.lockable == null)) return missing2('lockable');
  return fail({ measure: 'lockable' });
}

// NE4-091 (625.44; Settled "NE4-091 and NE4-089"): Hard-wired passes; a Receptacle connection is checked against the
// 625.44 list, which the catalog does not transcribe, so it is cannot-check naming that list.
function evConnection(o: ModelObject): RuleOutcome {
  const connection = evAttrs(o).connection;
  if (connection == null) return missing2('connection');
  return connection === 'hardwired' ? pass : missing2('receptacle_list');
}

// NE4-092 (625.50): the holster at least 18 in. above the floor indoors, 24 in. above grade outdoors (Holster height,
// inches above the floor).
function evHolster(o: ModelObject, ctx: RuleContext): RuleOutcome {
  const h = numberOf(evAttrs(o).holsterHeight);
  if (h === null) return missing2('holster_height');
  const required = evIndoors(ctx.model, o) ? N.holsterIndoorIn : N.holsterOutdoorIn;
  return h < required - tol ? fail({ measured: h, required }) : pass;
}

// NE4-094 (625.54): a charger with a Receptacle connection needs GFCI (its own protection or its circuit's). Its failure
// carries measure gfci, so the GFCI group stands in for it where it also fails (nec-100-230-2 GFCI_LATER).
const evGfci = (o: ModelObject, ctx: RuleContext): RuleOutcome =>
  gfciProtected(ctx.model, o as Device) ? pass : fail({ measure: 'gfci' });

// NE4-095 (625.56): a charger with a Receptacle connection in a wet location (outside every room, or a room typed wet;
// a Porch or lanai room is damp, EZD-670) needs an In-use cover.
const evWet = (o: ModelObject, ctx: RuleContext) =>
  isReceptacleCharger(o) && deviceLocation(ctx.model, o as Device) === 'wet';
function evInUseCover(o: ModelObject): RuleOutcome {
  const cover = evAttrs(o).inUseCover;
  if (cover == null) return missing2('in_use_cover');
  return cover ? pass : fail({ measure: 'in_use_cover' });
}

/**
 * The rooms a New EV charger is in, read as every device rule reads them (deviceRooms: the rooms holding its point,
 * else the nearest outline within the 3 in. device reach, so a charger on a wall is in that wall's room); [] for
 * anything else. Used by the app's R3-079 (a charger in a Garage).
 */
export const newEvChargerRooms = (model: ModelDocument, o: ModelObject) =>
  newEvCharger(o) ? deviceRooms(model, o) : [];

// NE4-093 (Settled "Parts not modeled and Reminder triggers"): a New charger inside a room outline (indoors).
const newIndoorCharger = (o: ModelObject, model: ModelDocument) => newEvCharger(o) && evIndoors(model, o);

// ---------------------------------------------------------------------------------------------------------------
// Reminder triggers.

const newLoads = (p: Panel) =>
  (p.data.attributes.loadCalc?.loads ?? []).filter((l) => l.existing !== true);
const loadCalcInWork = (o: ModelObject) =>
  isPanel(o) &&
  (isNew(o) || newLoads(o).length > 0 || o.data.attributes.loadCalc?.case === 'service_upgrade');
const evLoad = (o: ModelObject) => isPanel(o) && newLoads(o).some((l) => l.kind === 'ev_charger');
// EZD-672: NE4-096 also appears with a New EV charger drawn.
const evLoadOrCharger = (o: ModelObject) => evLoad(o) || newEvCharger(o);
const condenserWithoutMocp = (o: ModelObject) =>
  isCondenser(o) && isNew(o) && numberOf(codeValue(o, 'mocp')) === null;
const CONDUIT = ['emt', 'pvc_conduit'];
const inConduit = (o: ModelObject) =>
  isCircuit(o) && CONDUIT.includes(textOf(codeValue(o, 'wiring_method')) ?? '');
const withRun = (o: ModelObject) => isCircuit(o) && numberOf(o.data.attributes.runLength) !== null;

// ---------------------------------------------------------------------------------------------------------------
// The rules, in catalog order (NE4-121 to 123 are the app's).

const FIXTURE: readonly ObjectType[] = ['fixture'];
const HVAC: readonly ObjectType[] = ['hvac'];
const DEVICE: readonly ObjectType[] = ['device'];
const PANEL: readonly ObjectType[] = ['panel'];
const CIRCUIT: readonly ObjectType[] = ['circuit'];
const POOL: readonly ObjectType[] = ['pool'];
const HVAC_OR_DEVICE: readonly ObjectType[] = ['hvac', 'device'];
const PANEL_OR_DEVICE: readonly ObjectType[] = ['panel', 'device'];

const RULES_ALL: readonly CodeRule[] = [
  once('NE4-063', HVAC, newOf(isCondenser)),
  once('NE4-064', HVAC_OR_DEVICE, newAcOrItsDisconnect),
  once('NE4-065', HVAC_OR_DEVICE, newAcOrItsDisconnect),
  notChecked('NE4-066'),
  rule({ id: 'NE4-067', appliesTo: HVAC, when: newOf(isAcUnit), test: acDisconnect }),
  once('NE4-068', HVAC, condenserWithoutMocp),
  once('NE4-069', HVAC, newOf(isCondenser)),
  notChecked('NE4-070'),
  notChecked('NE4-071'),
  notChecked('NE4-072'),
  notChecked('NE4-073'),
  notChecked('NE4-074'),
  notChecked('NE4-075'),
  notChecked('NE4-076'),
  notChecked('NE4-077'),
  notChecked('NE4-078'),
  notChecked('NE4-079'),
  notChecked('NE4-080'),
  notChecked('NE4-081'),
  notChecked('NE4-082'),
  notChecked('NE4-083'),
  notChecked('NE4-084'),
  notChecked('NE4-085'),
  notChecked('NE4-086'),
  // EZD-672: the EV charger.
  rule({ id: 'NE4-087', appliesTo: DEVICE, when: newEvCharger, test: evIndividualCircuit }),
  rule({ id: 'NE4-088', appliesTo: DEVICE, when: newEvCharger, test: evCircuitSize }),
  rule({ id: 'NE4-089', appliesTo: DEVICE, when: (o) => newEvCharger(o) && isManaged(o) }),
  rule({ id: 'NE4-090', appliesTo: DEVICE, when: newEvCharger, test: evDisconnect }),
  rule({ id: 'NE4-091', appliesTo: DEVICE, when: newEvCharger, test: evConnection }),
  rule({ id: 'NE4-092', appliesTo: DEVICE, when: newEvCharger, test: evHolster }),
  once('NE4-093', DEVICE, newIndoorCharger),
  rule({ id: 'NE4-094', appliesTo: DEVICE, when: isReceptacleCharger, test: evGfci }),
  rule({ id: 'NE4-095', appliesTo: DEVICE, when: evWet, test: evInUseCover }),
  once('NE4-096', PANEL_OR_DEVICE, evLoadOrCharger),
  once('NE4-097', FIXTURE, newHydromassageTub),
  rule({ id: 'NE4-098', appliesTo: FIXTURE, when: newHydromassageTub, test: jettedTubCircuit }),
  rule({ id: 'NE4-099', appliesTo: DEVICE, when: jettedTubReceptacle, test: jettedTubGfci }),
  once('NE4-100', FIXTURE, newHydromassageTub),
  rule({ id: 'NE4-101', appliesTo: FIXTURE, when: newHydromassageTub }),
  once('NE4-102', FIXTURE, newHydromassageTub),
  once('NE4-103', FIXTURE, newHydromassageTub),
  // EZD-660: the pool and spa (./pool-spa.ts).
  once('NE4-104', POOL, newIndoorSpa),
  rule({ id: 'NE4-105', appliesTo: POOL, when: spaReceptacleWhen, test: spaReceptacle }),
  rule({ id: 'NE4-106', appliesTo: DEVICE, when: spaNearReceptacle, test: spaReceptacleDistance }),
  rule({ id: 'NE4-107', appliesTo: DEVICE, when: spaNearLight, test: spaLightHeight }),
  rule({ id: 'NE4-108', appliesTo: DEVICE, when: spaNearSwitch, test: spaSwitchDistance }),
  once('NE4-109', POOL, newIndoorSpa),
  rule({ id: 'NE4-110', appliesTo: POOL, when: newSpa, test: spaGfci }),
  once('NE4-111', POOL, isPool),
  once('NE4-112', POOL, isPool),
  once('NE4-113', POOL, isPool),
  once('NE4-114', POOL, isPool),
  once('NE4-115', DEVICE, newOf(isLowVoltage)),
  once('NE4-116', DEVICE, newOf(isLowVoltage)),
  once('NE4-117', DEVICE, newOf(isLowVoltage)),
  once('NE4-118', DEVICE, newOf(isLowVoltage)),
  once('NE4-119', DEVICE, newOf(isLowVoltage)),
  once('NE4-120', DEVICE, newOf(isLowVoltage)),
  notChecked('NE4-125'),
  notChecked('NE4-126'),
  once('NE4-127', DEVICE, newOf(isCommunications)),
  once('NE4-128', DEVICE, newOf(isCommunications)),
  once('NE4-129', PANEL, serviceWork),
  once('NE4-130', DEVICE, newOf(isCoax)),
  notChecked('NE4-131'),
  each('NE4-132', CIRCUIT, inConduit),
  once('NE4-133', CIRCUIT, withRun),
  once('NE4-134', CIRCUIT, withRun),
  rule({
    id: 'NE4-135',
    appliesTo: CIRCUIT,
    when: branchWithRun,
    test: voltageDropNote,
    severity: 'note',
  }),
  once('NE4-136', PANEL, loadCalcInWork),
  once('NE4-137', PANEL, loadCalcInWork),
];

/** Every geometry rule NE4-063 to NE4-137 (all but APP_RULE_IDS), as registered for the 9th Edition. */
export const NEC_422_820_2_RULES: readonly CodeRule[] = RULES_ALL;

/** The geometry rules of one edition: the 8th leaves out the 9th-Edition-only ids. */
export const necRules422820Part2 = (edition: string): readonly CodeRule[] =>
  edition === FBC9 ? RULES_ALL : RULES_ALL.filter((r) => !NINTH_EDITION_ONLY.has(r.id));

/**
 * The rule sets NE4-063 to NE4-137 for each edition given, with the app's rules (NE4-121 to 123) added: one set per
 * code volume (NEC, and FBC-R for NE4-085 and NE4-121 to 123), since the engine takes a set's rules only under its code.
 */
export function necRuleSets422820Part2(
  editions: readonly string[],
  appRules: readonly CodeRule[] = [],
): RuleSet[] {
  return editions.flatMap((edition) => {
    const rules = [
      ...necRules422820Part2(edition),
      ...appRules.filter((r) => edition === FBC9 || !NINTH_EDITION_ONLY.has(r.id)),
    ];
    const codes = [...new Set(rules.map((r) => r.code))];
    return codes.map((code) => ({ code, edition, rules: rules.filter((r) => r.code === code) }));
  });
}
