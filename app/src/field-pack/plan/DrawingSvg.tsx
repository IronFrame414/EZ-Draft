// EZD-1405 (S17 Tab: Plan; vault/build/assumptions/EZD-1405.md Settled "What the Plan tab draws"): a mark the server
// worked out (plan/marks.ts: its place, pen width, dashes and text size, in the sheet's pens and sizes) as an SVG
// element on the phone. Each element carries its object id and layer, so a hidden layer's objects are simply not
// drawn.
import type { ReactElement } from 'react';
import type { Mark } from './marks';

const INK = 'var(--ez-ink)';
const REFERENCE = 'var(--ez-slate-300)';

export function MarkSvg({ m }: { m: Mark }): ReactElement {
  const tag = { 'data-object-id': m.id, 'data-layer': m.l };
  if (m.k === 'f') return <polygon {...tag} points={m.p} fill={INK} fillOpacity={0.12} stroke="none" />;
  if (m.k === 't')
    return (
      <text
        {...tag}
        x={m.x}
        y={m.y}
        fontSize={m.z}
        fontFamily={m.m ? 'var(--ez-font-mono)' : 'var(--ez-font-sans)'}
        fontWeight={m.m ? 400 : 600}
        textAnchor="middle"
        dominantBaseline="central"
        fill={INK}
        transform={m.a === undefined ? undefined : `rotate(${m.a} ${m.x} ${m.y})`}
      >
        {m.t}
      </text>
    );
  const pen = {
    fill: 'none',
    stroke: m.r ? REFERENCE : INK,
    strokeWidth: m.w,
    strokeLinecap: 'round' as const,
    strokeDasharray: m.d,
  };
  if (m.k === 'l') return <line {...tag} x1={m.a[0]} y1={m.a[1]} x2={m.a[2]} y2={m.a[3]} {...pen} />;
  if (m.k === 'p') return <path {...tag} d={m.p} {...pen} />;
  return (
    <g {...tag} {...pen}>
      {m.s.map((s, i) => (
        <line key={i} x1={s[0]} y1={s[1]} x2={s[2]} y2={s[3]} />
      ))}
    </g>
  );
}

export type ViewBox = { x: number; y: number; width: number; height: number };

/** The SVG view box of a model box (y up) with a margin. */
export function viewBoxOf(
  b: { minX: number; minY: number; maxX: number; maxY: number },
  margin: number,
): ViewBox {
  return {
    x: b.minX - margin,
    y: -b.maxY - margin,
    width: Math.max(b.maxX - b.minX + 2 * margin, 1),
    height: Math.max(b.maxY - b.minY + 2 * margin, 1),
  };
}

const n = (v: number) => Math.round(v * 1000) / 1000;
export const viewBoxText = (v: ViewBox) => `${n(v.x)} ${n(v.y)} ${n(v.width)} ${n(v.height)}`;
