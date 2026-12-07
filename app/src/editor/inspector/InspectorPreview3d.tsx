'use client';
// EZD-1017 (S03 "Live 3D preview | Inspector | Small live 3D of the selection", "Open 3D | Live 3D preview | Opens the
// 3D tab focused on the selection"; board S03Plan; vault/build/assumptions/EZD-1017.md Settled "Which inspectors show
// the preview", "Shared renderer while on Plan"): the inspector's 3D preview box. Once the lazy scene-3d module is in
// (`previewLink`), the first box asks for the scene; the still the preview draws 300 ms after the selection settles is
// put on a 2D canvas once. The box stays hidden until a still is drawn (so a selection with no 3D geometry never shows
// it), and a new selection keeps the last still until its own is drawn. The still, the box's state and its hiding are
// written to the DOM straight from the preview, so a draw makes no React commit (11 rule 4: hover and idle make none).
import { useEffect, useRef, useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import { previewLink, type InspectorPreview, type PreviewState } from './preview-3d';
import styles from './InspectorPreview3d.module.css';

// The box's attributes and still for a preview state (`draws`: the preview's count so far).
export function paintPreview(
  box: HTMLElement,
  still: HTMLCanvasElement,
  state: PreviewState,
  draws: number,
): void {
  const image = state.image;
  box.hidden = image === null;
  box.dataset.state = image === null ? 'waiting' : 'drawn';
  box.dataset.draws = String(draws);
  still.hidden = image === null;
  if (image === null) return;
  still.width = image.width;
  still.height = image.height;
  still.getContext('2d')?.putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
}

export function InspectorPreview3d({ ids }: { ids: readonly string[] }): ReactElement | null {
  const source = useSyncExternalStore(previewLink.subscribe, previewLink.get, previewLink.get);
  const preview: InspectorPreview | null = source?.preview ?? null;
  const key = ids.join(' ');
  const some = ids.length > 0;
  const box = useRef<HTMLDivElement>(null);
  const still = useRef<HTMLCanvasElement>(null);
  // The first preview makes the 3D scene (once; later previews find it made).
  useEffect(() => {
    if (some && source !== null && source.preview === null) source.want();
  }, [some, source]);
  useEffect(() => {
    if (preview === null) return;
    preview.setIds(key === '' ? [] : key.split(' '));
  }, [preview, key]);
  useEffect(() => {
    if (preview === null) return;
    const paint = () => {
      if (box.current !== null && still.current !== null)
        paintPreview(box.current, still.current, preview.state(), preview.draws());
    };
    paint();
    const off = preview.subscribe(paint);
    return () => {
      off();
      preview.setIds([]);
    };
  }, [preview]);
  const t = useT();
  if (source === null || !some) return null;
  const state = preview?.state() ?? { image: null, geometry: null };
  return (
    <div
      ref={box}
      className={styles.box}
      data-testid="inspector-preview-3d"
      data-state={state.image === null ? 'waiting' : 'drawn'}
      data-draws={preview?.draws() ?? 0}
      hidden={state.image === null}
    >
      <canvas
        ref={still}
        className={styles.still}
        data-testid="inspector-preview-3d-still"
        aria-hidden="true"
        hidden={state.image === null}
      />
      <button
        type="button"
        className={styles.open}
        data-testid="inspector-open-3d"
        aria-label={t('office.scene3d.open_3d')}
        title={t('office.scene3d.open_3d')}
        onClick={() => source.open(ids)}
      >
        <Icon name="open_in_full" size={18} />
      </button>
    </div>
  );
}
