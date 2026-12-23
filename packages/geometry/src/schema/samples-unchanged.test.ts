// EZD-3014b (AC-EZD-3014b-2; ticket "The committed samples v1.json to v8.json under packages/geometry/src/schema/samples
// are not touched: they prove earlier versions still load"): the fixtures are rewritten in the new model shapes, the
// samples of versions 1 to 8 are not. Each is pinned by the SHA-256 of its committed bytes (as committed before
// EZD-3014b), and each still loads at the current version.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION, parseModelDocument } from '.';

const SAMPLES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'samples');

const PINNED: readonly [number, string][] = [
  [1, 'b6edda72d3fd749e86f0b01bfec532ce744d71933a28c22736ea3b264f2c7e1f'],
  [2, '825864fec603888efa9c2cb77896ab56d24a410ddf84de3298014f6f099d1f61'],
  [3, '03e0c9957814f37e369aa62c0de09ef1d85a0534a388cd9318320817c6a64422'],
  [4, '1beafe3c0f1146ca8317a482e0c5604524b8cd6b99b0d28b5fda94173f6cf591'],
  [5, 'ad032682725bc3c691ab249ba8e03b6d61b837de43b6b687bf86eabe7b79686f'],
  [6, '6146cc93a56dd954a78b6d9ec9fc16bd885da2015aab9cd2745ca919ba5326df'],
  [7, '8b95a992bdbb7ec527f1d0d94e6922ae1ed4930c8f4b1a32b00ef2aa3d017547'],
  [8, '8b1ece6840e55c9ec6ad33e121ab7ef7fe1848ae50339eaf04b4257fa6b2184f'],
];

describe('EZD-3014b samples of versions 1 to 8 are unchanged (AC-EZD-3014b-2)', () => {
  it.each(PINNED)('v%i.json keeps its committed bytes and still loads', (version, sha256) => {
    const bytes = readFileSync(path.join(SAMPLES, `v${version}.json`));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256);
    const doc = JSON.parse(bytes.toString('utf8')) as { objects: { schema_version: number }[] };
    expect(doc.objects.every((o) => o.schema_version === version)).toBe(true);
    expect(parseModelDocument(doc).ok).toBe(true);
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThan(version);
  });
});
