// EZD-2155 (AC-EZD-2155-1 "dragging a library row ... onto a wall on the canvas"; AC-EZD-2155-2 "With a wall
// selected"): what the empty cabinet screen reads from the plan under it. Expected values by hand: the canvas region
// starts at client (300, 56), so the pointer at client (428, 440) is the plan's screen point (128, 384).
import { describe, expect, it } from 'vitest';
import { cabinetPlanTarget } from './cabinets';

type Controllers = Parameters<typeof cabinetPlanTarget>[0];

function fakes() {
  const asked: { x: number; y: number }[] = [];
  let ids: readonly string[] = [];
  const listeners = new Set<() => void>();
  const controllers = {
    plan: {
      handle: {
        screenToModel: (p: { x: number; y: number }) => {
          asked.push(p);
          return { x: p.x / 2, y: p.y / 2 };
        },
        getPixelsPerInch: () => 2,
      },
    },
    selection: {
      getUi: () => ({ ids, selectMore: false }),
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      select: (next: readonly string[]) => {
        ids = next;
        for (const l of listeners) l();
      },
    },
  } as unknown as Controllers;
  return { controllers, asked };
}

describe('EZD-2155 the plan under the empty cabinet screen', () => {
  it('reads a pointer position against the canvas region and gives the plan\'s model point', () => {
    const { controllers, asked } = fakes();
    const target = cabinetPlanTarget(controllers, () => ({ left: 300, top: 56 }));
    expect(target.pointAt(428, 440)).toEqual({ x: 64, y: 192 });
    expect(asked).toEqual([{ x: 128, y: 384 }]);
    expect(target.pixelsPerInch()).toBe(2);
  });

  it('gives no point while the canvas region is not there', () => {
    const { controllers, asked } = fakes();
    expect(cabinetPlanTarget(controllers, () => null).pointAt(428, 440)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('selects on the plan and tells its listeners; the ids keep their identity between changes', () => {
    const { controllers } = fakes();
    const target = cabinetPlanTarget(controllers, () => null);
    let told = 0;
    const stop = target.subscribe(() => (told += 1));
    expect(target.selectedIds()).toEqual([]);
    target.select(['w1']);
    expect(told).toBe(1);
    expect(target.selectedIds()).toEqual(['w1']);
    expect(target.selectedIds()).toBe(target.selectedIds());
    stop();
    target.select([]);
    expect(told).toBe(1);
  });
});
