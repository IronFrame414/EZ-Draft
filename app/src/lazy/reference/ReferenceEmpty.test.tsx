// EZD-922a (S11 States "Empty: no reference uploaded; prompt to upload DXF", "Unreadable file: error message with
// Upload again", "Offline: ... upload and export need network"; S11 Permissions "Upload reference: Upload references";
// vault/build/assumptions/EZD-922a.md Settled "Empty and error", "Offline"): the reference canvas with no reference
// drawn, rendered with the reference screen's own messages (what the browser has once the module has loaded).
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { screenSlice } from '../../server/messages/screen-messages';

const net = vi.hoisted(() => ({ online: true }));
vi.mock('../../lib/network/online', () => ({ useOnline: () => net.online }));

import { emptyStateOf, ReferenceEmpty } from './ReferenceEmpty';
import type { ReferenceListing } from './ReferencePart';

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={screenSlice('reference')}>
      {ui}
    </MessagesProvider>,
  );

const none: ReferenceListing = { references: [], converting: [] };
const failed: ReferenceListing = {
  references: [{ id: 'r1', status: 'failed', fileName: 'A-101 binary.dxf' }],
  converting: [],
};
// The opening tag of the element with this test id.
const tag = (html: string, testId: string) =>
  html.match(new RegExp(`<[a-z]+[^>]*data-testid="${testId}"[^>]*>`))?.[0] ?? '';
const card = (listing: ReferenceListing, canUpload = true) =>
  render(
    <ReferenceEmpty projectId="p1" listing={listing} canUpload={canUpload} onQueued={() => {}} />,
  );

describe('EZD-922a reference canvas with no reference drawn', () => {
  afterEach(() => {
    net.online = true;
  });

  it('which state: converting first, then a project whose every reference failed, else empty', () => {
    expect(emptyStateOf(none)).toEqual({ kind: 'empty' });
    expect(emptyStateOf(failed)).toEqual({ kind: 'unreadable', name: 'A-101 binary.dxf' });
    expect(emptyStateOf({ ...failed, converting: [{ jobId: 'j' }] })).toEqual({
      kind: 'converting',
    });
    // A ready reference with a failed one is drawn, not this card's.
    expect(
      emptyStateOf({
        references: [...failed.references, { id: 'r2', status: 'ready' }],
        converting: [],
      }),
    ).toEqual({ kind: 'empty' });
  });

  it('AC-EZD-922a-1 no reference: "No architect drawing yet" with "Upload DXF" (Upload references)', () => {
    const html = card(none);
    expect(html).toContain('data-reference-empty="empty"');
    expect(html).toContain('No architect drawing yet');
    expect(html).toMatch(/data-testid="reference-empty-upload"[^>]*>.*Upload DXF/);
    expect(html).not.toContain('Needs connection');
    expect(tag(html, 'reference-empty-upload')).not.toContain('disabled');
  });

  it('without Upload references there is no upload button', () => {
    const html = card(none, false);
    expect(html).toContain('No architect drawing yet');
    expect(html).not.toContain('reference-empty-upload');
    expect(html).not.toContain('reference-empty-input');
  });

  it('AC-EZD-922a-2 an unreadable file: "Couldn\'t read {name}." with "Upload again"', () => {
    const html = card(failed);
    expect(html).toContain('data-reference-empty="unreadable"');
    expect(html).toContain('Couldn&#x27;t read A-101 binary.dxf.');
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/data-testid="reference-empty-upload"[^>]*>.*Upload again/);
    expect(html).not.toContain('No architect drawing yet');
  });

  it('a conversion running shows "Converting…" and no upload button', () => {
    const html = card({ references: [], converting: [{ jobId: 'j' }] });
    expect(html).toContain('Converting…');
    expect(html).not.toContain('reference-empty-upload');
  });

  it('AC-EZD-922a-4 offline: Upload DXF and Upload again are off with "Needs connection"', () => {
    net.online = false;
    for (const listing of [none, failed]) {
      const html = card(listing);
      expect(tag(html, 'reference-empty-upload')).toContain('disabled=""');
      expect(html).toContain('Needs connection');
    }
  });

  it('the picker takes DXF and DWG (a DWG gets the DXF prompt)', () => {
    expect(tag(card(none), 'reference-empty-input')).toContain('accept=".dxf,.dwg"');
  });
});
