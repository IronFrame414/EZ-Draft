// EZD-901b (11 rules 3, 5; AC-EZD-901b-1; vault/build/assumptions/EZD-901b.md Settled "Loading and the worker",
// "Units readout"; Q-0784 "original colors"): loading a reference into the plan, one finished layer per frame, the
// status bar count, the worker job and its hand-over.
import { describe, expect, it, vi } from 'vitest';
import { tokenRgb } from '../../editor/plan/color';
import { createReferenceStatus, type ReferenceStatus } from '../../editor/plan/ReferenceDrawing';
import type { ReferenceLayerDraw } from '../../editor/plan/scene';
import type { ReferenceLayerGeometry } from '../../lib/reference/layer-geometry';
import { REFERENCE_LAYER_JOB, runReferenceLayer } from '../../lib/reference/layer-job';
import { encodeLayerBuffer } from '../../server/jobs/reference-dxf/format';
import { serveJobs, withTransfer, type JobReply } from '../../workers/serve-jobs';
import { layerColor, loadReference, type ReferenceFilesBody } from './load-reference';

const geometry = (): ReferenceLayerGeometry => ({
  lines: new Float32Array(6),
  hatchFrom: 2,
  fills: new Float32Array(0),
  textPositions: new Float32Array(0),
  textUvs: new Float32Array(0),
  glyphs: 0,
  bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
});

const FILES: ReferenceFilesBody = {
  id: 'r1',
  units: { name: 'feet', inchesPerUnit: 12 },
  origin: { x: 1000, y: -500 },
  layers: [
    {
      name: 'A-WALL',
      color: '#ffffff',
      visible: true,
      count: 9,
      file: 'layer-1-0.bin',
      url: 'https://s/1',
    },
    {
      name: 'A-HIDE',
      color: '#00ff00',
      visible: false,
      count: 4,
      file: 'layer-2-0.bin',
      url: 'https://s/2',
    },
    {
      name: 'A-DOOR',
      color: '#00ff00',
      visible: true,
      count: 2,
      file: 'layer-3-0.bin',
      url: 'https://s/3',
    },
    { name: 'A-TTLB', color: '#ff0000', visible: true, count: 11, file: null, url: null },
  ],
};

describe('EZD-901b loading a reference', () => {
  it('EZD-901b visible layers load through the worker, one per frame, with "n of m" until the last', async () => {
    const status = createReferenceStatus();
    const seen: ReferenceStatus[] = [];
    status.subscribe(() => seen.push(status.get()));
    const added: ReferenceLayerDraw[] = [];
    const origins: Array<{ x: number; y: number } | null> = [];
    const plan = {
      setReference: (o: { x: number; y: number } | null) => origins.push(o),
      addReferenceLayer: (l: ReferenceLayerDraw) => added.push(l),
    };
    const run = vi.fn(async () => geometry());
    let frames = 0;
    const n = await loadReference({
      files: FILES,
      plan,
      status,
      run,
      keyOf: (f) => `key:${f}`,
      nextFrame: async () => {
        frames += 1;
      },
    });
    expect(n).toBe(2);
    expect(run.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      { url: 'https://s/1', key: 'key:layer-1-0.bin' },
      { url: 'https://s/3', key: 'key:layer-3-0.bin' },
    ]);
    expect(frames).toBe(2);
    expect(origins).toEqual([{ x: 1000, y: -500 }]);
    expect(added.map((l) => l.name)).toEqual(['A-WALL', 'A-DOOR']);
    expect(seen).toEqual([
      { units: 'feet', loading: { n: 0, m: 2 } },
      { units: 'feet', loading: { n: 1, m: 2 } },
      { units: 'feet', loading: null },
    ]);
  });

  it('EZD-901b layers keep the file colour; colour 7 (white) draws in ink on the light canvas', () => {
    expect(layerColor('#00ff00')).toEqual({ r: 0, g: 1, b: 0 });
    expect(layerColor('#ffffff')).toEqual(tokenRgb('--ez-ink'));
  });

  it('EZD-901b a failed layer rejects the load and the later layers are not added', async () => {
    const status = createReferenceStatus();
    const added: string[] = [];
    const run = vi.fn(async (i: { url: string }) => {
      if (i.url === 'https://s/1') throw new Error('reference.download_failed');
      return geometry();
    });
    await expect(
      loadReference({
        files: FILES,
        plan: { setReference: () => {}, addReferenceLayer: (l) => added.push(l.name) },
        status,
        run,
        keyOf: (f) => f,
        nextFrame: async () => {},
      }),
    ).rejects.toThrow('reference.download_failed');
    expect(added).toEqual([]);
  });
});

describe('EZD-901b the reference worker job', () => {
  it('EZD-901b the job decodes the file and its reply hands the arrays over', async () => {
    const bytes = encodeLayerBuffer({
      entities: [
        {
          type: 'LINE',
          space: 0,
          segStart: 0,
          segCount: 1,
          triStart: 0,
          triCount: 0,
          glyphStart: 0,
          glyphCount: 0,
        },
      ],
      segments: new Float32Array([1, 2, 3, 4]),
      triangles: new Float32Array(0),
      glyphs: new Float32Array(0),
      snapGrid: { originX: 0, originY: 0, cellSize: 1, cols: 1, rows: 1 },
      snapCells: new Uint32Array([0, 0]),
      snapPoints: new Float32Array(0),
    });
    const read = vi.fn(async () => bytes.buffer);
    const { output, transfer } = await runReferenceLayer({ url: 'u', key: 'k' }, read);
    expect(read).toHaveBeenCalledWith({ url: 'u', key: 'k' });
    expect(Array.from(output.lines)).toEqual([1, 2, 0, 3, 4, 0]);
    expect(transfer).toContain(output.lines.buffer);
    await expect(runReferenceLayer({ url: 1 }, read)).rejects.toThrow('reference.layer_input');

    const posted: Array<{ reply: JobReply; transfer?: Transferable[] }> = [];
    const scope = {
      onmessage: null as ((e: { data: unknown }) => void) | null,
      postMessage: (reply: JobReply, t?: Transferable[]) => posted.push({ reply, transfer: t }),
    };
    serveJobs(scope, { [REFERENCE_LAYER_JOB]: async () => withTransfer({ ok: 1 }, transfer) });
    scope.onmessage!({ data: { id: 1, kind: REFERENCE_LAYER_JOB, input: {} } });
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.reply).toEqual({ id: 1, ok: true, output: { ok: 1 } });
    expect(posted[0]!.transfer).toBe(transfer);
  });
});

// EZD-905 (Settled "As drawn layouts and viewports"): a layout's files: each visible layer's own sheet file and its
// view file (model space through the layout's viewports) load in the layout's space and draw as one layer.
describe('EZD-905 loading a layout', () => {
  it("EZD-905 a layout's own and view files load in its space; the layer counts once", async () => {
    const status = createReferenceStatus();
    const seen: ReferenceStatus[] = [];
    status.subscribe(() => seen.push(status.get()));
    const added: string[] = [];
    const origins: Array<{ x: number; y: number } | null> = [];
    const run = vi.fn(async () => geometry());
    const n = await loadReference({
      files: {
        id: 'r1',
        units: { name: 'inches', inchesPerUnit: 1 },
        space: 2,
        spaces: [
          { space: 0, name: 'Model', count: 9 },
          { space: 2, name: 'A1.0 Floor plan', count: 6 },
        ],
        origin: { x: 0, y: 0 },
        layers: [
          { name: 'A-WALL', color: '#ffffff', visible: true, count: 9, file: null, url: null,
            viewFile: 'layer-1-2-view.bin', viewUrl: 'https://s/1v' },
          { name: 'A-TTLB', color: '#ffffff', visible: true, count: 6, file: 'layer-9-2.bin', url: 'https://s/9',
            viewFile: null, viewUrl: null },
          { name: 'A-DOOR', color: '#ffffff', visible: true, count: 2, file: null, url: null,
            viewFile: null, viewUrl: null },
        ],
      },
      plan: {
        setReference: (o) => origins.push(o),
        addReferenceLayer: (l) => added.push(l.name),
      },
      status,
      run,
      keyOf: (f) => `key:${f}`,
      nextFrame: async () => {},
    });
    expect(n).toBe(2);
    expect(run.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      { url: 'https://s/1v', key: 'key:layer-1-2-view.bin', space: 2 },
      { url: 'https://s/9', key: 'key:layer-9-2.bin', space: 2 },
    ]);
    expect(added).toEqual(['A-WALL', 'A-TTLB']);
    expect(origins).toEqual([{ x: 0, y: 0 }]);
    expect(seen.at(0)).toEqual({ units: 'inches', loading: { n: 0, m: 2 } });
    expect(seen.at(-1)).toEqual({ units: 'inches', loading: null });
  });

  it("EZD-905 the worker job draws the input's space from a layout file", async () => {
    const record = { type: 'LINE' as const, segStart: 0, segCount: 1, triStart: 0, triCount: 0, glyphStart: 0, glyphCount: 0 };
    const bytes = encodeLayerBuffer({
      entities: [{ ...record, space: 2 }],
      segments: new Float32Array([1, 2, 3, 4]),
      triangles: new Float32Array(0),
      glyphs: new Float32Array(0),
      snapGrid: { originX: 0, originY: 0, cellSize: 1, cols: 1, rows: 1 },
      snapCells: new Uint32Array([0, 0]),
      snapPoints: new Float32Array(0),
    });
    const read = async () => bytes.slice().buffer;
    const layout = await runReferenceLayer({ url: 'u', key: 'k', space: 2 }, read);
    expect(Array.from(layout.output.lines)).toEqual([1, 2, 0, 3, 4, 0]);
    // Read as model space, the same file draws nothing.
    const model = await runReferenceLayer({ url: 'u', key: 'k' }, read);
    expect(model.output.lines).toHaveLength(0);
    await expect(runReferenceLayer({ url: 'u', key: 'k', space: -1 }, read)).rejects.toThrow(
      'reference.layer_input',
    );
  });
});
