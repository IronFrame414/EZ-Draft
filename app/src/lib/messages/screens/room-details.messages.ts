// EZD-2065: the messages of the lazy screen "room-details" (server/messages/screen-prefixes.ts), loaded with the
// room fields next to room-fields.messages.ts. The app build replaces this file with the slice itself
// (app/tools/screen-messages-loader.cjs), so the whole catalog never reaches the browser; this source is what tests
// run.
import { screenSlice } from '../../../server/messages/screen-messages';

export default screenSlice('room-details');
