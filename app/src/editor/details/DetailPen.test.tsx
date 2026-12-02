// EZD-816 (S10 Tool: Freehand pen "Hold, or toggle, to keep the raw stroke"; vault/build/assumptions/EZD-816.md
// Settled: a "Keep raw" switch on the tool bar): the switch shows on the tool bar with the Pen on, off at first, and
// not with another tool or in view only. Markup in the real office catalog, English.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { newDetailData } from '@ezdraft/geometry';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { DetailCanvas } from './DetailCanvas';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const detail = newDetailData({
  number: 3,
  title: 'Floating shelf at range wall',
  scale: '1-1/2',
  start: 'blank',
  layerId: '22222222-2222-4222-8222-222222222222',
  layerName: 'Layer 1',
});

const keepRaw = (html: string) =>
  /<button[^>]*role="switch"[^>]*aria-checked="(true|false)"[^>]*>(?:(?!<\/button>).)*Keep raw/.exec(
    html,
  );

describe('EZD-816 Pen Keep raw switch', () => {
  it('shows on the tool bar, off, while the Pen is on', () => {
    const html = render(
      <DetailCanvas detail={detail} tool="pen" onTool={() => {}} edit={() => {}} />,
    );
    const m = keepRaw(html);
    expect(m).not.toBeNull();
    expect(m?.[1]).toBe('false');
    // Inside the Detail tools tool bar, after the tools.
    const bar = html.slice(
      html.indexOf('aria-label="Detail tools"'),
      html.indexOf('data-testid="detail-nts"'),
    );
    expect(bar).toContain('Keep raw');
    expect(bar.indexOf('Keep raw')).toBeGreaterThan(bar.indexOf('>Break<'));
  });

  it('does not show with another tool, no tool, or in view only', () => {
    expect(render(<DetailCanvas detail={detail} tool="line" onTool={() => {}} />)).not.toContain(
      'Keep raw',
    );
    expect(render(<DetailCanvas detail={detail} tool={null} onTool={() => {}} />)).not.toContain(
      'Keep raw',
    );
    expect(render(<DetailCanvas detail={detail} tool="pen" />)).not.toContain('Keep raw');
  });
});
