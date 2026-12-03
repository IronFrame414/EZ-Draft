// EZD-729: the lazy `room-fields` module, loaded when the Rooms tab is first opened (LeftPanel.tsx).
// EZD-229 (11 Budgets; EZD-120c B11): one handle, shared with the plan controller, which loads the same module for the
// plan marks of the existing details and floor transitions, so the editor's first download holds one loader, not two.
// EZD-620: with the room Code section's messages (screens/room-fields.messages.ts), kept out of the editor page.
// EZD-2065: and the room fields' own words (screens/room-details.messages.ts), also kept out of the editor page.
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';

export const roomFieldsModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/room-details.messages'),
    withScreenMessages(import('../../lib/messages/screens/room-fields.messages'), import('../../lazy/room-fields')),
  ),
);
