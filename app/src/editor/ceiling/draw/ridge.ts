// EZD-502 (S05 Data shown "ridge line and direction"; board S05Ceiling "RIDGE 13' 0""; AC-EZD-502-1): each shown
// room's ridge line, dashed, with its height label. Moved from rcp-list.ts (EZD-1917).
import {
  DRAWING_FONTS,
  formatLength,
  measureTextPt,
  type DrawingItem,
  type Point,
} from '@ezdraft/geometry';
import { PLAN_DIMENSION_TEXT_PT } from '../../plan/batches';
import { dashes } from './parts/shared';
import type { CeilingDrawer } from './types';

type Ridge = { start: Point; end: Point; height: number };

function ridgeOf(data: unknown): Ridge | null {
  const ceiling = (data as { attributes?: { ceiling?: { ridge?: Ridge | null } | null } })
    ?.attributes?.ceiling;
  return ceiling?.ridge ?? null;
}

function ridgeItems(roomId: string, ridge: Ridge): DrawingItem[] {
  const base = { layer: 'rooms' as const, objectId: roomId };
  const items: DrawingItem[] = dashes(ridge.start, ridge.end).map(([from, to]) => ({
    ...base,
    kind: 'line',
    role: 'hidden',
    from,
    to,
  }));
  const text = `RIDGE ${formatLength(ridge.height, 16)}`;
  let rotationDeg =
    (Math.atan2(ridge.end.y - ridge.start.y, ridge.end.x - ridge.start.x) * 180) / Math.PI;
  if (rotationDeg <= -90) rotationDeg += 180;
  else if (rotationDeg > 90) rotationDeg -= 180;
  items.push({
    ...base,
    kind: 'text',
    text,
    font: 'dm-mono-400',
    sizePt: PLAN_DIMENSION_TEXT_PT,
    widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], text, PLAN_DIMENSION_TEXT_PT),
    at: { x: (ridge.start.x + ridge.end.x) / 2, y: (ridge.start.y + ridge.end.y) / 2 },
    rotationDeg,
    align: 'center',
  });
  return items;
}

export const drawer: CeilingDrawer = {
  id: 'ridge',
  order: 100,
  draw: ({ objects, rooms }) => {
    const items: DrawingItem[] = [];
    for (const [id, v] of objects) {
      if (v.type !== 'room' || !rooms.has(id.toLowerCase())) continue;
      const ridge = ridgeOf(v.data);
      if (ridge !== null) items.push(...ridgeItems(id, ridge));
    }
    return items;
  },
};
