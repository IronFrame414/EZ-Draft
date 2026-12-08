'use client';
// EZD-1014 (AC-EZD-1014-1 "The GLB ... loads in a model-viewer test page"; vault/build/assumptions/EZD-1014.md Settled
// "AC-EZD-1014-1 tools": @google/model-viewer on a /dev page not served in production; its Draco decoder is the local
// copy of three's (app/public/draco/), never the online default; the e2e waits for model-viewer's load event). The page
// exports a small sample model through the real export path (lazy/exporters makeModelFiles: the 3D scene, GLTFExporter
// and the Draco worker) and hands the GLB to <model-viewer>. `data-state` is loading, loaded (its load event) or error;
// `data-size` is the model's size in metres as model-viewer reads it (x y z); `data-error` says what failed.
import { createElement, useEffect, useState } from 'react';
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
import type { Objects } from '../../../editor/model/patches';
import type { ObjectValue } from '../../../lib/outbox/model-api';

const FLOOR = '10000000-0000-4000-8000-000000000001';

// One default wall (4.5" thick, 96" high), 120" along plan x: 3.048 m x 2.4384 m x 0.1143 m in metres.
function sampleModel(): Objects {
  const v = (type: string, data: unknown): ObjectValue => ({
    type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: data as Record<string, unknown>,
  });
  const wall = (x1: number, y1: number, x2: number, y2: number) => {
    const made = createWallData({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      level: FLOOR,
      thicknessSide: 'left',
      status: 'new',
    });
    if (!made.ok) throw new Error('wall');
    return v('wall', made.data);
  };
  return new Map<string, ObjectValue>([
    [FLOOR, v('floor', { name: 'Floor 1', order: 1 })],
    ['20000000-0000-4000-8000-00000000000a', wall(0, 0, 120, 0)],
  ]);
}

type Viewer = HTMLElement & { getDimensions(): { x: number; y: number; z: number } };

export function ModelViewerProbe() {
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [size, setSize] = useState('');
  const [error, setError] = useState('');
  const [el, setEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let url: string | null = null;
    let live = true;
    void (async () => {
      try {
        // model-viewer reads its decoder location from this global each time an element is made (else the Google CDN).
        (self as unknown as { ModelViewerElement: { dracoDecoderLocation: string } }).ModelViewerElement = {
          dracoDecoderLocation: '/draco/',
        };
        await import('@google/model-viewer/dist/model-viewer.js');
        const { makeModelFiles } = await import('../../../lazy/exporters');
        const files = await makeModelFiles(sampleModel());
        url = URL.createObjectURL(new Blob([files.glb as Uint8Array<ArrayBuffer>], { type: 'model/gltf-binary' }));
        if (live) setSrc(url);
      } catch (e) {
        if (!live) return;
        const cause = e instanceof Error && e.cause instanceof Error ? `: ${e.cause.message}` : '';
        setError(e instanceof Error ? `${e.message}${cause}` : String(e));
        setState('error');
      }
    })();
    return () => {
      live = false;
      if (url !== null) URL.revokeObjectURL(url);
    };
  }, []);

  useEffect(() => {
    if (el === null) return;
    const onLoad = () => {
      const d = (el as Viewer).getDimensions();
      setSize([d.x, d.y, d.z].map((n) => n.toFixed(4)).join(' '));
      setState('loaded');
    };
    const onError = (e: Event) => {
      setError(`viewer: ${JSON.stringify((e as CustomEvent).detail ?? null)}`);
      setState('error');
    };
    el.addEventListener('load', onLoad);
    el.addEventListener('error', onError);
    return () => {
      el.removeEventListener('load', onLoad);
      el.removeEventListener('error', onError);
    };
  }, [el]);

  return (
    <main data-testid="model-viewer-probe" data-state={state} data-size={size} data-error={error}>
      {src === null
        ? null
        : createElement('model-viewer', {
            ref: setEl,
            src,
            alt: 'Sample model',
            style: { width: 480, height: 360 },
          })}
    </main>
  );
}
