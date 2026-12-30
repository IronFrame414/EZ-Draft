// EZD-1919 (AC-EZD-1919-2): drawing-controller.ts keeps every export the tools test files, the editor and the
// typed-entry, move and gap e2e specs use, so they run with no change (the type imports below are checked by tsc).
// EZD-1919 (AC-EZD-1919-1): the typed tools (wall, room rectangle, door, window, move) share one driver, each tool's
// state lives in its own file, and drawing-controller.ts is under 500 lines.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { DrawingToolId } from '../index';
import { DRIVERS } from './registry';
import { wallDriver } from './wall';
import { roomRectDriver } from './room-rect';
import { moveDriver } from './move';
import * as drawingController from '../drawing-controller';
import type {
  DrawingController,
  DrawingDeps,
  DrawingFrame,
  DrawingHandle,
  DrawingUi,
  OpeningFrame,
  SelectionLink,
  SketchFrame,
  TextBoxUi,
  ToolKeyEvent,
  UtilitiesMoved,
} from '../drawing-controller';

const source = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');

// Every tool id, checked by the compiler against DrawingToolId.
const ALL_TOOLS: Record<DrawingToolId, true> = {
  wall: true,
  'room-rect': true,
  door: true,
  window: true,
  'garage-door': true, // EZD-650: the Garage door tool joins DrawingToolId
  'cased-opening': true, // EZD-3062: the Cased opening tool joins DrawingToolId
  'room-line': true, // EZD-3060: the Room line tool joins DrawingToolId
  move: true,
  fixtures: true,
  dimension: true,
  text: true,
  sketch: true,
  'revision-cloud': true,
  'detail-callout': true,
  measure: true,
  cabinets: true,
  countertops: true,
  electrical: true,
  duct: true,
  cabinet: true, // EZD-3057: the Plan's Cabinet tool joins DrawingToolId
  devices: true, // EZD-3040b: the Plan's Devices tool joins DrawingToolId
  'ceiling-light': true, // EZD-3061: the Plan's Ceiling light tool joins DrawingToolId
  'floor-ceiling-items': true, // EZD-3061: and the Floor and ceiling items tool
};

describe('EZD-1919 drawing controller split (AC-EZD-1919-1)', () => {
  it('keeps drawing-controller.ts under 500 lines', () => {
    const lines = source('../drawing-controller.ts').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    expect(lines.length).toBeLessThan(500);
  });

  it('gives every tool a driver in the one registry', () => {
    expect(Object.keys(DRIVERS).sort()).toEqual(Object.keys(ALL_TOOLS).sort());
  });

  it('takes the typed tools from their own files', () => {
    expect(DRIVERS.wall).toBe(wallDriver);
    expect(DRIVERS['room-rect']).toBe(roomRectDriver);
    expect(DRIVERS.move).toBe(moveDriver);
    const files: Record<string, string> = {
      wall: 'WallTool',
      'room-rect': 'RoomRectTool',
      opening: 'OpeningTool',
      move: 'MoveTool',
    };
    for (const [file, stateType] of Object.entries(files))
      expect(source(`./${file}.ts`)).toMatch(new RegExp(`export type ${stateType}\\b`));
    // The door and the window share the opening file's driver steps.
    expect(Object.keys(DRIVERS.door).sort()).toEqual(Object.keys(DRIVERS.window).sort());
  });

  it('runs no tool reducer in drawing-controller.ts: every step goes through the driver', () => {
    const src = source('../drawing-controller.ts');
    for (const reducer of [
      'reduceWallChain',
      'reduceRoomRect',
      'reduceOpeningTool',
      'reduceMoveTool',
      'reduceDimension',
      'reduceText',
      'reduceSketch',
      'reduceMeasure',
      'reduceCloud',
      'reduceDuct',
    ])
      expect(src).not.toContain(reducer);
    expect(src).not.toMatch(/tool\.id === '(wall|room-rect|door|window|move)'/);
  });
});

// Each type the old file exported, still importable from it (a missing one fails typecheck).
type Exported = [
  DrawingController,
  DrawingDeps,
  DrawingFrame,
  DrawingHandle,
  DrawingUi,
  OpeningFrame,
  SelectionLink,
  SketchFrame,
  TextBoxUi,
  ToolKeyEvent,
  UtilitiesMoved,
];

describe('EZD-1919 same exports (AC-EZD-1919-2)', () => {
  it('drawing-controller.ts still exports createDrawingController, railMode and its types', () => {
    expect(Object.keys(drawingController).sort()).toEqual(['createDrawingController', 'railMode']);
    expect(typeof drawingController.createDrawingController).toBe('function');
    expect(typeof drawingController.railMode).toBe('function');
    const types: Exported['length'] = 11;
    expect(types).toBe(11);
  });
});
