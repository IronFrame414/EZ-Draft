// EZD-1106: the messages of the lazy screen "render-setup" (server/messages/screen-prefixes.ts): the Render tab's
// setup, loaded with it. The app build replaces this file with the slice itself
// (app/tools/screen-messages-loader.cjs); this source is what tests run.
import { screenSlice } from '../../../server/messages/screen-messages';

export default screenSlice('render-setup');
