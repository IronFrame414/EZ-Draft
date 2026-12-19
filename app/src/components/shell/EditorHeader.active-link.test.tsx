// EZD-1987 (AC-EZD-1987-1; audit F10; S12 board: Plan underlined in the header): with `activeHref`, the active tab is a
// link back to the project's editor that keeps the active look; without it, every tab stays a button (EZD-011b).
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { EditorHeader, activeTabClick } from './EditorHeader';
import styles from './EditorHeader.module.css';

const fn = () => {};
const BASE = {
  projectsHref: '/',
  projectName: 'bravo',
  activeView: 'plan' as const,
  views: ['plan', 'sheets'] as const,
  onViewChange: fn,
};

function render(props: Partial<{ activeHref: string }>): string {
  return renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <EditorHeader {...BASE} {...props} />
    </MessagesProvider>,
  );
}

const nav = (html: string) => /<nav[\s\S]*?<\/nav>/.exec(html)![0];

describe('EZD-1987 EditorHeader activeHref', () => {
  it('renders the active tab as a link to the href with aria-current and the active class', () => {
    const html = nav(render({ activeHref: '/projects/abc' }));
    const link = /<a([^>]*)>([^<]*)<\/a>/.exec(html);
    expect(link).not.toBeNull();
    expect(link![2]).toBe('Plan');
    expect(link![1]).toContain('href="/projects/abc"');
    expect(link![1]).toContain('aria-current="page"');
    expect(link![1]).toContain(styles.tab);
    expect(link![1]).toContain(styles.active);
    // The other tab stays a button.
    expect([...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])).toEqual(['Sheets']);
  });

  it('without activeHref, no tab is a link', () => {
    const html = nav(render({}));
    expect(html).not.toContain('<a');
    expect([...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1])).toEqual([
      'Plan',
      'Sheets',
    ]);
  });
});

// EZD-2181 (AC-EZD-2181-3; audit 2026-12-17 N15 "The detail editor header's Plan tab is a plain link and reloads the
// app ... Plain fix: route it through appNavigate"): a plain press of the active tab goes through the router.
describe('EZD-2181 the active tab link hops in the app', () => {
  const press = (over: Partial<Parameters<typeof activeTabClick>[0]> = {}) => {
    const hops: string[] = [];
    let prevented = false;
    activeTabClick(
      {
        button: 0,
        metaKey: false,
        ctrlKey: false,
        shiftKey: false,
        altKey: false,
        defaultPrevented: false,
        preventDefault: () => {
          prevented = true;
        },
        ...over,
      },
      '/projects/abc',
      (href) => hops.push(href),
    );
    return { hops, prevented };
  };

  it('AC-EZD-2181-3: a plain left press goes to the href through the router, with no full load', () => {
    expect(press()).toEqual({ hops: ['/projects/abc'], prevented: true });
  });

  it('a press with Cmd, Ctrl, Shift or Alt, or a middle press, is left to the browser', () => {
    for (const over of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }])
      expect(press(over)).toEqual({ hops: [], prevented: false });
  });
});
