// EZD-619 (Q-0787; AC-EZD-619-1, -2; vault/build/assumptions/EZD-619.md Settled rows "Where the work-area plan
// prints" and "Test numbers"): what the cover sheet's work-area plan shows, in model inches (y up). Pure, no DOM.
// - The numbers are EZD-620's workArea() (the rooms holding a New or Demo wall, door or window, over every room on
//   every floor; whole square feet as the room labels show), so the cover prints the numbers the code check used.
// - One outline per floor that has rooms, floors by order then id (as the editor lists them); each room flagged when it
//   is in the work area, for the hatch.
// - No reconfigured room (no New or Demo wall, door or window): no work area, so no block (null).
// Sheet text, English only (S13 Decision 7), so these are sheet words, not catalog messages.
import { workArea, type ModelDocument, type Point, type WorkArea } from '@ezdraft/geometry';

export const WORK_AREA_WORDS = {
  title: 'Work area plan',
  nts: 'NTS',
  legend: 'Hatched: work area',
} as const;

export type WorkAreaRoom = { id: string; boundary: Point[]; work: boolean };
export type WorkAreaFloor = { id: string; name: string; rooms: WorkAreaRoom[] };
export type WorkAreaPlan = { note: string; level: WorkArea['level']; floors: WorkAreaFloor[] };

const sf = (n: number) => Math.round(n).toLocaleString('en-US');

// "Work area {a} SF of {b} SF ({p}%) · Alteration level {n}": SF whole, % to one decimal (Settled row 1).
export function workAreaNote(w: Pick<WorkArea, 'workAreaSqFt' | 'buildingAreaSqFt' | 'percent' | 'level'>): string {
  return `Work area ${sf(w.workAreaSqFt)} SF of ${sf(w.buildingAreaSqFt)} SF (${w.percent.toFixed(1)}%) · Alteration level ${w.level}`;
}

export function workAreaPlan(model: ModelDocument): WorkAreaPlan | null {
  const w = workArea(model);
  if (w.roomIds.length === 0) return null;
  const work = new Set(w.roomIds.map((id) => id.toLowerCase()));
  const floors = new Map<string, { name: string; order: number }>();
  for (const o of model.objects)
    if (o.type === 'floor') floors.set(o.id.toLowerCase(), { name: o.data.name, order: o.data.order });
  const byFloor = new Map<string, WorkAreaRoom[]>();
  for (const o of model.objects) {
    if (o.type !== 'room') continue;
    const level = o.data.level.toLowerCase();
    const list = byFloor.get(level) ?? [];
    list.push({
      id: o.id,
      boundary: o.data.geometry.boundary.map((p) => ({ x: p.x, y: p.y })),
      work: work.has(o.id.toLowerCase()),
    });
    byFloor.set(level, list);
  }
  const out: WorkAreaFloor[] = [...byFloor.entries()].map(([id, rooms]) => ({
    id,
    name: floors.get(id)?.name ?? '',
    rooms,
  }));
  const order = (id: string) => floors.get(id)?.order ?? Number.POSITIVE_INFINITY;
  out.sort((a, b) => order(a.id) - order(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { note: workAreaNote(w), level: w.level, floors: out };
}
