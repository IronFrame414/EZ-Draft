// EZD-1017 (S03 "Live 3D preview | Inspector | Small live 3D of the selection", "Open 3D | Live 3D preview | Opens the 3D
// tab focused on the selection"; vault/build/assumptions/EZD-1017.md Settled rows): what the inspector's 3D preview
// reads. The preview itself (lazy/scene-3d/preview.ts) draws the selection once, 300 ms after the last change, through
// the shared renderer's offscreen draw and hands over finished pixel rows. Only lazy code imports this file (the
// inspectors, the edit menu, the lazy scene-3d module), so the editor's first download does not grow (11 rule 7,
// Budgets: the editor route's 500,000 bytes).
import { createValueStore, type ValueStore } from '../shared/value-store';

/** Image rows top first, sRGB, as a 2D canvas's putImageData takes them. */
export type PreviewImage = {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
};

/**
 * `geometry`: null until the selection has been looked at (the 300 ms have not passed yet), then whether any selected
 * object has a 3D mesh. `image`: the last drawn still, null before the first draw or when there is no geometry.
 */
export type PreviewState = {
  readonly image: PreviewImage | null;
  readonly geometry: boolean | null;
};

export type InspectorPreview = {
  /** The selection to show; each change (and each change of a selected object) draws once after it settles. */
  setIds(ids: readonly string[]): void;
  state(): PreviewState;
  subscribe(listener: () => void): () => void;
  /** How many stills were drawn (dev hook and tests). */
  draws(): number;
  /** Puts the 3D camera on the selection, as the preview frames it (Open 3D). */
  focus(ids: readonly string[]): void;
  dispose(): void;
};

/**
 * What the lazy scene-3d module gives the inspectors once it is in (lazy/scene-3d/index.ts `attach`). `preview` is
 * null until the scene is made; `want` asks for it (the first preview makes the scene); `open` opens the 3D tab with
 * the camera on the ids.
 */
export type InspectorPreviewSource = {
  readonly preview: InspectorPreview | null;
  want(): void;
  open(ids: readonly string[]): void;
};

// The one link for the open editor: set by `attach` while the scene-3d module is attached, null otherwise.
export const previewLink: ValueStore<InspectorPreviewSource | null> =
  createValueStore<InspectorPreviewSource | null>(null);

/** EZD-1017: the wait after the last change before the preview draws (Settled "Shared renderer while on Plan"). */
export const PREVIEW_SETTLE_MS = 300;
