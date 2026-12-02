// EZD-801 (S10 Decision 7 "Tool bar order: Line, Polyline, Rectangle, Circle, Arc, Pen, Hatch, Text, Keynote, Leader,
// Dimension, Break"; S10 Controls Tool rows): the detail canvas's floating tool bar, in order. The tools draw from
// EZD-802 on; each later ticket gives its entry its behaviour here. Pure; no React.
import type { MessageKey } from '../../server/messages/catalog';

export type DetailToolId =
  | 'line'
  | 'polyline'
  | 'rectangle'
  | 'circle'
  | 'arc'
  | 'pen'
  | 'hatch'
  | 'text'
  | 'keynote'
  | 'leader'
  | 'dimension'
  | 'break';

export const DETAIL_TOOLS: readonly { id: DetailToolId; label: MessageKey }[] = (
  [
    'line',
    'polyline',
    'rectangle',
    'circle',
    'arc',
    'pen',
    'hatch',
    'text',
    'keynote',
    'leader',
    'dimension',
    'break',
  ] as const
).map((id) => ({ id, label: `office.detail.tool.${id}` as MessageKey }));
