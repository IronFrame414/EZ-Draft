// EZD-1106 (11 rule 7; EZD-020 import boundaries): the 3D module's parts the Render setup uses (Model view's pointer
// surface, the camera as a saved view keeps it and its mode line), reached by import() as every lazy module is. The
// scene they act on is the scene-3d feature's, so the module is already in whenever there is a scene to use. With the
// 3D screen's own messages, as the 3D tab loads it (editor/features/scene-3d.tsx).
import { useLazy } from '../../editor/shared/lazy-part';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';

export const scene3dParts = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/scene-3d-layers.messages'),
    import('../scene-3d'),
  ),
);

export type Scene3dParts = Pick<
  Awaited<ReturnType<typeof scene3dParts.load>>,
  // EZD-1118: and what Render A/B/C and the iPad Fast render button ask of the setup.
  'Navigation3d' | 'modeLineOf' | 'viewCameraOf' | 'RAIL_3D_TOOLS' | 'renderRequest'
>;

/** The parts once loaded (asked for only while there is a scene). */
export function useScene3dParts(wanted: boolean): Scene3dParts | undefined {
  return useLazy(scene3dParts, wanted);
}
