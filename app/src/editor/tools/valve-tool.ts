// EZD-662 (Q-0789; phase-57 EZD-662 "A Valves section in the Fixtures panel ... a point object on the Plumbing layer,
// with serves (potable, irrigation) for backflow devices"; vault/build/assumptions/EZD-662.md): the change one click
// places for a valve choice: a valve of the chosen kind on the clicked point, with the View's status (EZD-214). A
// backflow kind takes the serves the panel shows (Potable to start); every other kind stores none. Pure.
import {
  CURRENT_SCHEMA_VERSION,
  isBackflowValveKind,
  parseStoredObject,
  type ObjectStatus,
  type Point,
  type ValveKind,
  type ValveServes,
} from '@ezdraft/geometry';
import type { Change } from '../model/patches';

export type ValveChoice = { type: 'valve'; kind: ValveKind; serves: ValveServes | null };

// A backflow device starts serving potable water (vault/build/assumptions/EZD-662.md).
export const VALVE_SERVES_START: ValveServes = 'potable';

/** The serves a kind keeps: a backflow kind its own (Potable when it had none), every other kind none. */
export function servesFor(kind: ValveKind, serves: ValveServes | null): ValveServes | null {
  return isBackflowValveKind(kind) ? (serves ?? VALVE_SERVES_START) : null;
}

export function valveChoice(kind: ValveKind, serves: ValveServes | null = null): ValveChoice {
  return { type: 'valve', kind, serves: servesFor(kind, serves) };
}

export function placeValve(
  choice: ValveChoice,
  at: Point,
  ctx: { level: string; newId: () => string; status: ObjectStatus },
): Change | null {
  const id = ctx.newId();
  const data = {
    geometry: { point: { x: at.x, y: at.y } },
    status: ctx.status,
    level: ctx.level,
    attributes: { kind: choice.kind, serves: servesFor(choice.kind, choice.serves) },
  };
  const parsed = parseStoredObject({ id, type: 'valve', schema_version: CURRENT_SCHEMA_VERSION, data });
  if (!parsed.ok) return null;
  return {
    id,
    value: {
      type: 'valve',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data as unknown as Record<string, unknown>,
    },
  };
}
