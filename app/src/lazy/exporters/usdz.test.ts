// EZD-1014 (AC-EZD-1014-2 "the USDZ file is written and is a valid archive"; vault/build/assumptions/EZD-1014.md
// Settled "AC-EZD-1014-2 'valid archive'": unzipped with three's bundled fflate; the first entry is the .usda/.usdc,
// entries stored with no compression, each file's data on a 64-byte boundary (Pixar USDZ file format specification);
// "Units, axes ...": metersPerUnit 1, upAxis Y, a 120" wall spans 3.048 m in the USDZ points). Worked by hand: 120 ×
// 0.0254 = 3.048 m; 96 × 0.0254 = 2.4384 m.
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import { describe, expect, it } from 'vitest';
import { buildExportScene, disposeExportScene, writeUsdz } from './model-export';
import { modelFixture } from './model-export.fixture';

async function exportUsdz(): Promise<Uint8Array> {
  const scene = await buildExportScene(modelFixture());
  try {
    return await writeUsdz(scene);
  } finally {
    disposeExportScene(scene);
  }
}

type LocalEntry = { name: string; method: number; dataOffset: number };

// The local file headers of a zip, in archive order (signature 0x04034b50; method at 8; name and extra lengths at
// 26 and 28; the data follows the 30-byte header, the name and the extra field).
function localEntries(zip: Uint8Array): LocalEntry[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const out: LocalEntry[] = [];
  let at = 0;
  while (at + 30 <= zip.length && view.getUint32(at, true) === 0x04034b50) {
    const method = view.getUint16(at + 8, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extraLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(zip.subarray(at + 30, at + 30 + nameLength));
    const dataOffset = at + 30 + nameLength + extraLength;
    out.push({ name, method, dataOffset });
    at = dataOffset + size;
  }
  return out;
}

describe('EZD-1014 USDZ export', () => {
  it('AC-EZD-1014-2: writes a valid USDZ archive (usda first, stored, 64-byte aligned)', async () => {
    const usdz = await exportUsdz();
    expect(usdz.length).toBeGreaterThan(0);
    const files = unzipSync(usdz);
    expect(Object.keys(files).length).toBeGreaterThan(0);
    const entries = localEntries(usdz);
    expect(entries.map((e) => e.name)).toEqual(Object.keys(files));
    expect(entries[0]!.name).toMatch(/\.usd[ac]$/);
    for (const e of entries) {
      expect(e.method).toBe(0);
      expect(e.dataOffset % 64).toBe(0);
    }
  });

  it('is in metres with Y up, and a 120" wall spans 3.048 m in its points', async () => {
    const files = unzipSync(await exportUsdz());
    const names = Object.keys(files);
    const usda = new TextDecoder().decode(files[names[0]!]);
    expect(usda).toMatch(/metersPerUnit = 1\b/);
    expect(usda).toMatch(/upAxis = "Y"/);
    // three's exporter writes each mesh's points in its own geometries/*.usda, referenced from the first file.
    const all = names.map((n) => new TextDecoder().decode(files[n])).join('\n');
    const lists = [...all.matchAll(/point3f\[\] points = \[([^\]]*)\]/g)];
    // The Existing and New walls; the Demo wall is not in the Proposed model.
    expect(lists.length).toBe(2);
    const pts = lists.flatMap((m) =>
      [...m[1]!.matchAll(/\(([^)]*)\)/g)].map((p) => p[1]!.split(',').map(Number) as [number, number, number]),
    );
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const zs = pts.map((p) => p[2]);
    expect(Math.min(...xs)).toBeCloseTo(0, 4);
    expect(Math.max(...xs)).toBeCloseTo(3.048, 4);
    expect(Math.min(...ys)).toBeCloseTo(0, 4);
    expect(Math.max(...ys)).toBeCloseTo(2.4384, 4);
    expect(Math.min(...zs)).toBeCloseTo(-1.6383, 4);
    expect(Math.max(...zs)).toBeCloseTo(0, 4);
  });
});
