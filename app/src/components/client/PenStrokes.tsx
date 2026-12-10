'use client';
// EZD-1216 (Q-0782 "simple pen": one colour and one width; AC-EZD-1216-1, AC-EZD-1216-2; vault/build/assumptions/
// EZD-1216.md Settled "where it is stored" (3 px at 100% zoom), "What the office sees"): a client's pen strokes drawn
// over an image. The SVG fills its positioned parent (the image's box); its view box is the box's layout size in CSS
// pixels (before any zoom transform), so the line is 3 px wide at 100% zoom and grows with the zoom like the image.
// Strokes never take a pointer. No library.
import { useEffect, useRef, useState, type CSSProperties, type ReactElement, type RefObject } from 'react';
import { PEN_WIDTH_PX, strokePath, type Stroke } from './pen';

const FILL: CSSProperties = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  pointerEvents: 'none',
  overflow: 'visible',
};

/** The element's layout size (offsetWidth/offsetHeight: zoom transforms do not change it), kept current. */
function useLayoutSize<T extends HTMLElement | SVGSVGElement>(): [
  RefObject<T | null>,
  { width: number; height: number },
] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!parent) return;
    const measure = () => setSize({ width: parent.offsetWidth, height: parent.offsetHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(parent);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export function PenStrokes({
  strokes,
  color,
  label,
  testId,
  dim,
  box,
}: {
  strokes: readonly Stroke[];
  /** A CSS colour: the client page's pen colour, or the office's client colour. */
  color: string;
  /** An accessible name (the client's name in the office), or none (decorative). */
  label?: string;
  testId: string;
  /** Drawn fainter (a resolved comment in the office). */
  dim?: boolean;
  /** The image box's layout size when the caller knows it (S08b); otherwise measured from the parent. */
  box?: { width: number; height: number };
}): ReactElement {
  const [ref, measured] = useLayoutSize<SVGSVGElement>();
  const size = box ?? measured;
  // Before the first measure (and on the server) a 1,000-unit box keeps the shape until the real size arrives.
  const w = size.width > 0 ? size.width : 1000;
  const h = size.height > 0 ? size.height : 1000;
  return (
    <svg
      ref={ref}
      style={{ ...FILL, opacity: dim ? 0.55 : undefined }}
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-testid={testId}
      data-stroke-count={strokes.length}
    >
      {strokes.map((s, i) => (
        <polyline
          key={i}
          points={strokePath(s, w, h)}
          fill="none"
          stroke={color}
          strokeWidth={PEN_WIDTH_PX}
          strokeLinecap="round"
          strokeLinejoin="round"
          data-testid={`${testId}-stroke`}
        />
      ))}
    </svg>
  );
}
