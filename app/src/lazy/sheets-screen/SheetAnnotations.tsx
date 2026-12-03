// EZD-704 (S13 Rail controls Revision cloud, Keynote, Text, Callout; board S13Sheets: numbered keynote squares on the
// plan and the KEYNOTES box at the foot of the notes column, section / elevation / detail bubbles, a scalloped cloud;
// S13 Validation "Text and symbols print at fixed paper size at any scale"; AC-EZD-704-1): the open sheet's notes in
// paper inches, inside the sheet preview's SVG. Text is the 3/32" note size (09h; Q-0664), the KEYNOTES title one size
// up as the symbol key's (SymbolKey.tsx). Every text is a React text node, so it is escaped.
// EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically"; Q-0200; board S13Sheets): the
// draft revision's clouds (lib/sheets/revision-clouds.ts): an automatic cloud's scalloped outline, and on every cloud
// with a number its delta tag (a triangle with the revision number inside, as a plan cloud's, EZD-232).
import type { ReactElement } from 'react';
import { deltaTriangle, type SheetCloud } from '../../lib/sheets/revision-clouds';
import {
  cloudScallops,
  NOTE_PAPER_SIZE,
  PAPER_SIZE_IN,
  REVISION_SCALLOP_PAPER_IN,
  type SheetAnnotation,
  type SheetSize,
} from '@ezdraft/geometry';
import {
  CALLOUT_RADIUS_IN,
  KEYNOTE_MARK_IN,
  KEYNOTES_HEAD_IN,
  KEYNOTES_PAD_IN,
  KEYNOTES_ROW_IN,
  keynotesBlock,
  sheetKeynotes,
} from './sheet-annotations';
import { KEY_LABEL_PT, KEY_TITLE_PT } from './SymbolKey';
import styles from './SheetsScreen.module.css';

const PT = 1 / 72;
const NOTE_IN = PAPER_SIZE_IN[NOTE_PAPER_SIZE];
// Board S13Sheets: the block's title, printed in English on every sheet (S13 Decision 7).
export const KEYNOTES_TITLE = 'KEYNOTES';

// The cloud's outline as one path of half-circle scallops.
export function cloudPath(boundary: readonly { x: number; y: number }[]): string {
  const parts: string[] = [];
  for (const s of cloudScallops(boundary, REVISION_SCALLOP_PAPER_IN)) {
    const a0 = (s.startAngle * Math.PI) / 180;
    const a1 = (s.endAngle * Math.PI) / 180;
    // The angles turn the paper's positive way (clockwise on screen, y down), which is SVG's sweep flag 1.
    const x0 = s.center.x + s.radius * Math.cos(a0);
    const y0 = s.center.y + s.radius * Math.sin(a0);
    const x1 = s.center.x + s.radius * Math.cos(a1);
    const y1 = s.center.y + s.radius * Math.sin(a1);
    parts.push(`M ${x0} ${y0} A ${s.radius} ${s.radius} 0 0 1 ${x1} ${y1}`);
  }
  return parts.join(' ');
}

function Note({ a, selected }: { a: SheetAnnotation; selected: boolean }): ReactElement {
  const common = {
    'data-testid': 'sheet-annotation',
    'data-annotation-id': a.id,
    'data-kind': a.kind,
    className: selected ? `${styles.note} ${styles.noteSelected}` : styles.note,
  };
  switch (a.kind) {
    case 'text': {
      const lines = a.text.split('\n');
      return (
        <g {...common}>
          <text x={a.at.x} y={a.at.y} fontSize={NOTE_IN} textAnchor="middle" className={styles.noteText}>
            {lines.map((line, i) => (
              <tspan key={i} x={a.at.x} dy={i === 0 ? 0 : NOTE_IN * 1.4}>
                {line}
              </tspan>
            ))}
          </text>
        </g>
      );
    }
    case 'keynote': {
      const h = KEYNOTE_MARK_IN / 2;
      return (
        <g {...common} data-number={a.number}>
          <rect x={a.at.x - h} y={a.at.y - h} width={KEYNOTE_MARK_IN} height={KEYNOTE_MARK_IN} className={`${styles.noteMark} ${styles.noteHit}`} />
          <text
            x={a.at.x}
            y={a.at.y}
            fontSize={NOTE_IN}
            textAnchor="middle"
            dominantBaseline="central"
            className={styles.noteText}
            data-testid="sheet-keynote-mark"
          >
            {a.number}
          </text>
        </g>
      );
    }
    case 'callout': {
      const r = CALLOUT_RADIUS_IN;
      const { x, y } = a.at;
      return (
        <g {...common} data-callout={a.callout} data-target={a.target}>
          {a.callout === 'section' ? (
            // A section's cut line with its view arrow pointing down the sheet.
            <path d={`M ${x - r * 2.2} ${y} L ${x - r} ${y} M ${x - r * 0.5} ${y + r * 0.85} L ${x} ${y + r * 1.6} L ${x + r * 0.5} ${y + r * 0.85}`} className={styles.noteMark} />
          ) : a.callout === 'elevation' ? (
            // An elevation's pointer at the bubble's top.
            <path d={`M ${x - r * 0.7} ${y - r * 0.7} L ${x} ${y - r * 1.5} L ${x + r * 0.7} ${y - r * 0.7}`} className={styles.noteMark} />
          ) : null}
          <circle cx={x} cy={y} r={r} className={styles.noteMark} />
          <line x1={x - r} y1={y} x2={x + r} y2={y} className={styles.noteMark} />
          <text x={x} y={y - r / 2} fontSize={NOTE_IN} textAnchor="middle" dominantBaseline="central" className={styles.noteText}>
            {a.label}
          </text>
          <text x={x} y={y + r / 2} fontSize={NOTE_IN * 0.8} textAnchor="middle" dominantBaseline="central" className={styles.noteText}>
            {a.target}
          </text>
        </g>
      );
    }
    case 'cloud':
      return (
        <g {...common}>
          {/* The inside picks the cloud with Select. */}
          <polygon points={a.boundary.map((p) => `${p.x},${p.y}`).join(' ')} className={styles.noteHit} />
          <path d={cloudPath(a.boundary)} className={styles.noteCloud} />
        </g>
      );
  }
}

export function SheetAnnotationsLayer({
  annotations,
  selected,
}: {
  annotations: readonly SheetAnnotation[];
  selected: string | null;
}): ReactElement {
  return (
    <g data-testid="sheet-annotations">
      {annotations.map((a) => (
        <Note key={a.id} a={a} selected={a.id === selected} />
      ))}
    </g>
  );
}

export function RevisionCloudsLayer({ clouds }: { clouds: readonly SheetCloud[] }): ReactElement {
  return (
    <g data-testid="sheet-revision-clouds">
      {clouds.map((c, i) => (
        <g
          key={`${c.source}-${c.id}-${i}`}
          data-testid="sheet-revision-cloud"
          data-object-id={c.id}
          data-source={c.source}
          data-rev={c.rev ?? undefined}
        >
          {c.source === 'auto' ? (
            <path d={cloudPath(c.boundary)} className={styles.noteCloud} />
          ) : null}
          {c.rev !== null ? (
            <>
              <polygon
                points={deltaTriangle(c.tag)
                  .map((p) => `${p.x},${p.y}`)
                  .join(' ')}
                className={styles.deltaTag}
              />
              <text
                x={c.tag.x}
                y={c.tag.y + 0.03}
                fontSize={NOTE_IN}
                textAnchor="middle"
                dominantBaseline="central"
                className={styles.noteText}
                data-testid="sheet-delta-number"
              >
                {c.rev}
              </text>
            </>
          ) : null}
        </g>
      ))}
    </g>
  );
}

// The KEYNOTES box: a title line, then one row per keynote in number order (its number in a square, then its text).
export function KeynotesBlock({
  annotations,
  size,
}: {
  annotations: readonly SheetAnnotation[];
  size: SheetSize;
}): ReactElement | null {
  const rows = sheetKeynotes(annotations);
  const box = keynotesBlock(size, rows.length);
  if (box === null) return null;
  const { x, y, width, height } = box;
  return (
    <g data-testid="sheet-keynotes">
      <rect x={x} y={y} width={width} height={height} className={styles.keyBox} />
      <line x1={x} y1={y + KEYNOTES_HEAD_IN} x2={x + width} y2={y + KEYNOTES_HEAD_IN} className={styles.keyRule} />
      <text
        x={x + KEYNOTES_PAD_IN}
        y={y + KEYNOTES_HEAD_IN / 2}
        fontSize={KEY_TITLE_PT * PT}
        dominantBaseline="central"
        className={styles.keyTitle}
      >
        {KEYNOTES_TITLE}
      </text>
      {rows.map((k, i) => {
        const cy = y + KEYNOTES_HEAD_IN + i * KEYNOTES_ROW_IN + KEYNOTES_ROW_IN / 2;
        const mx = x + KEYNOTES_PAD_IN;
        return (
          <g key={k.id} data-testid="sheet-keynote-row" data-number={k.number}>
            <rect
              x={mx}
              y={cy - KEYNOTE_MARK_IN / 2}
              width={KEYNOTE_MARK_IN}
              height={KEYNOTE_MARK_IN}
              className={styles.noteMark}
            />
            <text
              x={mx + KEYNOTE_MARK_IN / 2}
              y={cy}
              fontSize={KEY_LABEL_PT * PT}
              textAnchor="middle"
              dominantBaseline="central"
              className={styles.keyText}
              data-testid="sheet-keynote-number"
            >
              {k.number}
            </text>
            <text
              x={mx + KEYNOTE_MARK_IN + KEYNOTES_PAD_IN}
              y={cy}
              fontSize={KEY_LABEL_PT * PT}
              dominantBaseline="central"
              className={styles.keyText}
              data-testid="sheet-keynote-text"
            >
              {k.text}
            </text>
          </g>
        );
      })}
    </g>
  );
}
