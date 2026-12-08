// EZD-1013: the messages of the lazy screen "phone-3d" (server/messages/screen-prefixes.ts): the phone 3D viewer,
// loaded with it on the press of View in 3D. The app build replaces this file with the slice itself
// (app/tools/screen-messages-loader.cjs); this source is what tests run.
import { screenSlice } from '../../../server/messages/screen-messages';

export default screenSlice('phone-3d');
