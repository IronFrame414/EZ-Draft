// EZD-1919: every drawing tool's driver, by tool id. A new tool adds its file under controller/ and a line here.
import type { DrawingToolId } from '../index';
import type { ToolDriver, ToolDrivers, ToolState } from './driver';
import { wallDriver } from './wall';
import { roomRectDriver } from './room-rect';
import { openingDriver } from './opening';
import { moveDriver } from './move';
import { fixturesDriver } from './fixtures';
import { sketchDriver } from './sketch';
import { dimensionDriver } from './dimension';
import { textDriver } from './text';
import { cloudDriver } from './cloud';
import { detailCalloutDriver } from './detail-callout';
import { ductDriver } from './duct';
import { measureDriver } from './measure';
import {
  ceilingLightDriver,
  devicesDriver,
  electricalDriver,
  floorCeilingItemsDriver,
  screenToolDriver,
} from './view-tools';
import { cabinetDriver } from './cabinet';
import { roomLineDriver } from './room-line';

export const DRIVERS: ToolDrivers = {
  wall: wallDriver,
  'room-rect': roomRectDriver,
  door: openingDriver(),
  window: openingDriver(),
  'garage-door': openingDriver(), // EZD-650
  'cased-opening': openingDriver(), // EZD-3062
  move: moveDriver,
  fixtures: fixturesDriver,
  sketch: sketchDriver,
  dimension: dimensionDriver,
  text: textDriver,
  'revision-cloud': cloudDriver,
  // EZD-811: the Detail callout tool.
  'detail-callout': detailCalloutDriver,
  duct: ductDriver,
  measure: measureDriver,
  cabinets: screenToolDriver(),
  countertops: screenToolDriver(),
  electrical: electricalDriver,
  // EZD-3057: the Plan's Cabinet tool.
  cabinet: cabinetDriver,
  // EZD-3040b: the Plan's Devices tool.
  devices: devicesDriver,
  // EZD-3061: the Plan's Ceiling light and Floor and ceiling items tools.
  'ceiling-light': ceilingLightDriver,
  'floor-ceiling-items': floorCeilingItemsDriver,
  // EZD-3060: the Plan's Room line tool.
  'room-line': roomLineDriver,
};

// The driver of a tool id, for its flags.
export const driverFor = (id: DrawingToolId): ToolDriver<ToolState> =>
  DRIVERS[id] as unknown as ToolDriver<ToolState>;

// The tool on and its driver, for its steps.
export const driverOf = (t: ToolState): ToolDriver<ToolState> => driverFor(t.id);
