// EZD-922b (S12 States "Loading: progress bar with lines read while reading the order report"; "Offline"; AC-EZD-922b-2
// "reading an order report shows progress"; vault/build/assumptions/EZD-922b.md Settled "Numbers for tests" "the bar
// reads the job's percent"): the open order report's card for each read state. Rendered in the real office catalog,
// English. The held job and its live percent are the e2e's (supplier-states.spec.ts).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import type { ReportReadState } from '../../lib/supplier/report-read';
import { catalogFor } from '../../server/messages/catalog';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { OrderReportView, withPercent } from './OrderReportCard';
import { followReportRead } from './report-read-client';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const file = { id: 'f1', originalName: '2020_order_report.pdf', linesRead: 0 };

const view = (
  read: ReportReadState | null,
  opts: { canRead?: boolean; online?: boolean; linesRead?: number } = {},
) =>
  render(
    <OrderReportView
      projectId="p1"
      file={{ ...file, linesRead: opts.linesRead ?? 0 }}
      read={read}
      canRead={opts.canRead ?? true}
      online={opts.online ?? true}
      starting={false}
      onRead={() => {}}
    />,
  );

const one = (html: string, id: string) => {
  const found = elements(html, id);
  expect(found).toHaveLength(1);
  return found[0]!;
};

describe('EZD-922b order report card', () => {
  it('while the report is read, the bar reads the job percent', () => {
    const html = view({ status: 'running', jobId: 'j1', percent: 40 });
    expect(textOf(one(html, 'supplier-reading-report').inner)).toBe('Reading the order report…');
    const bar = one(html, 'supplier-report-progress');
    expect(bar.tag).toBe('progress');
    expect(attr(bar.attrs, 'value')).toBe('40');
    expect(attr(bar.attrs, 'max')).toBe('100');
    expect(textOf(one(html, 'supplier-report-percent').inner)).toBe('40%');
    expect(elements(html, 'supplier-read-report')).toHaveLength(0);
  });

  it('a report not read yet offers Read order report, off offline with Needs connection', () => {
    const html = view({ status: 'none' });
    expect(attr(one(html, 'supplier-read-report').attrs, 'disabled')).toBeNull();
    expect(elements(html, 'supplier-read-report-offline')).toHaveLength(0);
    const offline = view({ status: 'none' }, { online: false });
    expect(attr(one(offline, 'supplier-read-report').attrs, 'disabled')).not.toBeNull();
    expect(textOf(one(offline, 'supplier-read-report-offline').inner)).toBe('Needs connection');
  });

  it('without Edit model and See company costs Read order report is off', () => {
    const html = view({ status: 'none' }, { canRead: false });
    expect(attr(one(html, 'supplier-read-report').attrs, 'disabled')).not.toBeNull();
  });

  it('a finished read with no confirmed lines links to Import review', () => {
    const html = view({ status: 'done', jobId: 'j1' });
    expect(attr(one(html, 'supplier-report-review').attrs, 'href')).toBe('/projects/p1/import/j1');
    // A cancelled review leaves the job done with no lines: Read order report is offered again.
    expect(attr(one(html, 'supplier-read-report').attrs, 'disabled')).toBeNull();
  });

  it('a failed read says so and offers the read again', () => {
    const html = view({ status: 'failed', jobId: 'j1' });
    expect(textOf(one(html, 'supplier-report-failed').inner)).toBe(
      'Couldn&#x27;t read the order report. Try again.',
    );
    expect(elements(html, 'supplier-read-report')).toHaveLength(1);
  });

  it('a report with confirmed lines shows how many (board "22 lines read")', () => {
    const html = view({ status: 'done', jobId: 'j1' }, { linesRead: 22 });
    expect(textOf(one(html, 'supplier-report-lines').inner)).toBe('22 lines read');
    expect(elements(html, 'supplier-report-review')).toHaveLength(0);
  });

  // EZD-2099 (AC-EZD-2099-2): the card shows 40; the job moves to 70 before the live channel has joined, so no
  // message carries it; the read made when the stubbed channel reports the join moves the bar to 70.
  it('AC-EZD-2099-2 a job moved from 40 to 70 before the join shows 70 right after the join, with no live message', async () => {
    let read: ReportReadState | null = { status: 'running', jobId: 'j1', percent: 40 };
    expect(attr(one(view(read), 'supplier-report-progress').attrs, 'value')).toBe('40');

    let reportJoined: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      reportJoined = resolve;
    });
    const messages: string[] = [];
    const channel = async () => ({
      handle: {
        on: (event: string) => {
          messages.push(event);
          return () => {};
        },
        onResync: () => () => {},
        ready,
      } as never,
      release: () => {},
    });
    let job: ReportReadState = { status: 'running', jobId: 'j1', percent: 40 };
    let reads = 0;
    const fetchImpl = async () => {
      reads += 1;
      return new Response(JSON.stringify({ read: job }), { status: 200 });
    };
    const follow = followReportRead(
      'p1',
      'f1',
      'j1',
      (percent) => {
        read = withPercent(read, 'j1', percent);
      },
      { fetchImpl: fetchImpl as never, channel },
    );
    const turn = () => new Promise((r) => setTimeout(r, 0));
    await turn();
    job = { status: 'running', jobId: 'j1', percent: 70 };
    await turn();
    // Not joined yet: nothing was read, the bar still reads 40.
    expect(reads).toBe(0);
    expect(attr(one(view(read), 'supplier-report-progress').attrs, 'value')).toBe('40');

    reportJoined();
    await turn();
    await turn();
    expect(reads).toBe(1);
    // The follow listens for job.progress, but none was sent.
    expect(messages).toEqual(['job.progress']);
    const html = view(read);
    expect(attr(one(html, 'supplier-report-progress').attrs, 'value')).toBe('70');
    expect(textOf(one(html, 'supplier-report-percent').inner)).toBe('70%');
    follow.stop();
  });

  it('EZD-2099 a percent for another job, or after the read ended, does not move the bar', () => {
    const running: ReportReadState = { status: 'running', jobId: 'j1', percent: 40 };
    expect(withPercent(running, 'j2', 70)).toEqual(running);
    const done: ReportReadState = { status: 'done', jobId: 'j1' };
    expect(withPercent(done, 'j1', 70)).toEqual(done);
    expect(withPercent(null, 'j1', 70)).toBeNull();
  });
});
