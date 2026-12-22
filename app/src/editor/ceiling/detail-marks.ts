// EZD-229, EZD-507, EZD-603, EZD-731 (see lazy/room-fields/details-drawing.ts for their sources): the plan marks of
// the existing details and the ceiling and wall devices. Moved here by EZD-708a (11 rule 7, EZD-020 import
// boundaries) so the RCP sheet's lazy module (lazy/rcp-sheet) draws the same marks on A6.0 without loading the
// room-fields module; details-drawing.ts re-exports everything here. Pure.
import {
  DRAWING_FONTS,
  fixtureOutline,
  measureTextPt,
  type DrawingItem,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import { deviceMountHeight, devicePlanPoint } from '@ezdraft/geometry/electrical';
import { heightNoteText } from '../electrical/height-note';
import { evChargerBox, EV_TEXT } from '../electrical/ev-charger';
import { panelMarkOutline } from '../electrical/panel-place';
import { PT_TO_MODEL_IN } from '../plan/glyph-atlas';

// The radius of a detector's circle in model inches (vault/build/assumptions.md EZD-229).
export const DETECTOR_RADIUS_IN = 4;

// The letters inside a detector's circle.
// EZD-507 (vault/build/assumptions.md EZD-507): and inside a speaker's, camera's or Wi-Fi AP's. The smoke detector
// is lettered "SD" as on board S05Ceiling (it was "S" while EZD-229's boards were waived).
export const DETECTOR_TEXT = {
  smoke_detector: 'SD',
  co_detector: 'CO',
  smoke_co_detector: 'S/CO',
  speaker: 'SPK',
  camera: 'CAM',
  wifi_ap: 'WAP',
  // EZD-602 (vault/build/assumptions.md EZD-602): the toolbar's other devices, lettered the same way; a duplex
  // receptacle draws as its circle with two parallel lines instead.
  receptacle_240v: '240',
  switch_single: 'S',
  switch_3way: 'S3',
  switch_dimmer: 'SDM',
  data: 'D',
  tv: 'TV',
  doorbell: 'DB',
} as const;

// EZD-507 (board S05Ceiling cans and fan; vault/build/assumptions.md EZD-507): a recessed light is a plain circle of
// the detector's radius; a ceiling fan is a circle of this radius with three blades from its centre.
export const FAN_RADIUS_IN = 12;
const FAN_BLADE_DEG = [90, 210, 330] as const;

// EZD-731 (AC-EZD-731-1; vault/build/assumptions.md EZD-731): the letters inside a piece of mechanical equipment's
// outline.
// EZD-512 (vault/build/assumptions/EZD-512.md): an exhaust fan draws as the equipment do, its outline with EF.
// EZD-655 (Q-0789; phase-57 EZD-655; vault/build/assumptions/EZD-655.md Settled wording row "plan letters FURN, OF, B,
// WF, UGH, UH, IR, STOVE, FS, SH, GEN"): the fuel-burning appliances, heaters and the standby generator the same way;
// both wall furnaces read WF (eleven letters for twelve kinds, Open row).
export const EQUIPMENT_TEXT = {
  air_handler: 'AH',
  condenser: 'CU',
  exhaust_fan: 'EF',
  gas_furnace: 'FURN',
  oil_furnace: 'OF',
  boiler: 'B',
  gas_wall_furnace: 'WF',
  oil_wall_furnace: 'WF',
  unvented_gas_heater: 'UGH',
  gas_unit_heater: 'UH',
  infrared_heater: 'IR',
  solid_fuel_stove: 'STOVE',
  fireplace_stove: 'FS',
  sauna_heater: 'SH',
  generator: 'GEN',
} as const;
type EquipmentKind = keyof typeof EQUIPMENT_TEXT;
const isEquipmentKind = (kind: string): kind is EquipmentKind =>
  Object.hasOwn(EQUIPMENT_TEXT, kind);

// EZD-655 (phase-57 EZD-655 "vent terminal a 4 in. circle on the wall"; vault/build/assumptions/EZD-655.md): the vent
// terminal's circle, 4 in. across, in model inches.
export const VENT_TERMINAL_RADIUS_IN = 2;

// EZD-229 (Q-0704 03-data-model row 2; vault/build/assumptions.md EZD-229): the plan marks of the existing details, in
// their status layer. A supply register is its outline with both diagonals, a return its outline with one; an attic
// hatch is a hidden outline with both diagonals (it is overhead); a detector is a circle with its letters; a soffit is
// its hidden outline; a chase is its outline.
// EZD-731: an air handler or a condenser is its outline with its letters at the centre.
// EZD-655: so is a fuel-burning appliance, heater or generator, with its vent terminal's circle when placed.
// EZD-507: an access panel draws as the attic hatch; a recessed light is a plain circle; a ceiling fan is its circle
// with three blades; a speaker, camera or Wi-Fi AP is a circle with its letters, as a detector.
// EZD-603 (S06 "Device height note toggle ... Shows a height note (e.g. "MW +66"") on the plan for that device";
// AC-EZD-603-1; board S06Electrical "W +66"" beside the device; vault/build/assumptions.md EZD-603): a device whose
// note is on, with a height, gets its note as text to the right of its symbol, on the device's own layer and id.
// `heightNotes` false (the left panel's Height notes Off) draws none.
// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Panel position"; Q-0705 standard drafting marks): a panel placed
// on a wall draws as the panelboard mark, its rectangle in the wall behind the face it faces with one diagonal. A panel
// on no wall draws nothing.
export const HEIGHT_NOTE_GAP_IN = 2;
// EZD-668 (phase-58 EZD-668 "Plan symbol: a 6 in. by 4 in. box with one diagonal and the tag DS (standard drafting
// mark), in the drawing list on its status layer"; vault/build/assumptions/EZD-668.md Settled "Disconnect symbol": "A 6
// in. by 4 in. box with one diagonal and DS beside it, drawn at the device point; no line to the served object"): the
// box is centred on the point, 6 in. along x and 4 in. along y; DS sits to its right, its height note after DS.
export const DISCONNECT_BOX_IN = { width: 6, depth: 4 } as const;
export const DISCONNECT_TEXT = 'DS';
// EZD-671 (phase-58 EZD-671 "Plan symbol: a 12 in. by 6 in. box with EV (standard drafting mark), in the drawing list on
// its status layer"; vault/build/assumptions/EZD-671.md Settled "EV charger symbol"): an EV charger's box on its wall
// face (electrical/ev-charger.ts evChargerBox) with EV at its centre; its height note to the right of the box.
export function existingDetailItems(
  objects: readonly ModelObject[],
  textPt: number,
  opts: { heightNotes?: boolean } = {},
): DrawingItem[] {
  const out: DrawingItem[] = [];
  const font = DRAWING_FONTS['dm-mono-400'];
  for (const o of objects) {
    if (o.type === 'panel') {
      const ring = panelMarkOutline(objects, o);
      if (ring === null) continue;
      const base = { layer: o.data.status, objectId: o.id } as const;
      for (let i = 0; i < 4; i++)
        out.push({ ...base, kind: 'line', role: 'beyond', from: ring[i]!, to: ring[(i + 1) % 4]! });
      out.push({ ...base, kind: 'line', role: 'beyond', from: ring[0]!, to: ring[2]! });
      continue;
    }
    if (
      o.type !== 'hvac' &&
      o.type !== 'access' &&
      o.type !== 'device' &&
      o.type !== 'soffit' &&
      o.type !== 'chase'
    )
      continue;
    const base = { layer: o.data.status, objectId: o.id } as const;
    const line = (role: 'beyond' | 'hidden', from: Point, to: Point): DrawingItem => ({
      ...base,
      kind: 'line',
      role,
      from,
      to,
    });
    const ringItems = (ring: readonly Point[], role: 'beyond' | 'hidden') => {
      for (let i = 0; i < ring.length; i++)
        out.push(line(role, ring[i]!, ring[(i + 1) % ring.length]!));
    };
    if (o.type === 'hvac' && isEquipmentKind(o.data.attributes.kind)) {
      ringItems(fixtureOutline(o.data), 'beyond');
      const text = EQUIPMENT_TEXT[o.data.attributes.kind];
      out.push({
        ...base,
        kind: 'text',
        text,
        font: 'dm-mono-400',
        sizePt: textPt,
        widthPt: measureTextPt(font, text, textPt),
        at: { x: o.data.geometry.center.x, y: o.data.geometry.center.y },
        rotationDeg: 0,
        align: 'center',
      });
      // EZD-655: its vent terminal, when placed, a 4 in. circle at its point on the wall.
      const vent = o.data.attributes.ventTerminal;
      if (vent !== undefined && vent !== null)
        out.push({
          ...base,
          kind: 'arc',
          role: 'beyond',
          center: { x: vent.point.x, y: vent.point.y },
          radius: VENT_TERMINAL_RADIUS_IN,
          startAngle: 0,
          endAngle: 360,
        });
    } else if (o.type === 'hvac' || o.type === 'access') {
      const ring = fixtureOutline(o.data);
      const role = o.type === 'access' ? 'hidden' : 'beyond';
      ringItems(ring, role);
      out.push(line(role, ring[0], ring[2]));
      if (o.type === 'access' || o.data.attributes.kind === 'supply')
        out.push(line(role, ring[1], ring[3]));
    } else if (o.type === 'device') {
      // EZD-3013: the device's plan point, worked out from its host; a device with none is not drawn.
      const center = devicePlanPoint(o, objects);
      if (center === null) continue;
      const kind = o.data.attributes.kind;
      // EZD-3013: the note's height is the device's mount height (a wall or run-side host's height).
      const note =
        opts.heightNotes === false
          ? null
          : heightNoteText({ ...o.data.attributes, height: deviceMountHeight(o) });
      // EZD-671: an EV charger's box with EV at its centre, and its height note right of the box.
      if (kind === 'ev_charger') {
        const box = evChargerBox(objects, o);
        if (box === null) continue;
        ringItems(box.ring, 'beyond');
        out.push({
          ...base,
          kind: 'text',
          text: EV_TEXT,
          font: 'dm-mono-400',
          sizePt: textPt,
          widthPt: measureTextPt(font, EV_TEXT, textPt),
          at: box.center,
          rotationDeg: 0,
          align: 'center',
        });
        if (note !== null) {
          const widthPt = measureTextPt(font, note, textPt);
          const right = Math.max(...box.ring.map((q) => q.x));
          out.push({
            ...base,
            kind: 'text',
            text: note,
            font: 'dm-mono-400',
            sizePt: textPt,
            widthPt,
            at: { x: right + HEIGHT_NOTE_GAP_IN + (widthPt * PT_TO_MODEL_IN) / 2, y: box.center.y },
            rotationDeg: 0,
            align: 'center',
          });
        }
        continue;
      }
      // EZD-668: a disconnect's box with one diagonal and DS beside it.
      let dsEnd = 0;
      if (kind === 'disconnect') {
        const hw = DISCONNECT_BOX_IN.width / 2;
        const hd = DISCONNECT_BOX_IN.depth / 2;
        const ring = [
          { x: center.x - hw, y: center.y - hd },
          { x: center.x + hw, y: center.y - hd },
          { x: center.x + hw, y: center.y + hd },
          { x: center.x - hw, y: center.y + hd },
        ] as const;
        ringItems(ring, 'beyond');
        out.push(line('beyond', ring[0], ring[2]));
        const widthPt = measureTextPt(font, DISCONNECT_TEXT, textPt);
        const widthIn = widthPt * PT_TO_MODEL_IN;
        out.push({
          ...base,
          kind: 'text',
          text: DISCONNECT_TEXT,
          font: 'dm-mono-400',
          sizePt: textPt,
          widthPt,
          at: { x: center.x + hw + HEIGHT_NOTE_GAP_IN + widthIn / 2, y: center.y },
          rotationDeg: 0,
          align: 'center',
        });
        dsEnd = hw + HEIGHT_NOTE_GAP_IN + widthIn;
      }
      if (note !== null) {
        const widthPt = measureTextPt(font, note, textPt);
        const r =
          kind === 'disconnect'
            ? dsEnd
            : kind === 'ceiling_fan'
              ? FAN_RADIUS_IN
              : DETECTOR_RADIUS_IN;
        out.push({
          ...base,
          kind: 'text',
          text: note,
          font: 'dm-mono-400',
          sizePt: textPt,
          widthPt,
          at: {
            x: center.x + r + HEIGHT_NOTE_GAP_IN + (widthPt * PT_TO_MODEL_IN) / 2,
            y: center.y,
          },
          rotationDeg: 0,
          align: 'center',
        });
      }
      if (kind === 'disconnect') continue;
      const circle = (radius: number): DrawingItem => ({
        ...base,
        kind: 'arc',
        role: 'beyond',
        center,
        radius,
        startAngle: 0,
        endAngle: 360,
      });
      // EZD-3009 (assumptions EZD-3009 "Plan marks"): the sconce, pendant and ice maker box draw as a plain circle, as
      // the recessed light does, until their own symbols are ticketed.
      if (
        kind === 'recessed_light' ||
        kind === 'wall_sconce' ||
        kind === 'pendant' ||
        kind === 'ice_maker_box'
      ) {
        out.push(circle(DETECTOR_RADIUS_IN));
        continue;
      }
      if (kind === 'ceiling_fan') {
        out.push(circle(FAN_RADIUS_IN));
        for (const deg of FAN_BLADE_DEG) {
          const r = (deg * Math.PI) / 180;
          const tip = {
            x: center.x + FAN_RADIUS_IN * Math.cos(r),
            y: center.y + FAN_RADIUS_IN * Math.sin(r),
          };
          out.push(line('beyond', center, tip));
        }
        continue;
      }
      // EZD-3009: the GFCI, dedicated and floor receptacles draw the duplex symbol for now.
      if (
        kind === 'receptacle_duplex' ||
        kind === 'receptacle_gfci' ||
        kind === 'receptacle_dedicated' ||
        kind === 'receptacle_floor'
      ) {
        // EZD-602: the duplex receptacle symbol, a circle crossed by two parallel lines a third of its radius apart.
        out.push(circle(DETECTOR_RADIUS_IN));
        const r = DETECTOR_RADIUS_IN * 1.5;
        const g = DETECTOR_RADIUS_IN / 3;
        for (const dx of [-g, g])
          out.push(
            line(
              'beyond',
              { x: center.x + dx, y: center.y - r },
              { x: center.x + dx, y: center.y + r },
            ),
          );
        continue;
      }
      const text = DETECTOR_TEXT[kind];
      const sizePt = textPt;
      out.push(circle(DETECTOR_RADIUS_IN));
      out.push({
        ...base,
        kind: 'text',
        text,
        font: 'dm-mono-400',
        sizePt,
        widthPt: measureTextPt(font, text, sizePt),
        at: { x: center.x, y: center.y },
        rotationDeg: 0,
        align: 'center',
      });
    } else if (o.type === 'soffit') {
      ringItems(o.data.geometry.boundary, 'hidden');
    } else {
      ringItems(o.data.geometry.boundary, 'beyond');
    }
  }
  return out;
}
