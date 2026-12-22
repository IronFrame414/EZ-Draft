// EZD-3154 (AC-EZD-3154-3): the start of wall detection on a plan image underlay, rendered in the real office
// catalog, English. Radix is mocked as in ScaleCalibrationDialog.test.tsx so the dialog renders in place. With a
// scale both Hand sketch and Drawn to scale are offered (Drawn to scale chosen); without one only Hand sketch is, with
// the line that sends the user to set the scale and its Set scale button. The posts are in lib/imports/layout-detect
// tests.
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('radix-ui', async () => {
  const React = await import('react');
  type P = Record<string, unknown> & { children?: ReactNode };
  const part = (tag: string) => {
    const Part = (props: P) => {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(props)) {
        if (k === 'className' || k === 'lang' || k.startsWith('data-')) out[k] = v;
      }
      return React.createElement(tag, out, props.children);
    };
    return Part;
  };
  const pass = (props: P) => React.createElement(React.Fragment, null, props.children);
  return {
    Dialog: {
      Root: pass,
      Portal: pass,
      Overlay: part('div'),
      Content: part('div'),
      Title: part('h2'),
      Description: part('p'),
    },
  };
});

import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { LayoutDetectDialog } from './LayoutDetectDialog';

const render = (hasScale: boolean) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <LayoutDetectDialog
        projectId="p"
        sourceFileId="f"
        name="sketch.png"
        hasScale={hasScale}
        onSetScale={() => {}}
        onClose={() => {}}
      />
    </MessagesProvider>,
  );

const modes = (html: string) => elements(html, 'layout-detect-mode').map((m) => attr(m.attrs, 'data-mode'));

describe('EZD-3154 Detect walls start', () => {
  it('AC-EZD-3154-3: with a scale, Hand sketch and Drawn to scale are offered', () => {
    const html = render(true);
    expect(textOf(elements(html, 'layout-detect')[0]!.inner)).toContain('Detect walls from sketch.png');
    expect(modes(html)).toEqual(['hand_sketch', 'to_scale']);
    expect(elements(html, 'layout-detect-mode').map((m) => textOf(m.inner))).toEqual([
      'Hand sketch Lengths come from the written dimensions.',
      'Drawn to scale A wall with no written dimension is measured with the scale.',
    ]);
    expect(html).toMatch(/checked="" value="to_scale"/);
    expect(elements(html, 'layout-detect-no-scale')).toHaveLength(0);
  });

  it('AC-EZD-3154-3: without a scale, Drawn to scale is not offered and the user is sent to set the scale', () => {
    const html = render(false);
    expect(modes(html)).toEqual(['hand_sketch']);
    const line = elements(html, 'layout-detect-no-scale');
    expect(line).toHaveLength(1);
    expect(textOf(line[0]!.inner)).toContain(
      'To read it as drawn to scale, set the scale from one known dimension first.',
    );
    expect(textOf(elements(html, 'layout-detect-set-scale')[0]!.inner)).toBe('Set scale');
  });
});
