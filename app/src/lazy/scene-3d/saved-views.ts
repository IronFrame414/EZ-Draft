// EZD-1006 (S07 Controls "Save view", "Saved view row", "Saved view rename / delete / update (not in mockup)"; S07
// Layout "Left panel: Saved views (count, thumbnail list)"; 03c camera_view; AC-EZD-1006-1; vault/build/assumptions/
// EZD-1006.md Settled rows): the 3D screen's saved views. The list is read from the project's camera-views route; Save
// view sends the camera now with a 320 px wide thumbnail of the frame; a row click puts its camera back
// (navigation.restore); rename, overwrite (with the camera now and a new thumbnail) and delete go to the view's route.
// The thumbnail is taken only on Save view and on overwrite, never again when the model changes.
import { formatLength } from '@ezdraft/geometry';
import type { WebGLRenderer } from 'three';
import type { CameraState, Navigation, SavedCamera } from './navigation';

export type ViewMode = 'orbit' | 'walk' | 'ortho';
type Xyz = readonly [number, number, number];

// A view as the camera-views route sends it (the route's JSON, camelCase).
export type SavedView = {
  id: string;
  name: string;
  mode: ViewMode;
  position: Xyz;
  target: Xyz;
  up: Xyz;
  fov: number;
  halfHeight: number | null;
  eyeHeight: number | null;
  thumbUrl: string | null;
};

// What a save or an overwrite sends: the camera, and the thumbnail as base64 WebP (null when none could be taken).
export type ViewCamera = Omit<SavedView, 'id' | 'name' | 'thumbUrl'>;

export const VIEW_NAME_MAX = 80;
export const VIEW_THUMB_WIDTH = 320;

// The camera now, as a saved view keeps it. EZD-1003: the walk camera is Walk, with its eye height.
export function viewCameraOf(state: CameraState): ViewCamera {
  const ortho = state.projection === 'ortho';
  const walk = !ortho && state.mode === 'walk';
  return {
    mode: ortho ? 'ortho' : walk ? 'walk' : 'orbit',
    position: [...state.position],
    target: [...state.target],
    up: [...state.up],
    fov: state.fov,
    halfHeight: ortho ? state.halfHeight : null,
    eyeHeight: walk ? state.eyeHeight : null,
  };
}

export function savedCameraOf(view: ViewCamera): SavedCamera {
  return {
    projection: view.mode === 'ortho' ? 'ortho' : 'perspective',
    position: view.position,
    target: view.target,
    up: view.up,
    fov: view.fov,
    halfHeight: view.mode === 'ortho' ? view.halfHeight : null,
    walk: view.mode === 'walk' && view.eyeHeight !== null ? { eyeHeight: view.eyeHeight } : null,
  };
}

// The row's second line (board S07ThreeD "orbit · 60°", "walk · eye 5'-6""): the mode, then the field of view for
// Orbit, the eye height for Walk; Ortho alone.
export type ModeLine =
  { key: 'orbit'; angle: number } | { key: 'walk'; eye: string } | { key: 'ortho' };

export function modeLineOf(view: Pick<SavedView, 'mode' | 'fov' | 'eyeHeight'>): ModeLine {
  if (view.mode === 'ortho') return { key: 'ortho' };
  if (view.mode === 'walk' && view.eyeHeight !== null)
    return { key: 'walk', eye: formatLength(view.eyeHeight, 2) };
  return { key: 'orbit', angle: Math.round(view.fov) };
}

// A name as saved: trimmed, 1 to 80 characters; null when there is none.
export function cleanViewName(raw: string): string | null {
  const name = raw.trim();
  if (name.length === 0 || name.length > VIEW_NAME_MAX) return null;
  return name;
}

// The thumbnail's size: 320 px wide, the frame's own shape.
export function thumbSize(width: number, height: number): { width: number; height: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  return {
    width: VIEW_THUMB_WIDTH,
    height: Math.max(1, Math.round((VIEW_THUMB_WIDTH * height) / width)),
  };
}

// Read in the frame's own task (Scene3d.afterFrame): the drawn canvas scaled to 320 px wide.
export function readViewThumb(gl: Pick<WebGLRenderer, 'domElement'>): ImageData {
  const source = gl.domElement;
  const size = thumbSize(source.width, source.height);
  if (size === null) throw new Error('scene3d.thumb_size');
  const c = document.createElement('canvas');
  c.width = size.width;
  c.height = size.height;
  const ctx = c.getContext('2d');
  if (ctx === null) throw new Error('scene3d.thumb_2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, source.width, source.height, 0, 0, size.width, size.height);
  return ctx.getImageData(0, 0, size.width, size.height);
}

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export type SavedViewsStatus = 'loading' | 'ready' | 'failed';

export type SavedViewsState = {
  readonly status: SavedViewsStatus;
  readonly views: readonly SavedView[];
  // The row whose camera shows now; cleared when the camera moves.
  readonly selected: string | null;
};

export type SavedViews = {
  state(): SavedViewsState;
  load(): Promise<void>;
  // Each resolves true when the route took it.
  save(name: string): Promise<boolean>;
  rename(id: string, name: string): Promise<boolean>;
  overwrite(id: string): Promise<boolean>;
  // EZD-2120: a view that renders use is not deleted without force; it resolves { inUse: <render count> } instead.
  remove(id: string, o?: { force?: boolean }): Promise<boolean | { inUse: number }>;
  go(id: string): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
};

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

function readView(raw: unknown): SavedView | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const v = raw as Record<string, unknown>;
  const xyz = (x: unknown): x is Xyz =>
    Array.isArray(x) &&
    x.length === 3 &&
    x.every((n) => typeof n === 'number' && Number.isFinite(n));
  const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
  if (typeof v.id !== 'string' || typeof v.name !== 'string') return null;
  if (v.mode !== 'orbit' && v.mode !== 'walk' && v.mode !== 'ortho') return null;
  if (!xyz(v.position) || !xyz(v.target) || !xyz(v.up) || !num(v.fov)) return null;
  if (v.halfHeight !== null && !num(v.halfHeight)) return null;
  if (v.eyeHeight !== null && !num(v.eyeHeight)) return null;
  if (v.thumbUrl !== null && typeof v.thumbUrl !== 'string') return null;
  return {
    id: v.id,
    name: v.name,
    mode: v.mode,
    position: v.position,
    target: v.target,
    up: v.up,
    fov: v.fov,
    halfHeight: v.halfHeight as number | null,
    eyeHeight: v.eyeHeight as number | null,
    thumbUrl: v.thumbUrl as string | null,
  };
}

export function createSavedViews(o: {
  projectId: string;
  navigation: Pick<Navigation, 'state' | 'restore' | 'subscribe'>;
  // The thumbnail of the frame now, as WebP bytes; null when none could be taken (the view saves without one).
  capture: () => Promise<Uint8Array | null>;
  fetch?: Fetch;
}): SavedViews {
  const doFetch: Fetch = o.fetch ?? ((input, init) => fetch(input, init));
  const base = `/api/projects/${encodeURIComponent(o.projectId)}/camera-views`;
  let state: SavedViewsState = { status: 'loading', views: [], selected: null };
  const listeners = new Set<() => void>();
  let restoring = false;
  let disposed = false;

  const set = (next: Partial<SavedViewsState>) => {
    if (disposed) return;
    state = { ...state, ...next };
    for (const l of [...listeners]) l();
  };

  // A camera move (not a restore) leaves the selected row.
  const offCamera = o.navigation.subscribe(() => {
    if (!restoring && state.selected !== null) set({ selected: null });
  });

  const json = async (r: Response): Promise<unknown> => {
    try {
      return await r.json();
    } catch {
      return null;
    }
  };

  const send = async (url: string, method: string, body?: unknown): Promise<Response | null> => {
    try {
      return await doFetch(url, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      return null;
    }
  };

  const thumbnail = async (): Promise<string | null> => {
    try {
      const bytes = await o.capture();
      return bytes === null ? null : toBase64(bytes);
    } catch {
      return null;
    }
  };

  const put = (view: SavedView) => {
    const at = state.views.findIndex((v) => v.id === view.id);
    const views =
      at < 0 ? [...state.views, view] : state.views.map((v, i) => (i === at ? view : v));
    set({ views });
  };

  return {
    state: () => state,
    async load() {
      set({ status: 'loading' });
      const r = await send(base, 'GET');
      if (r === null || !r.ok) {
        set({ status: 'failed' });
        return;
      }
      const body = (await json(r)) as { views?: unknown } | null;
      if (!Array.isArray(body?.views)) {
        set({ status: 'failed' });
        return;
      }
      const views = body.views.map(readView).filter((v): v is SavedView => v !== null);
      set({ status: 'ready', views });
    },
    async save(name) {
      const clean = cleanViewName(name);
      if (clean === null) return false;
      const camera = viewCameraOf(o.navigation.state());
      const thumb = await thumbnail();
      const r = await send(base, 'POST', { name: clean, camera, thumbnail: thumb });
      if (r === null || r.status !== 201) return false;
      const view = readView(((await json(r)) as { view?: unknown } | null)?.view);
      if (view === null) return false;
      put(view);
      set({ selected: view.id });
      return true;
    },
    async rename(id, name) {
      const clean = cleanViewName(name);
      if (clean === null) return false;
      const r = await send(`${base}/${encodeURIComponent(id)}`, 'PATCH', { name: clean });
      if (r === null || !r.ok) return false;
      const view = readView(((await json(r)) as { view?: unknown } | null)?.view);
      if (view === null) return false;
      put(view);
      return true;
    },
    async overwrite(id) {
      const camera = viewCameraOf(o.navigation.state());
      const thumb = await thumbnail();
      const r = await send(`${base}/${encodeURIComponent(id)}`, 'PATCH', {
        camera,
        thumbnail: thumb,
      });
      if (r === null || !r.ok) return false;
      const view = readView(((await json(r)) as { view?: unknown } | null)?.view);
      if (view === null) return false;
      put(view);
      set({ selected: view.id });
      return true;
    },
    async remove(id, opts) {
      const query = opts?.force === true ? '?force=1' : '';
      const r = await send(`${base}/${encodeURIComponent(id)}${query}`, 'DELETE');
      if (r !== null && r.status === 409) {
        const body = (await json(r)) as { error?: { code?: unknown }; renders?: unknown } | null;
        const n = body?.renders;
        if (body?.error?.code === 'view_in_use' && typeof n === 'number' && Number.isInteger(n) && n > 0)
          return { inUse: n };
        return false;
      }
      if (r === null || !r.ok) return false;
      set({
        views: state.views.filter((v) => v.id !== id),
        selected: state.selected === id ? null : state.selected,
      });
      return true;
    },
    go(id) {
      const view = state.views.find((v) => v.id === id);
      if (view === undefined) return;
      restoring = true;
      try {
        o.navigation.restore(savedCameraOf(view));
      } finally {
        restoring = false;
      }
      set({ selected: id });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      disposed = true;
      offCamera();
      listeners.clear();
    },
  };
}
