'use client';
// EZD-1012 (S07 Controls "Measure | Canvas toolbar | Distance between two points"; 04 Tool rail "Measure | Shift+L |
// Distance between two points; no model change | Every editor tab"; S06 Measure "Allowed in view only";
// AC-EZD-1012-1; vault/build/assumptions/EZD-1012.md Settled "The rail Measure (Shift+L) works on 3D ... no desktop
// toolbar button"): the 3D tab's Measure.
// - `Rail3d` is the 3D tab's rail: Select and Measure, each with the company's key, for every viewer (Measure needs
//   no Edit model). Select, or Measure pressed again, turns Measure off. The drawing tools join it with EZD-1008.
// - `Measure3d` draws the measure over the viewport as the Plan tool does (a line, its distance chip 16 px above the
//   middle) and the snapped point under the cursor, projected from the model each time the camera, the measure or the
//   canvas size changes. It writes the drawing through refs, so a camera move or a pointer move makes no React commit
//   (11 rule 4). It takes the keys on the window ahead of the rail's (capture): the key map's Measure (Shift+L) turns
//   Measure on, its Select (V) turns it off, and Esc drops the measure, or with none turns Measure off. Leaving 3D
//   turns Measure off.
import { useEffect, useRef, useSyncExternalStore, type ReactElement } from 'react';
import { ToolRail } from '../../components/shell/ToolRail';
import { railToolsWithKeys } from '../../editor/help/rail-keys';
import { SELECT_RAIL_TOOL } from '../../editor/selection/selection-controller';
import { MEASURE_RAIL_TOOL } from '../../editor/tools/tool-defs';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import {
  DEFAULT_BINDINGS,
  commandForKey,
  type ShortcutBindings,
} from '../../lib/defaults/shortcut-keys';
import { measureText3d } from './measure';
import type { Scene3d } from './scene';
import styles from './Measure3d.module.css';

// The chip sits this far above the line's middle, as on Plan (editor/tools/overlay.ts).
const CHIP_ABOVE_PX = 16;
const END_RADIUS_PX = 3.5;
const HOVER_RADIUS_PX = 5;

export function Rail3d({
  scene,
  bindings = DEFAULT_BINDINGS,
}: {
  scene: Scene3d;
  bindings?: ShortcutBindings;
}): ReactElement {
  const measure = scene.measure;
  const on = useSyncExternalStore(measure.subscribe, measure.on, () => false);
  return (
    <ToolRail
      top={railToolsWithKeys([SELECT_RAIL_TOOL, MEASURE_RAIL_TOOL], bindings)}
      bottom={[]}
      activeId={on ? MEASURE_RAIL_TOOL.id : SELECT_RAIL_TOOL.id}
      onSelect={(id) => measure.set(id === MEASURE_RAIL_TOOL.id && !on)}
    />
  );
}

function useMeasureKeys(scene: Scene3d, bindings: ShortcutBindings) {
  const keys = useRef(bindings);
  useEffect(() => {
    keys.current = bindings;
  }, [bindings]);
  useEffect(() => {
    const measure = scene.measure;
    const onDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTypingTarget(e.target)) return;
      let used = false;
      if (e.key === 'Escape') used = measure.escape();
      else {
        const command = commandForKey(keys.current, e);
        if (command === 'measure') {
          measure.set(true);
          used = true;
        } else if (command === 'select' && measure.on()) {
          measure.set(false);
          used = true;
        }
      }
      if (!used) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', onDown, { capture: true });
      measure.set(false);
    };
  }, [scene]);
}

export function Measure3d({
  scene,
  bindings = DEFAULT_BINDINGS,
}: {
  scene: Scene3d;
  bindings?: ShortcutBindings;
}): ReactElement {
  useMeasureKeys(scene, bindings);
  const svg = useRef<SVGSVGElement | null>(null);
  const line = useRef<SVGLineElement | null>(null);
  const from = useRef<SVGCircleElement | null>(null);
  const to = useRef<SVGCircleElement | null>(null);
  const hover = useRef<SVGCircleElement | null>(null);
  const slot = useRef<HTMLDivElement | null>(null);
  const chip = useRef<HTMLSpanElement | null>(null);
  useEffect(() => {
    const measure = scene.measure;
    const show = (el: Element | null, on: boolean) => {
      if (el !== null) el.setAttribute('visibility', on ? 'visible' : 'hidden');
    };
    const dot = (el: SVGCircleElement | null, p: { x: number; y: number } | null) => {
      show(el, p !== null);
      if (el !== null && p !== null) {
        el.setAttribute('cx', String(p.x));
        el.setAttribute('cy', String(p.y));
      }
    };
    const draw = () => {
      const on = measure.on();
      const s = measure.state();
      const h = on ? measure.hover() : null;
      dot(hover.current, h === null ? null : scene.toScreen(h.point));
      const a = on && s.from !== null ? scene.toScreen(s.from) : null;
      const b = on && s.to !== null ? scene.toScreen(s.to) : null;
      dot(from.current, a);
      dot(to.current, b);
      const l = line.current;
      show(l, a !== null && b !== null);
      if (l !== null && a !== null && b !== null) {
        l.setAttribute('x1', String(a.x));
        l.setAttribute('y1', String(a.y));
        l.setAttribute('x2', String(b.x));
        l.setAttribute('y2', String(b.y));
      }
      const sl = slot.current;
      const c = chip.current;
      if (sl === null || c === null) return;
      if (!on || s.from === null || s.to === null || a === null || b === null) {
        sl.style.display = 'none';
        return;
      }
      c.textContent = measureText3d(s.from, s.to);
      sl.style.display = '';
      sl.style.transform = `translate(${(a.x + b.x) / 2}px, ${(a.y + b.y) / 2 - CHIP_ABOVE_PX}px)`;
    };
    draw();
    const offs = [measure.subscribe(draw), scene.navigation.subscribe(draw)];
    const el = svg.current;
    let observer: ResizeObserver | null = null;
    if (el !== null && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(draw);
      observer.observe(el);
    }
    return () => {
      for (const off of offs) off();
      observer?.disconnect();
    };
  }, [scene]);
  return (
    <>
      <svg ref={svg} className={styles.layer} aria-hidden="true" data-testid="scene-3d-measure">
        <line ref={line} className={styles.line} visibility="hidden" />
        <circle ref={from} className={styles.end} r={END_RADIUS_PX} visibility="hidden" />
        <circle ref={to} className={styles.end} r={END_RADIUS_PX} visibility="hidden" />
        <circle ref={hover} className={styles.hover} r={HOVER_RADIUS_PX} visibility="hidden" />
      </svg>
      <div ref={slot} className={styles.chipSlot} style={{ display: 'none' }}>
        <span ref={chip} className={styles.chip} data-testid="scene-3d-measure-readout" />
      </div>
    </>
  );
}
