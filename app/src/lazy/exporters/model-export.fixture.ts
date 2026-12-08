// EZD-1014: the model the GLB and USDZ tests export, and a FileReader for GLTFExporter's binary output under node
// (vitest runs in node; the browser has its own). Test-only. Three default walls (4.5" thick, 96" high), each 120"
// long along plan x with its thickness on its left (+y): Existing at y 0, New at y 60, Demo at y 200.
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
import type { Objects } from '../../editor/model/patches';
import type { ObjectValue } from '../../lib/outbox/model-api';

export const FLOOR = '10000000-0000-4000-8000-000000000001';
export const WALL_EXISTING = '20000000-0000-4000-8000-00000000000a';
export const WALL_NEW = '20000000-0000-4000-8000-00000000000b';
export const WALL_DEMO = '20000000-0000-4000-8000-00000000000c';

const v = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});

function wall(start: Point, end: Point, status: 'existing' | 'new' | 'demo'): ObjectValue {
  const made = createWallData({ start, end, level: FLOOR, thicknessSide: 'left', status });
  if (!made.ok) throw new Error('wall');
  return v('wall', made.data);
}

export function modelFixture(): Objects {
  return new Map<string, ObjectValue>([
    [FLOOR, v('floor', { name: 'Floor 1', order: 1 })],
    [WALL_EXISTING, wall({ x: 0, y: 0 }, { x: 120, y: 0 }, 'existing')],
    [WALL_NEW, wall({ x: 0, y: 60 }, { x: 120, y: 60 }, 'new')],
    [WALL_DEMO, wall({ x: 0, y: 200 }, { x: 120, y: 200 }, 'demo')],
  ]);
}

// GLTFExporter reads its Blobs with FileReader (readAsArrayBuffer, readAsDataURL); node has Blob but no FileReader.
export function installFileReader(): void {
  const g = globalThis as { FileReader?: unknown };
  if (g.FileReader !== undefined) return;
  g.FileReader = class {
    result: ArrayBuffer | string | null = null;
    onload: ((e: { target: unknown }) => void) | null = null;
    onloadend: ((e: { target: unknown }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    private done(result: ArrayBuffer | string) {
      this.result = result;
      this.onload?.({ target: this });
      this.onloadend?.({ target: this });
    }
    readAsArrayBuffer(blob: Blob) {
      void blob.arrayBuffer().then((b) => this.done(b), (e) => this.onerror?.(e));
    }
    readAsDataURL(blob: Blob) {
      void blob
        .arrayBuffer()
        .then(
          (b) => this.done(`data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(b).toString('base64')}`),
          (e) => this.onerror?.(e),
        );
    }
  };
}
