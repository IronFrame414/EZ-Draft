// EZD-1413 (CLAUDE.md rule 11; EZD-1995): the field measurements review's loader, so the editor's first load names one
// small chunk for it, not the screen's code, its CSS and its messages. They load when the screen first opens.
import { withScreenMessages } from '../../lib/messages/screen-messages';

export const loadFieldMeasurementsScreen = () =>
  withScreenMessages(
    import('../../lib/messages/screens/field-measurements.messages'),
    import('../../editor/field-measurements/index'),
  );
