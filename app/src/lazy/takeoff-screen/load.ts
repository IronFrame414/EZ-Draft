// EZD-1613 (CLAUDE.md rule 11; EZD-1995): the Takeoff screen's loader, so the editor's first load names one small
// chunk for it, not the screen's code, its CSS and its messages. This file loads both of those (with its messages, as
// every lazy screen does) when the Takeoff tab first opens: one more short fetch then, none on the editor's first load.
import { withScreenMessages } from '../../lib/messages/screen-messages';

export const loadTakeoffScreen = () =>
  withScreenMessages(import('../../lib/messages/screens/takeoff-screen.messages'), import('./index'));
