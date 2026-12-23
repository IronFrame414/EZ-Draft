// EZD-1915 (AC-EZD-1915-1; editor plan 2.5 "Inspector (right) branches, in order", 5.3 "inspector/kinds/"): every
// inspector kind, one file each. InspectorPanel shows the first whose `match` names an object, in `order`, which is
// the order of its branches before EZD-1915: room alone, pin, beam set, ACT grid, switching zone, device, engineer
// note, then wall / opening / bulk. A new object type adds its file here with an `order` between two others.
import type { InspectorKind } from './types';
import { kind as actGrid } from './act-grid';
import { kind as beam } from './beam';
import { kind as cabinet } from './cabinet';
import { kind as device } from './device';
import { kind as ductRun } from './duct-run';
import { kind as engineerNote } from './engineer-note';
import { kind as fireplace } from './fireplace';
import { kind as fuelAppliance } from './fuel-appliance';
import { kind as garageDoor } from './garage-door';
import { kind as guard } from './guard';
import { kind as loft } from './loft';
import { kind as objects } from './objects';
import { kind as pin } from './pin';
import { kind as pool } from './pool';
import { kind as ramp } from './ramp';
import { kind as room } from './room';
import { kind as skylight } from './skylight';
import { kind as stair } from './stair';
import { kind as switchZone } from './switch-zone';
import { kind as valve } from './valve';

export const inspectorKinds: readonly InspectorKind[] = [
  actGrid,
  beam,
  cabinet, // EZD-3064
  device,
  ductRun, // EZD-2114
  engineerNote,
  fireplace,
  fuelAppliance, // EZD-655
  garageDoor, // EZD-650
  guard, // EZD-647
  loft,
  objects,
  pin,
  pool,
  ramp,
  room,
  skylight, // EZD-649
  stair,
  switchZone,
  valve, // EZD-662
].sort((a, b) => a.order - b.order);
