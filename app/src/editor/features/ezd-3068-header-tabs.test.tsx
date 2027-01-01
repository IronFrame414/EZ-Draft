// EZD-3068 (2.5D build spec "UI requirements > Screen layout": "Header: project name and status, view tabs (Plan,
// Elevation, 3D, Sheets, Render, Takeoff)"; ticket record: "The tab keys ... become 1 to 6 in tab order"):
// - AC-EZD-3068-1: the header lists exactly the six tabs in that order, each a real button, with a focus ring.
// - AC-EZD-3068-2: Takeoff is a header tab whose screen fills the main area; its code is reached only through import().
// - AC-EZD-3068-3: keys 1 to 6 choose the six tabs in order.
// AC-EZD-3068-4 is e2e/ezd-3068-header-tabs.spec.ts.
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { EditorHeader } from '../../components/shell/EditorHeader';
import { EDITOR_VIEWS } from '../../components/shell/editor-views';
import { DEFAULT_BINDINGS, tabForKey } from '../../lib/defaults/shortcut-keys';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { createFeaturePage } from '../shared/feature-page';
import { editorViews } from '../shared/feature-slots';
import { tabKeyHandler } from '../shared/use-tab-keys';
import { features } from './index.generated';
import type { EditorFeatureContext, FeatureReady } from './types';

// The spec's six tabs, in its order.
const SPEC_TABS = ['Plan', 'Elevation', '3D', 'Sheets', 'Render', 'Takeoff'];

const ctx = (over: Partial<EditorFeatureContext> = {}) =>
  ({
    projectId: 'p',
    tool: null,
    store: null,
    floors: undefined,
    mayEdit: true,
    defaults: null,
    canManageDefaults: false,
    ready: {} as FeatureReady,
    page: createFeaturePage(),
    planUp: true,
    chosenView: 'plan',
    shownView: 'plan',
    ...over,
  }) as unknown as EditorFeatureContext;

const key = (k: string) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false });

/** The declarations of each top-level rule whose selector list has `selector`. */
function declsOf(css: string, selector: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  const out: string[] = [];
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = (m[1] ?? '').split(',').map((s) => s.trim());
    if (!sels.includes(selector)) continue;
    for (const d of (m[2] ?? '').split(';')) if (d.trim()) out.push(d.trim().replace(/\s+/g, ' '));
  }
  return out;
}

describe('EZD-3068 header tabs', () => {
  it('AC-EZD-3068-1: the editor lists Plan, Elevation, 3D, Sheets, Render, Takeoff, each a button, in that order', () => {
    const views = editorViews(features, ctx());
    const html = renderToStaticMarkup(
      <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
        <EditorHeader projectsHref="/" projectName="P" activeView="plan" views={views} onViewChange={() => {}} />
      </MessagesProvider>,
    );
    const nav = html.slice(html.indexOf('<nav'), html.indexOf('</nav>'));
    const tabs = [...nav.matchAll(/<(\w+)([^>]*)>([^<]*)<\/\1>/g)];
    expect(tabs.map((m) => m[3])).toEqual(SPEC_TABS);
    for (const m of tabs) {
      expect(m[1]).toBe('button');
      expect(m[2]).toContain('type="button"');
    }
  });

  it('AC-EZD-3068-1: a header tab reached by keyboard shows a 2 px cobalt focus ring', () => {
    const css = readFileSync(new URL('../../components/shell/EditorHeader.module.css', import.meta.url), 'utf8');
    const ring = declsOf(css, '.tab:focus-visible');
    expect(ring).toContain('outline: 2px solid var(--ez-cobalt)');
    // No rule takes the outline away from a tab.
    for (const sel of ['.tab', '.active', '.tab:focus', '.tab:focus-visible'])
      expect(declsOf(css, sel).filter((d) => /^outline: (none|0)/.test(d)), sel).toEqual([]);
  });

  it('AC-EZD-3068-2: Takeoff is the header tab whose screen covers the plan; the plan left panel gets no Takeoff tab', () => {
    const takeoff = features.find((f) => f.id === 'takeoff')!;
    expect(takeoff.screen?.view).toBe('takeoff');
    const on = ctx({ chosenView: 'takeoff', shownView: 'takeoff' });
    expect(takeoff.screen!.shows(on)).toBe(true);
    expect(takeoff.screenCanvas!(on)).not.toBeNull();
    expect(takeoff.leftPanelProps).toBeUndefined();
    for (const f of features) expect(Object.keys(f.leftPanelProps?.(ctx()) ?? {}), f.id).not.toContain('takeoff');
  });

  it('AC-EZD-3068-2: the Takeoff feature reaches the screen and live takeoff only by import()', () => {
    const src = readFileSync(new URL('./takeoff.tsx', import.meta.url), 'utf8');
    const statics = [...src.matchAll(/^import\s+(?!type\b)[^;]*?from\s+'([^']+)'/gm)].map((m) => m[1]!);
    expect(statics.filter((s) => s.includes('lazy/takeoff-screen') || s.includes('lib/takeoff'))).toEqual([]);
    expect(src).toContain("import('../../lazy/takeoff-screen/load')");
  });

  it('AC-EZD-3068-3: keys 1 to 6 choose the six tabs in order', () => {
    expect(['1', '2', '3', '4', '5', '6'].map((k) => tabForKey(DEFAULT_BINDINGS, key(k)))).toEqual([
      ...EDITOR_VIEWS,
    ]);
    expect([...EDITOR_VIEWS]).toEqual(['plan', 'elevation', '3d', 'sheets', 'render', 'takeoff']);
    // Other keys choose no tab.
    expect(tabForKey(DEFAULT_BINDINGS, key('7'))).toBeNull();
    expect(tabForKey(DEFAULT_BINDINGS, key('W'))).toBeNull();
    expect(tabForKey(DEFAULT_BINDINGS, { ...key('1'), ctrlKey: true })).toBeNull();
    // A company key moved to another key follows it.
    expect(tabForKey({ ...DEFAULT_BINDINGS, 'tab-takeoff': '9' }, key('9'))).toBe('takeoff');
  });

  it('AC-EZD-3068-3: the editor\'s listener chooses the listed tab for its key, as a press of it does', () => {
    const chosen: string[] = [];
    const listed = editorViews(features, ctx());
    const press = (k: string, over: Record<string, unknown> = {}) => {
      const e = { ...key(k), defaultPrevented: false, target: null, preventDefault: vi.fn(), ...over };
      tabKeyHandler(DEFAULT_BINDINGS, listed, 'plan', (v) => chosen.push(v))(e as never);
      return e.preventDefault.mock.calls.length > 0;
    };
    for (const k of ['2', '3', '4', '5', '6']) expect(press(k), k).toBe(true);
    expect(chosen).toEqual(['elevation', '3d', 'sheets', 'render', 'takeoff']);
    // The shown tab's key is taken but chooses nothing again; a key typed in a field, or taken already, is left alone.
    expect(press('1')).toBe(true);
    expect(press('2', { target: { tagName: 'INPUT' } })).toBe(false);
    expect(press('2', { defaultPrevented: true })).toBe(false);
    expect(chosen).toHaveLength(5);
    // A tab not listed now (no plan canvas: only Plan and Sheets) is not chosen.
    const few: string[] = [];
    tabKeyHandler(DEFAULT_BINDINGS, editorViews(features, ctx({ planUp: false })), 'plan', (v) => few.push(v))({
      ...key('6'),
      defaultPrevented: false,
      target: null,
      preventDefault: () => {},
    } as never);
    expect(few).toEqual([]);
    // The editor's features hook installs it.
    const src = readFileSync(new URL('../shared/use-editor-features.ts', import.meta.url), 'utf8');
    expect(src).toContain('useTabKeys(featureCtx.ready?.bindings, editorViews(features, featureCtx)');
  });
});
