// EZD-1005: the messages of the lazy screen "scene-3d-layers" (server/messages/screen-prefixes.ts): the 3D Layers rows,
// loaded with the 3D scene. The app build replaces this file with the slice itself
// (app/tools/screen-messages-loader.cjs); this source is what tests run.
import { screenSlice } from '../../../server/messages/screen-messages';

export default screenSlice('scene-3d-layers');
