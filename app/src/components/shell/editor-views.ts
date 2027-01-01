// The one editor view type (vault/plans/EZD-011b.md Step 1; 04 Header card).
// EZD-3068 (2.5D build spec "UI requirements > Screen layout": "view tabs (Plan, Elevation, 3D, Sheets, Render,
// Takeoff)"; AC-EZD-3068-1): the six header tabs in the spec's order. The header lists them in this order.
import type { MessageKey } from '../../server/messages/catalog';

export const EDITOR_VIEWS = ['plan', 'elevation', '3d', 'sheets', 'render', 'takeoff'] as const;

export type EditorView = (typeof EDITOR_VIEWS)[number];

export const VIEW_LABEL_KEYS: Record<EditorView, MessageKey> = {
  plan: 'office.header.view.plan',
  elevation: 'office.header.view.elevation',
  '3d': 'office.header.view.3d',
  sheets: 'office.header.view.sheets',
  render: 'office.header.view.render',
  takeoff: 'office.header.view.takeoff',
};
