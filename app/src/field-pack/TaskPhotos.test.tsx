// EZD-2116 (AC-EZD-2116-2 "On the phone, the task row opens the same photos; photos still queued on that phone show
// from the device until they sync"; S17 Task row). Static markup, as TasksPanel.test.tsx; the taps and the device
// photos are covered by e2e/ezd-2116-task-photos.spec.ts. Expected values: the row's "{n} photos" is a button that
// opens the photos; one thumbnail per photo labelled "Photo {n} of {count}"; a queued photo is marked "Photo not
// uploaded yet"; offline, "Photos already sent show when you're online." (wording for Josh, assumptions EZD-2116).
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';
import { ALL_ROOMS } from './pack-view';
import { TaskPhotoGrid } from './TaskPhotos';
import { taskPhotoItems } from './task-photos';
import { TasksPanel } from './TasksPanel';

const P = '00000000-0000-4000-8000-0000000000aa';
const T = '00000000-0000-4000-8000-0000000000bb';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

const render = (ui: ReactElement, language: 'en' | 'es' = 'en') =>
  renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      {ui}
    </MessagesProvider>,
  );

const items = taskPhotoItems(
  P,
  T,
  [
    { changeId: A, at: '2026-12-14T09:00:00Z', url: 'https://storage.test/a.jpg?token=x' },
    { changeId: B, at: '2026-12-14T09:05:00Z', url: 'https://storage.test/b.png?token=y' },
  ],
  [{ changeId: C, photo: new Blob([new Uint8Array(4)], { type: 'image/jpeg' }) }],
);

describe('EZD-2116 task photos on the phone', () => {
  it('the photo count on a task row is a button that opens the photos', () => {
    const html = render(
      <TasksPanel
        tasks={[
          {
            id: T,
            roomId: null,
            room: 'Kitchen',
            phase: 'Demo',
            phasePosition: 0,
            position: 0,
            textEn: 'Remove upper cabinets',
            textEs: null,
            done: null,
            photos: 2,
          },
        ]}
        room={ALL_ROOMS}
        language="en"
        canPhoto={false}
        actions={null}
        projectId={P}
      />,
    );
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*data-testid="task-photos"[^>]*>.*2 photos<\/button>/);
  });

  it('AC-EZD-2116-2 one thumbnail per photo, synced ones first, a queued one marked not uploaded', () => {
    const html = render(<TaskPhotoGrid items={items} note={null} />);
    expect(html.match(/<li data-kind="(server|local)"/g)).toEqual([
      '<li data-kind="server"',
      '<li data-kind="server"',
      '<li data-kind="local"',
    ]);
    expect(html).toContain('aria-label="Photo 1 of 3"');
    expect(html).toContain('aria-label="Photo 3 of 3"');
    expect(html).toContain('src="https://storage.test/a.jpg?token=x"');
    expect(html).toContain('src="https://storage.test/b.png?token=y"');
    expect(html).toContain('Photo not uploaded yet');
  });

  it('offline: the queued photos show, with a line about the sent ones', () => {
    const html = render(<TaskPhotoGrid items={items.slice(2)} note="offline" />);
    expect(html.match(/<li data-kind/g)).toHaveLength(1);
    expect(html).toContain('Photos already sent show when you&#x27;re online.');
  });

  it('Spanish', () => {
    const html = render(<TaskPhotoGrid items={items.slice(0, 1)} note="failed" />, 'es');
    expect(html).toContain('aria-label="Foto 1 de 1"');
    expect(html).toContain('No se pudieron cargar las fotos.');
  });
});
