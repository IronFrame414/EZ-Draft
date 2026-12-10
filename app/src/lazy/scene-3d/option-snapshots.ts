// EZD-1206 (S07 Controls "Send options to client | ... 3D layout snapshot per option"; vault/build/assumptions/
// EZD-1206.md Settled "The 3D layout snapshot per option"): the option pictures a send carries, drawn in the browser.
// - `captureOptionShots`: opens the group, shows each of its options in turn (the scene follows the option view's model
//   at once, so the next frame is that option's) and reads the frame, then puts the group and option shown before back.
//   From the current 3D camera, or ('home') from the 3D Home view (EZD-1001a), the camera put back afterwards.
// - `longEdge`: the size of a picture scaled to a long edge (1600 px, the 400 px thumb).
// Each frame becomes a 1600 px long-edge JPEG and a 400 px thumb, with the option card's spec line.
import { OPTION_SNAPSHOT_FULL, OPTION_SNAPSHOT_THUMB, type OptionShot } from '../../lib/sends/composer';
import type { OptionView } from './option-view';
import type { DesignOption, OptionGroup } from './options';
import { savedCameraOf, viewCameraOf } from './saved-views';
import type { Scene3d } from './scene';

/** The width and height of a `width` x `height` picture scaled so its long edge is `edge`. */
export function longEdge(width: number, height: number, edge: number): { width: number; height: number } {
  if (width >= height) return { width: edge, height: Math.max(1, Math.round((height / width) * edge)) };
  return { width: Math.max(1, Math.round((width / height) * edge)), height: edge };
}

/** The frame as a JPEG scaled to the long edge. */
export async function frameJpeg(frame: ImageData, edge: number): Promise<Blob | null> {
  const src = document.createElement('canvas');
  src.width = frame.width;
  src.height = frame.height;
  src.getContext('2d')?.putImageData(frame, 0, 0);
  const size = longEdge(frame.width, frame.height, edge);
  const out = document.createElement('canvas');
  out.width = size.width;
  out.height = size.height;
  const g = out.getContext('2d');
  if (g === null) return null;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, size.width, size.height);
  return new Promise<Blob | null>((done) => out.toBlob(done, 'image/jpeg', 0.85));
}

async function readFrame(scene: Pick<Scene3d, 'afterFrame'>): Promise<ImageData> {
  return scene.afterFrame((gl) => {
    const src = gl.domElement;
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const g = c.getContext('2d');
    if (g === null) throw new Error('scene_3d.option_shot_2d');
    g.drawImage(src, 0, 0);
    return g.getImageData(0, 0, c.width, c.height);
  });
}

export type ShotDeps = {
  readonly scene: Pick<Scene3d, 'afterFrame' | 'navigation'>;
  readonly view: Pick<OptionView, 'getChoice' | 'select' | 'openGroup'>;
  /** The card's spec line of an option (Options3d's words), null for none. */
  readonly specOf: (group: OptionGroup, option: DesignOption) => string | null;
  /** The frame read and the JPEG making; the tests' stand-ins for the canvas. */
  readonly frame?: (scene: Pick<Scene3d, 'afterFrame'>) => Promise<ImageData>;
  readonly jpeg?: (frame: ImageData, edge: number) => Promise<Blob | null>;
};

/** Every option of the group drawn, in label order; null when the group is not in the model or a picture fails. */
export async function captureOptionShots(
  d: ShotDeps,
  groupId: string,
  from: 'current' | 'home',
): Promise<OptionShot[] | null> {
  const before = d.view.getChoice();
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const group = before.groups.find((g) => same(g.id, groupId));
  if (group === undefined) return null;
  const frame = d.frame ?? readFrame;
  const jpeg = d.jpeg ?? frameJpeg;
  const nav = d.scene.navigation;
  const camera = from === 'home' ? savedCameraOf(viewCameraOf(nav.state())) : null;
  const out: OptionShot[] = [];
  try {
    if (!before.group || !same(before.group.id, group.id)) d.view.openGroup(group.id);
    if (camera !== null) nav.home();
    for (const o of group.options) {
      d.view.select(o.id);
      const image = await frame(d.scene);
      const [full, thumb] = await Promise.all([jpeg(image, OPTION_SNAPSHOT_FULL), jpeg(image, OPTION_SNAPSHOT_THUMB)]);
      if (full === null || thumb === null) return null;
      out.push({ label: o.data.label, full, thumb, spec: d.specOf(group, o) });
    }
    return out;
  } catch {
    return null;
  } finally {
    if (camera !== null) nav.restore(camera);
    if (before.group !== null && !same(before.group.id, group.id)) d.view.openGroup(before.group.id);
    if (before.option !== null) d.view.select(before.option.id);
  }
}
