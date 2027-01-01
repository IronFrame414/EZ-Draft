// EZD-3117 (AC-EZD-3117-3 "the K-2 cabinet elevations sheet and any 3D line drawing on a sheet contain no marker"):
// check markers are a working-view overlay of the Elevation canvas and the editor's 3D scene only. The K-2 sheet is
// drawn from the model (the cabinet sheet job), and a sheet's 3D line drawing from the model's solids (the hidden-line
// job), never from the editor's canvas or scene, and neither reads the check run. The sample kitchen's north wall, with
// its marked receptacle in the editor, is on K-2.
import fs from 'node:fs';
import path from 'node:path';
import { sampleKitchenModel, type StoredObject } from '@ezdraft/geometry';
import { describe, expect, it } from 'vitest';
import { cabinetSheetJob } from '../cabinet-sheet';
import { sheetJobInputs, type SheetRenderRequest } from '../sheets/renderer';
import { defaultViewports } from '../../lib/sheets/viewport';
import { defaultSheetSetData } from '../../lib/sheets/sheet-set';

const MODEL = sampleKitchenModel();

function request(objects: readonly StoredObject[], sheet: string): SheetRenderRequest {
  return {
    objects: new Map(
      objects.map((x) => [x.id, { type: x.type, schemaVersion: x.schema_version, data: x.data }]),
    ) as never,
    size: defaultSheetSetData('permit').size,
    viewports: defaultViewports(sheet).map(({ kind, level, view, scale }) => ({ kind, level, view, scale })),
    sheet,
  };
}

const SRC = path.join(__dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');
const MARKER_WORDS = /check-marker|checkMarker|checkResults|CheckResult|checkMarkerTargets/;

describe('EZD-3117 AC-EZD-3117-3: no check marker on a sheet', () => {
  it('the K-2 cabinet elevations sheet of the sample kitchen has no marker', () => {
    const { markup } = cabinetSheetJob(sheetJobInputs(request(MODEL, 'K-2'))[0]!);
    expect(markup.length).toBeGreaterThan(0);
    expect(markup).not.toMatch(/check-marker/);
  });

  it('the sheet jobs (K-2, the 3D line drawing) and their drawing code never read the check run or the markers', () => {
    for (const rel of [
      'lazy/cabinet-sheet/index.ts',
      'lazy/edge-projection/hidden-line.ts',
      'lazy/edge-projection/index.ts',
      'workers/hidden-line-job.ts',
      'workers/sheet-job.ts',
      'server/jobs/pdf-export/sheet-3d-lines.ts',
    ])
      expect(read(rel), rel).not.toMatch(MARKER_WORDS);
  });
});
