// EZD-2061 (moved from ./needs-fields.ts unchanged): the input kinds and object targets a code field is declared with.
// Shared by ./needs-fields.ts and the per-slot field files in this folder, so a slot file never imports
// ./needs-fields.ts (which collects the slots) and no import cycle forms.
import type { ObjectType } from '../../schema';
import type { CodeFieldInput, CodeFieldTarget, CodeFieldUnit } from '../project-fields';

// Inputs.
export const YES_NO: CodeFieldInput = { kind: 'yes_no' };
export const TEXT: CodeFieldInput = { kind: 'text' };
export const num = (unit: CodeFieldUnit, integer = false): CodeFieldInput =>
  integer ? { kind: 'number', unit, integer } : { kind: 'number', unit };
export const pick = (...options: string[]): CodeFieldInput => ({ kind: 'select', options });

// Targets.
export const t = (type: ObjectType, ...kinds: string[]): CodeFieldTarget =>
  kinds.length === 0 ? { type } : { type, kinds };
export const OPENING = t('opening');
export const DOOR = t('opening', 'door');
export const WINDOW = t('opening', 'window');
export const WALL = t('wall');
export const ROOM = t('room');
export const CIRCUIT = t('circuit');
export const PANEL = t('panel');
export const TILE_SHOWER = t('tile_shower');
export const DUCT = t('duct_run');
export const ATTIC_HATCH = t('access', 'attic_hatch');
export const TOILET = t('fixture', 'toilet');
export const LAV = t('fixture', 'lavatory');
export const TUB = t('fixture', 'tub');
export const SHOWER = t('fixture', 'shower_prefab');
export const SINK = t('fixture', 'sink');
export const HOOD = t('fixture', 'hood');
export const DISHWASHER = t('fixture', 'dishwasher');
export const DISPOSAL = t('fixture', 'disposal');
export const WASHER = t('fixture', 'washer');
export const DRYER = t('fixture', 'dryer');
export const WATER_HEATER = t('fixture', 'water_heater');
export const SHOWER_HEAD = t('fixture', 'shower_head');
export const SHOWER_HANDLE = t('fixture', 'shower_handle');
// EZD-611c (assumptions EZD-611b Settled row 2): the hot or cold supply on a water utility point (R3-060).
export const WATER_POINT = t('utility_point', 'water');
export const AIR_HANDLER = t('hvac', 'air_handler');
export const CONDENSER = t('hvac', 'condenser');
export const EXHAUST_FAN = t('hvac', 'exhaust_fan');
export const LIGHT = t('device', 'recessed_light');
export const FAN = t('device', 'ceiling_fan');
export const SMOKE = t('device', 'smoke_detector', 'smoke_co_detector');
// EZD-3120: and the GFCI receptacle type (EZD-3009), a receptacle to every rule (nec-240-410-3/nec.ts RECEPTACLE_KINDS).
// EZD-2243: and the dedicated and floor receptacles, so the values their rules ask for have a field.
export const RECEPTACLE = t(
  'device',
  'receptacle_duplex',
  'receptacle_240v',
  'receptacle_gfci',
  'receptacle_dedicated',
  'receptacle_floor',
);
export const SWITCH = t('device', 'switch_single', 'switch_3way', 'switch_dimmer');
export const DIMMER = t('device', 'switch_dimmer');
export const BOX = t(
  'device',
  'recessed_light',
  'ceiling_fan',
  'smoke_detector',
  'co_detector',
  'smoke_co_detector',
  'receptacle_duplex',
  'receptacle_240v',
  'receptacle_gfci',
  'receptacle_dedicated',
  'receptacle_floor',
  'switch_single',
  'switch_3way',
  'switch_dimmer',
);
export const PLUMBING_FIXTURES = t(
  'fixture',
  'toilet',
  'lavatory',
  'tub',
  'shower_prefab',
  'sink',
  'washer',
);
export const APPLIANCES = t(
  'fixture',
  'cooktop',
  'range',
  'hood',
  'refrigerator',
  'dishwasher',
  'disposal',
  'washer',
  'dryer',
  'water_heater',
);
export const GAS_APPLIANCES = t('fixture', 'cooktop', 'range', 'dryer', 'water_heater');
export const FUEL_EQUIPMENT = [GAS_APPLIANCES, AIR_HANDLER];
export const ELEVATED_EQUIPMENT = [
  t('fixture', 'washer', 'dryer', 'water_heater'),
  AIR_HANDLER,
  CONDENSER,
  PANEL,
];

export const WINDOW_TYPES = [
  'single_hung',
  'double_hung',
  'casement',
  'awning',
  'slider',
  'fixed',
  'jalousie',
];
