// EZD-728 (AC-EZD-728-1; phase-07 EZD-728; board S13Sheets box style): the cover sheet's blocks (cover-sheet.ts
// layout) inside the sheet preview's SVG, in paper inches. React escapes every text. The symbol key is drawn by
// SheetsCanvas as on every sheet; this draws the project block, scope of work, sheet index and notes.
// EZD-619 (Q-0787; AC-EZD-619-1): and the work-area plan block when the project has a work area.
import type { ReactElement } from 'react';
import {
  COVER_NAME_PT,
  COVER_LINE_IN,
  COVER_TEXT_PT,
  COVER_TITLE_PT,
  WORK_AREA_PEN_IN,
  type CoverBlock,
  type CoverLayout,
  type CoverWorkArea,
} from './cover-sheet';
import { KEY_HEAD_IN, KEY_PAD_IN } from './SymbolKey';
import styles from './SheetsScreen.module.css';

const PT = 1 / 72;

function Block({ b }: { b: CoverBlock }): ReactElement {
  return (
    <g data-testid={`cover-${b.id}`}>
      {b.title !== null ? (
        <>
          <rect x={b.x} y={b.y} width={b.width} height={b.height} className={styles.keyBox} />
          <line x1={b.x} y1={b.y + KEY_HEAD_IN} x2={b.x + b.width} y2={b.y + KEY_HEAD_IN} className={styles.keyRule} />
          <text
            x={b.x + KEY_PAD_IN}
            y={b.y + KEY_HEAD_IN / 2}
            fontSize={COVER_TITLE_PT * PT}
            dominantBaseline="central"
            className={styles.keyTitle}
          >
            {b.title}
          </text>
        </>
      ) : null}
      {b.rows.map((r, i) => (
        <g key={i} data-testid={`cover-${b.id}-row`} data-lead={r.lead ?? undefined}>
          {r.lead !== null ? (
            <text x={b.leadX} y={r.y} fontSize={COVER_TEXT_PT * PT} dominantBaseline="central" className={styles.keyText}>
              {r.lead}
            </text>
          ) : null}
          {r.lines.map((line, j) => (
            <text
              key={j}
              x={b.textX}
              y={r.y + j * COVER_LINE_IN}
              fontSize={COVER_TEXT_PT * PT}
              dominantBaseline="central"
              className={styles.keyText}
            >
              {line}
            </text>
          ))}
        </g>
      ))}
    </g>
  );
}

const pts = (points: readonly { x: number; y: number }[]) => points.map((p) => `${p.x},${p.y}`).join(' ');

function WorkAreaBlock({ w }: { w: CoverWorkArea }): ReactElement {
  const text = (t: { text: string; x: number; y: number }, testid: string, anchor?: 'middle' | 'end') => (
    <text
      x={t.x}
      y={t.y}
      fontSize={COVER_TEXT_PT * PT}
      dominantBaseline="central"
      textAnchor={anchor}
      className={styles.keyText}
      data-testid={testid}
    >
      {t.text}
    </text>
  );
  return (
    <g data-testid="cover-work-area">
      <rect x={w.x} y={w.y} width={w.width} height={w.height} className={styles.keyBox} />
      <line x1={w.x} y1={w.y + KEY_HEAD_IN} x2={w.x + w.width} y2={w.y + KEY_HEAD_IN} className={styles.keyRule} />
      <text
        x={w.x + KEY_PAD_IN}
        y={w.y + KEY_HEAD_IN / 2}
        fontSize={COVER_TITLE_PT * PT}
        dominantBaseline="central"
        className={styles.keyTitle}
        data-testid="cover-work-area-title"
      >
        {w.title}
      </text>
      {text(w.nts, 'cover-work-area-nts', 'end')}
      {w.floors.map((f, i) => (
        <g key={i} data-testid="cover-work-area-floor">
          {f.rooms.map((r) => (
            <g key={r.id} data-testid="cover-work-area-room" data-room={r.id} data-work={r.work ? 'true' : 'false'}>
              <polygon points={pts(r.points)} className={styles.workAreaRoom} />
              {r.hatch.map((s, j) => (
                <line
                  key={j}
                  x1={s.from.x}
                  y1={s.from.y}
                  x2={s.to.x}
                  y2={s.to.y}
                  strokeWidth={WORK_AREA_PEN_IN}
                  className={styles.workAreaHatch}
                  data-testid="cover-work-area-hatch"
                />
              ))}
            </g>
          ))}
          {f.name !== null ? text(f.name, 'cover-work-area-floor-name', 'middle') : null}
        </g>
      ))}
      {text(w.note, 'cover-work-area-note')}
      {text(w.legend, 'cover-work-area-legend')}
    </g>
  );
}

export function CoverSheet({ layout }: { layout: CoverLayout }): ReactElement {
  return (
    <g data-testid="cover-sheet">
      {layout.name !== null ? (
        <text x={layout.name.x} y={layout.name.y} fontSize={COVER_NAME_PT * PT} className={styles.coverName}>
          {layout.name.text}
        </text>
      ) : null}
      {layout.blocks.map((b) => (
        <Block key={b.id} b={b} />
      ))}
      {layout.workArea !== null ? <WorkAreaBlock w={layout.workArea} /> : null}
    </g>
  );
}
