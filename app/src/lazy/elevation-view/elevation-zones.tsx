// EZD-3132 (2.5D build spec "Selections and materials > Wall zones"; ticket spec_ref; AC-EZD-3132-1 to -4;
// vault/build/assumptions/EZD-3132.md): the zones of the shown wall face on the Elevation drawing, and the Zones
// tool's card.
// - ZoneLayer draws each band (EZD-3122) as a line across the face at its top, and each zone's label at its left:
//   its selection's name and its net area (faceZones) in square feet to one decimal. Area zones (EZD-3123) draw as
//   dashed outlines with their labels and take no handle. A press on a zone picks it (the canvas opens the Material
//   section for its slot). With the Zones tool on, a line takes a drag (the canvas moves it in 1" steps).
// - ZonesCard: Add band (a top typed in feet and inches; Enter or the button), and one row per line with its height,
//   Up 1", Down 1" and Delete buttons. Choosing a row lets the arrow keys and Delete act on that line.
// Nothing here writes the model: the canvas applies each edit (editor/elevation/zone-edit.ts) as one change.
import { formatLength, type ModelObject } from '@ezdraft/geometry';
import type { ElevationFace } from '@ezdraft/geometry/elevations';
import type { FaceZone } from '@ezdraft/geometry/walls';
import { useId, useState, type PointerEvent, type ReactElement } from 'react';
import type { BandLine } from '../../editor/elevation/zone-edit';
import { areaSlotKey, bandSlotKey } from '../../editor/elevation/zone-edit';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import styles from './ElevationView.module.css';

type Tr = ReturnType<typeof useT>;

/** A zone label's size: 8 pt at the drawing's 1/2" per point, as the dimensions' text is sized. */
const LABEL_IN = 4;
const LABEL_PAD_IN = 2;

/** A zone's area for its label: square feet to one decimal. */
export const zoneAreaText = (sqft: number): string => (Math.round(sqft * 10) / 10).toFixed(1);

/** A line's height for the card: feet and inches to the 1/16". */
export const bandHeightText = (inches: number): string => formatLength(inches, 16);

/**
 * The selection name a label shows: undefined while the names are not read (the label shows the area only), null for
 * a zone with no selection or one naming a selection that is gone (Neutral, as the Material section reads it).
 */
export type ZoneNameOf = (selectionId: string | null) => string | null | undefined;

/** A zone's label: "{name} · {area} SF", "Neutral · {area} SF", or "{area} SF" while names are not read. */
export function zoneLabel(t: Tr, zone: Pick<FaceZone, 'selectionId' | 'netAreaSqFt'>, nameOf: ZoneNameOf): string {
  const area = zoneAreaText(zone.netAreaSqFt);
  const name = nameOf(zone.selectionId);
  if (name === undefined && zone.selectionId !== null) return t('office.elevation_view.zones.area', { area });
  return t('office.elevation_view.zones.label', { name: name ?? t('office.elevation_view.zones.neutral'), area });
}

/** The Material section slot of a zone of `side`, or null for the one zone of a face with no bands (it has none). */
export function zoneSlotKey(zone: Pick<FaceZone, 'bandId' | 'areaId'>, side: 'left' | 'right'): string | null {
  if (zone.areaId !== null) return areaSlotKey(side, zone.areaId);
  if (zone.bandId !== null) return bandSlotKey(side, zone.bandId);
  return null;
}

/**
 * What a window key does to the chosen band line while the Zones tool is on for a member free to edit: ArrowUp and
 * ArrowDown move it 1", Delete (or Backspace, as on the Plan) removes it; null when the key is not the zone editor's
 * (a text field has the key, or Ctrl, Cmd or Alt is held; the arrows with no line chosen). Delete is the zone
 * editor's with no line chosen too (it then does nothing), so it never falls through to the editor's Delete and
 * removes the wall a zone press selected.
 */
export function zoneKeyAction(
  e: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'target' | 'ctrlKey' | 'metaKey' | 'altKey'>,
  editing: boolean,
  chosen: string | null,
): 'up' | 'down' | 'delete' | null {
  if (!editing || e.defaultPrevented || isTypingTarget(e.target)) return null;
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === 'Delete' || e.key === 'Backspace') return 'delete';
  if (chosen === null) return null;
  if (e.key === 'ArrowUp') return 'up';
  if (e.key === 'ArrowDown') return 'down';
  return null;
}

/** The model with the band `bandId` of the face topped at `top`, for a drag's preview. */
export function withBandTop(
  model: readonly ModelObject[],
  face: Pick<ElevationFace, 'wallId' | 'side'>,
  bandId: string,
  top: number,
): ModelObject[] {
  const id = face.wallId.toLowerCase();
  return model.map((o) => {
    if (o.type !== 'wall' || o.id.toLowerCase() !== id) return o;
    const faces = o.data.attributes.faces;
    if (faces === undefined) return o;
    const bands = faces[face.side].map((b) => (b.id === bandId ? { ...b, top } : b));
    return { ...o, data: { ...o.data, attributes: { ...o.data.attributes, faces: { ...faces, [face.side]: bands } } } };
  });
}

// An along-the-wall span as the viewer's x (EZD-3016: x = frame.offset + frame.along * offset).
function viewerSpan(face: Pick<ElevationFace, 'frame'>, lo: number, hi: number): { x0: number; x1: number } {
  const a = face.frame.offset + face.frame.along * lo;
  const b = face.frame.offset + face.frame.along * hi;
  return { x0: Math.min(a, b), x1: Math.max(a, b) };
}

function Label({ x, y, text }: { x: number; y: number; text: string }): ReactElement {
  return (
    <text
      className={styles.zoneText}
      x={x}
      y={-y}
      transform="scale(1 -1)"
      fontSize={LABEL_IN}
      dominantBaseline="hanging"
      data-testid="elevation-zone-label"
    >
      {text}
    </text>
  );
}

export type ZoneLayerProps = {
  /** The fills, outlines and labels (under the cabinets and devices, so a press on those is theirs), or the lines. */
  part: 'zones' | 'lines';
  face: Pick<ElevationFace, 'wallId' | 'side' | 'insideLength' | 'frame'>;
  zones: readonly FaceZone[];
  lines: readonly BandLine[];
  label: (zone: FaceZone) => string;
  /** The Zones tool is on for a member free to edit: lines take a drag. */
  editing: boolean;
  chosen: string | null;
  onPick?: (zone: FaceZone) => void;
  onLineDown?: (e: PointerEvent<SVGLineElement>, line: BandLine) => void;
};

/** The face's zones in the drawing's y-up group: band fills (for a pick), area outlines, lines and labels. */
export function ZoneLayer({
  part,
  face,
  zones,
  lines,
  label,
  editing,
  chosen,
  onPick,
  onLineDown,
}: ZoneLayerProps): ReactElement {
  const W = face.insideLength;
  const bands = zones.filter((z) => z.kind === 'band');
  const areas = zones.filter((z) => z.kind !== 'band');
  const pick = (zone: FaceZone) => (onPick === undefined ? undefined : () => onPick(zone));
  if (part === 'lines')
    return (
      <g data-testid="elevation-band-lines" data-editing={editing ? 'true' : undefined}>
        {lines.map((l) => (
          <g key={l.bandId} data-testid="elevation-band-line" data-band-id={l.bandId} data-top={l.top}>
            <line
              className={chosen === l.bandId ? `${styles.zoneLine} ${styles.zoneLineChosen}` : styles.zoneLine}
              x1={0}
              y1={l.top}
              x2={W}
              y2={l.top}
              vectorEffect="non-scaling-stroke"
            />
            {editing ? (
              <line
                className={styles.zoneLineHit}
                x1={0}
                y1={l.top}
                x2={W}
                y2={l.top}
                vectorEffect="non-scaling-stroke"
                data-testid="elevation-band-handle"
                onPointerDown={onLineDown === undefined ? undefined : (e) => onLineDown(e, l)}
              />
            ) : null}
          </g>
        ))}
      </g>
    );
  return (
    <g data-testid="elevation-zones">
      {bands.map((z) => (
        <g
          key={z.bandId ?? 'face'}
          data-testid="elevation-zone"
          data-kind="band"
          data-band-id={z.bandId ?? undefined}
          data-bottom={z.bottom}
          data-top={z.top}
          data-area={zoneAreaText(z.netAreaSqFt)}
          data-selection-id={z.selectionId ?? undefined}
        >
          <rect className={styles.zoneFill} x={0} y={z.bottom} width={W} height={z.top - z.bottom} onClick={pick(z)} />
          <Label x={LABEL_PAD_IN} y={z.top - LABEL_PAD_IN} text={label(z)} />
        </g>
      ))}
      {areas.map((z) =>
        z.pieces.length === 0 ? null : (
          <g
            key={z.areaId ?? ''}
            data-testid="elevation-zone"
            data-kind={z.kind}
            data-area-id={z.areaId ?? undefined}
            data-bottom={z.bottom}
            data-top={z.top}
            data-area={zoneAreaText(z.netAreaSqFt)}
            data-selection-id={z.selectionId ?? undefined}
          >
            {z.pieces.map((p, i) => {
              const { x0, x1 } = viewerSpan(face, p.lo, p.hi);
              return (
                <rect
                  key={i}
                  className={`${styles.zoneFill} ${styles.zoneArea}`}
                  x={x0}
                  y={p.bottom}
                  width={x1 - x0}
                  height={p.top - p.bottom}
                  vectorEffect="non-scaling-stroke"
                  onClick={pick(z)}
                />
              );
            })}
            <Label
              x={Math.min(...z.pieces.map((p) => viewerSpan(face, p.lo, p.hi).x0)) + LABEL_PAD_IN}
              y={z.top - LABEL_PAD_IN}
              text={label(z)}
            />
          </g>
        ),
      )}
    </g>
  );
}

export type ZonesCardProps = {
  lines: readonly BandLine[];
  chosen: string | null;
  onChoose: (bandId: string | null) => void;
  /** Add band from the typed text; the refusal's message, or null when it was added. */
  onAdd: (text: string) => MessageKey | null;
  onMove: (bandId: string, by: 1 | -1) => void;
  onDelete: (bandId: string) => void;
};

/** The Zones tool's card: Add band, and each line with its buttons. */
export function ZonesCard({ lines, chosen, onChoose, onAdd, onMove, onDelete }: ZonesCardProps): ReactElement {
  const t = useT();
  const inputId = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<MessageKey | null>(null);
  const add = () => {
    const refused = onAdd(text);
    setError(refused);
    if (refused === null) setText('');
  };
  return (
    <div className={`${styles.toolCard} ${styles.zonesCard}`} data-testid="elevation-zones-tool">
      <span className={styles.toolLabel}>{t('office.elevation_view.zones.title')}</span>
      <div className={styles.zonesRow}>
        <label className={styles.toolLabel} htmlFor={inputId}>
          {t('office.elevation_view.zones.height')}
        </label>
        <input
          id={inputId}
          className={`${styles.zonesInput} ${touch.hitArea}`}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          data-testid="elevation-zones-height"
          value={text}
          aria-invalid={error !== null ? 'true' : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className={`${styles.zonesButton} ${touch.hitArea}`} data-testid="elevation-zones-add" onClick={add}>
          {t('office.elevation_view.zones.add')}
        </button>
      </div>
      {error !== null ? (
        <p className={styles.zonesError} role="alert" data-testid="elevation-zones-error">
          {t(error)}
        </p>
      ) : null}
      {lines.length === 0 ? (
        <span className={styles.toolHint}>{t('office.elevation_view.zones.none')}</span>
      ) : (
        <ul className={styles.zonesList}>
          {[...lines].reverse().map((l) => {
            const height = bandHeightText(l.top);
            return (
              <li key={l.bandId} className={styles.zonesRow} data-testid="elevation-zones-line" data-band-id={l.bandId}>
                <button
                  type="button"
                  className={`${styles.zonesButton} ${touch.hitArea}`}
                  aria-pressed={chosen === l.bandId}
                  data-testid="elevation-zones-choose"
                  onClick={() => onChoose(l.bandId)}
                >
                  {t('office.elevation_view.zones.line', { height })}
                </button>
                <button
                  type="button"
                  className={`${styles.zonesButton} ${touch.hitArea}`}
                  aria-label={t('office.elevation_view.zones.up_label', { height })}
                  data-testid="elevation-zones-up"
                  disabled={l.top >= l.max}
                  onClick={() => onMove(l.bandId, 1)}
                >
                  {t('office.elevation_view.zones.up')}
                </button>
                <button
                  type="button"
                  className={`${styles.zonesButton} ${touch.hitArea}`}
                  aria-label={t('office.elevation_view.zones.down_label', { height })}
                  data-testid="elevation-zones-down"
                  disabled={l.top <= l.min}
                  onClick={() => onMove(l.bandId, -1)}
                >
                  {t('office.elevation_view.zones.down')}
                </button>
                <button
                  type="button"
                  className={`${styles.zonesButton} ${touch.hitArea}`}
                  aria-label={t('office.elevation_view.zones.delete_label', { height })}
                  data-testid="elevation-zones-delete"
                  onClick={() => onDelete(l.bandId)}
                >
                  {t('office.elevation_view.zones.delete')}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <span className={styles.toolHint}>{t('office.elevation_view.zones.hint')}</span>
    </div>
  );
}
