// EZD-2161 (AC-EZD-2161-2): the server's HTML of a closed menu. Before the page's code attaches, the trigger must be
// the browser's own button for an unseen popover, so a press in that gap is remembered (Menu.tsx header). The
// HTML Standard's popover rules give the expected markup: `popovertarget` on the button names the id of an
// element with the `popover` attribute (attribute names are not case-sensitive in HTML; React writes
// `popoverTarget`); `manual` so nothing but the button closes it. What the page does with a
// remembered press is proved in the browser (app/e2e/my-profile.spec.ts, "EZD-2161 account menu").
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Menu, MenuItem } from './Menu';

function html() {
  return renderToString(
    <Menu
      label="Account menu"
      trigger={<span>JB</span>}
      triggerClassName="t"
      triggerTestId="the-trigger"
      contentClassName="c"
      contentTestId="the-menu"
    >
      <MenuItem testId="the-item" onSelect={() => {}}>
        One
      </MenuItem>
    </Menu>,
  );
}

describe('EZD-2161 menu trigger before the page code attaches', () => {
  it('the trigger is a popover button for one empty, unseen manual popover', () => {
    const out = html();
    const button = /<button\b[^>]*>/.exec(out)?.[0] ?? '';
    expect(button).toContain('data-testid="the-trigger"');
    const target = /\bpopovertarget="([^"]+)"/i.exec(button)?.[1];
    expect(target).toBeTruthy();
    const marks = out.match(/<span\b[^>]*\bpopover="[^"]*"[^>]*>[\s\S]*?<\/span>/g) ?? [];
    expect(marks).toHaveLength(1);
    const mark = marks[0] as string;
    expect(mark).toContain(`id="${target}"`);
    expect(mark).toContain('popover="manual"');
    expect(mark).toContain('aria-hidden="true"');
    expect(mark).toMatch(/width:0;height:0/);
    expect(mark).toMatch(/><\/span>$/);
  });

  it('the closed menu is still one button, closed, with no menu content', () => {
    const out = html();
    expect(out.split('<button').length - 1).toBe(1);
    expect(out).toContain('aria-expanded="false"');
    expect(out).toContain('data-state="closed"');
    expect(out).not.toContain('data-testid="the-menu"');
    expect(out).not.toContain('role="menu"');
  });
});
