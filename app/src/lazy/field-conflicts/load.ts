// EZD-1414 (CLAUDE.md rule 11; EZD-1995): the Field conflicts list's loader, so the editor's first load names one small
// chunk for it, not the list's code, its CSS and its messages. They load when the list first opens.
import { withScreenMessages } from '../../lib/messages/screen-messages';

export const loadFieldConflictsScreen = () =>
  withScreenMessages(
    import('../../lib/messages/screens/field-conflicts.messages'),
    import('../../editor/field-conflicts/index'),
  );
