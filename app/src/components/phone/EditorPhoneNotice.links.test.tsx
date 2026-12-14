// EZD-2144 (Q-0929; AC-EZD-2144-1 "two links, Open field pack (to this project's field pack) and Projects (to the
// Projects list), each with a 44 px tap area; View 3D stays as today"; AC-EZD-2144-2 "A member without access to the
// field pack does not see Open field pack (the same rule the field pack route uses)"). Static markup: the unit project
// has no DOM; the taps are in e2e/phone-3d.spec.ts.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { en } from '../../server/messages/catalogs/en';
import { es } from '../../server/messages/catalogs/es';
import { pageMessages } from '../../server/messages/page-messages';
import { phoneFieldPackHref } from '../../editor/shared/editor-notices';
import type { EditorOpenState } from '../../editor/session/use-editor-open';
import { EditorPhoneNotice } from './EditorPhoneNotice';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(path.resolve(here, rel), 'utf8');
const E = en as unknown as Record<string, string>;
const S = es as unknown as Record<string, string>;

const render = (ui: ReactElement, language: 'en' | 'es' = 'en') =>
  renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      {ui}
    </MessagesProvider>,
  );

/** The opening tag and text of the element with this test id, or null. */
function part(html: string, testId: string): { tag: string; text: string } | null {
  const i = html.indexOf(`data-testid="${testId}"`);
  if (i < 0) return null;
  const start = html.lastIndexOf('<', i);
  const open = html.indexOf('>', i) + 1;
  const name = /<(\w+)/.exec(html.slice(start))![1];
  return { tag: html.slice(start, open), text: html.slice(open, html.indexOf(`</${name}>`, open)) };
}

/** The declarations of one top-level rule of the notice's stylesheet. */
function rule(css: string, selector: string): string {
  const m = new RegExp(`(?:^|\\n)\\${selector}\\s*\\{([^}]*)\\}`).exec(css);
  expect(m, `${selector} rule`).not.toBeNull();
  return m![1];
}

describe('EZD-2144 the phone notice links', () => {
  it("AC-EZD-2144-1 wording: Josh's text (Q-0929), and Spanish of its own", () => {
    expect(E['field.device.open_field_pack']).toBe('Open field pack');
    expect(E['field.device.projects']).toBe('Projects');
    for (const key of ['field.device.open_field_pack', 'field.device.projects']) {
      expect(S[key]?.trim(), key).toBeTruthy();
      expect(S[key], key).not.toBe(E[key]);
    }
  });

  it('AC-EZD-2144-1 both links show under the notice, each to its place; View in 3D stays', () => {
    const html = render(
      <EditorPhoneNotice onView3d={() => {}} fieldPackHref="/projects/p-1/field" />,
    );
    const pack = part(html, 'phone-open-field-pack')!;
    const projects = part(html, 'phone-projects')!;
    expect(pack.tag.startsWith('<a ')).toBe(true);
    expect(pack.tag).toContain('href="/projects/p-1/field"');
    expect(pack.text).toBe('Open field pack');
    expect(projects.tag.startsWith('<a ')).toBe(true);
    expect(projects.tag).toContain('href="/"');
    expect(projects.text).toBe('Projects');
    // Order: the notice, View in 3D, Open field pack, Projects, then the disclaimer.
    const order = [
      'data-phone-notice',
      'data-testid="phone-view-3d"',
      'data-testid="phone-open-field-pack"',
      'data-testid="phone-projects"',
      'data-testid="disclaimer"',
    ].map((s) => html.indexOf(s));
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // View in 3D as today: a button with its text.
    const view = part(html, 'phone-view-3d')!;
    expect(view.tag.startsWith('<button')).toBe(true);
    expect(view.text).toBe('View in 3D');
  });

  it('AC-EZD-2144-1 Spanish shows the Spanish text', () => {
    const html = render(<EditorPhoneNotice fieldPackHref="/projects/p-1/field" />, 'es');
    expect(part(html, 'phone-open-field-pack')!.text).toBe(S['field.device.open_field_pack']);
    expect(part(html, 'phone-projects')!.text).toBe(S['field.device.projects']);
  });

  it('AC-EZD-2144-2 without a field pack link only Projects shows', () => {
    const html = render(<EditorPhoneNotice />);
    expect(part(html, 'phone-open-field-pack')).toBeNull();
    expect(html).not.toContain('Open field pack');
    expect(part(html, 'phone-projects')!.text).toBe('Projects');
    expect(part(html, 'phone-view-3d')).toBeNull();
  });

  it('AC-EZD-2144-1 each link is a 44 px tap area', () => {
    const css = read('./EditorPhoneNotice.module.css');
    const link = rule(css, '.link');
    expect(link).toMatch(/min-height:\s*var\(--ez-touch-target\)/);
    expect(link).toMatch(/min-width:\s*var\(--ez-touch-target\)/);
    expect(link).toMatch(/display:\s*inline-flex/);
    expect(read('../../styles/tokens.css')).toMatch(/--ez-touch-target:\s*44px/);
    // One link per row, so the two tap areas never share a line.
    expect(rule(css, '.links')).toMatch(/flex-direction:\s*column/);
  });

  it('AC-EZD-2144-2 the editor gives the field pack link only once the project has opened', () => {
    // The project opens only through the model route, which asks for View projects for this project: the check the
    // field pack page makes. Both are read here so a change to either rule fails this test.
    const model = read('../../app/api/projects/[id]/model/route.ts');
    expect(model).toMatch(/requirePermission\(p\.ctx, 'view_projects', \{ projectId: id \}\)/);
    const fieldPage = read('../../app/(field)/projects/[id]/field/page.tsx');
    expect(fieldPage).toMatch(/can\(ctx, 'view_projects', \{ projectId: id \}\)/);
    const id = '3f2b7c1e-9a4d-4e6f-8b1a-2c3d4e5f6a7b';
    const ready = { kind: 'ready' } as unknown as EditorOpenState;
    expect(phoneFieldPackHref(ready, id)).toBe(`/projects/${id}/field`);
    for (const kind of ['loading', 'no-access', 'not-found', 'failed'] as const) {
      const state: EditorOpenState = { kind };
      expect(phoneFieldPackHref(state, id), kind).toBeNull();
    }
  });

  it('the editor page sends both texts to the browser', () => {
    const sent = pageMessages('editor') as Record<string, unknown>;
    expect(sent['field.device.open_field_pack']).toBe('Open field pack');
    expect(sent['field.device.projects']).toBe('Projects');
  });
});
