// EZD-1410 (S17 Tab: Photo "Camera capture, then tap the plan to pin, then add a note. Hidden without Photo notes";
// Photo pin "Tap opens photo + note"; Layers "Photo pins"; vault/build/assumptions/EZD-1410.md Settled "Capture and
// pin", "Photo pins layer", "Wording for Josh": "Take photo"; "Tap the plan to place the pin"; "Add a note"; "Save
// pin"; "Photo not uploaded yet" with Retry; Spanish for all). Static markup, as the other field pack component tests;
// the taps, the queue and the sync are covered by e2e/field-pack-photo.spec.ts (AC-EZD-1410-1). The seeded kitchen
// (plan/test-model.ts) is on floor F1.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { ToastProvider } from '../components/states/ToastProvider';
import { MessagesProvider } from '../lib/messages';
import { catalogFor } from '../server/messages/catalog';
import { FieldPackView } from './FieldPackView';
import { photoPanelModule } from './LazyPart';
import { PhotoPanel } from './PhotoPanel';
import { PhotoPinSheet } from './PhotoPinSheet';
import type { PlanPin } from './photo-pins';
import { DEFAULT_LAYERS, toggleLayer } from './plan-layers';
import { FieldPlan } from './plan/FieldPlan';
import { fieldPlanData } from './plan/plan-drawing';
import { ROOM, seededStored } from './plan/test-model';
import type { FieldPack, FieldPackView as PackData } from './types';

const objects = seededStored();
const plan = fieldPlanData(objects, {});
const PROJECT = 'b1111111-1111-4111-8111-111111111111';
const ISSUE = 'b2222222-2222-4222-8222-222222222222';
const PIN = 'b3333333-3333-4333-8333-333333333333';
const CHANGE = 'b4444444-4444-4444-8444-444444444444';

const PACK: FieldPack = {
  issueId: ISSUE,
  revision: { kind: 'version', no: 2 },
  issuedAt: '2026-12-08T15:00:00Z',
  note: null,
  rooms: [{ id: ROOM, name: 'Kitchen' }],
  openTasks: 0,
  tasks: [],
  model: { objects, finishNames: {}, plan },
  pins: [
    {
      id: PIN,
      changeId: CHANGE,
      xy: { x: 30, y: 18 },
      roomId: ROOM,
      note: 'Outlet behind the fridge',
      photo: true,
      by: 'Ana',
      at: '2026-12-09T14:30:00+00:00',
    },
  ],
};

const serverPin: PlanPin = {
  key: PIN,
  xy: { x: 30, y: 18 },
  roomId: ROOM,
  note: 'Outlet behind the fridge',
  source: { kind: 'server', pinId: PIN, photo: true },
};
const localPin: PlanPin = {
  key: CHANGE,
  xy: { x: 60, y: 40 },
  roomId: ROOM,
  note: 'Cracked tile',
  source: { kind: 'local', changeId: CHANGE, photo: new Blob(['x'], { type: 'image/jpeg' }), state: 'queued' },
};

function wrap(node: React.ReactNode, language: 'en' | 'es' = 'en'): string {
  return renderToStaticMarkup(
    <MessagesProvider language={language} messages={catalogFor('field', language)}>
      <ToastProvider>{node}</ToastProvider>
    </MessagesProvider>,
  );
}

const photo = { blob: new Blob(['x'], { type: 'image/jpeg' }), ext: 'jpg' as const, name: 'IMG_0042.jpg' };
const panel = (p: Partial<Parameters<typeof PhotoPanel>[0]> = {}, language: 'en' | 'es' = 'en') =>
  wrap(
    <PhotoPanel
      pack={PACK}
      projectId={PROJECT}
      room={ROOM}
      layers={DEFAULT_LAYERS}
      onToggle={() => {}}
      pins={[serverPin]}
      {...p}
    />,
    language,
  );

const pinsIn = (html: string) => html.match(/data-testid="photo-pin"/g)?.length ?? 0;

beforeAll(() => photoPanelModule.load());

describe('EZD-1410 Photo tab', () => {
  it('opens on Take photo: a camera input taking JPEG, PNG and HEIC, the plan, no note or Save yet', () => {
    const html = panel();
    expect(html).toContain('data-step="take"');
    expect(html).toContain('Take photo');
    const input = /<input[^>]*data-testid="photo-input"[^>]*>/.exec(html)?.[0] ?? '';
    expect(input).toContain('type="file"');
    expect(input).toContain('capture="environment"');
    expect(input).toContain('image/jpeg');
    expect(input).toContain('image/png');
    expect(input).toContain('image/heic');
    expect(html).toContain('data-testid="photo-svg"');
    expect(html).toContain('data-testid="layers-button"');
    expect(html).not.toContain('Tap the plan to place the pin');
    expect(html).not.toContain('data-testid="photo-save"');
    expect(html).not.toContain('data-testid="photo-note"');
  });

  it('after the photo: the hint says to tap the plan; still no Save until the pin is placed', () => {
    const html = panel({ initial: { photo, at: null } });
    expect(html).toContain('data-step="place"');
    expect(html).toContain('IMG_0042.jpg');
    expect(html).toContain('Tap the plan to place the pin');
    expect(html).not.toContain('data-testid="photo-save"');
  });

  it('after the tap: the pin where tapped, then the optional note and Save pin', () => {
    const html = panel({ initial: { photo, at: { x: 30, y: 18 } } });
    expect(html).toContain('data-step="note"');
    expect(html).toMatch(/data-testid="photo-pin-draft"[^>]*data-x="30"[^>]*data-y="18"/);
    expect(html).toContain('Add a note');
    expect(html).toContain('Save pin');
    expect(html).not.toContain('Tap the plan to place the pin');
  });

  it('the pins already placed are drawn while Photo pins is on, and not when it is off', () => {
    expect(pinsIn(panel())).toBe(1);
    expect(pinsIn(panel({ layers: toggleLayer(DEFAULT_LAYERS, 'photo_pins') }))).toBe(0);
  });

  it('Spanish for all', () => {
    expect(panel({}, 'es')).toContain('Tomar foto');
    const html = panel({ initial: { photo, at: null } }, 'es');
    expect(html).toContain('Toca el plano para colocar la marca');
    const note = panel({ initial: { photo, at: { x: 1, y: 1 } } }, 'es');
    expect(note).toContain('Agregar una nota');
    expect(note).toContain('Guardar marca');
  });
});

describe('EZD-1410 Photo pins on the Plan tab', () => {
  const plan1 = (layers = DEFAULT_LAYERS, pins: readonly PlanPin[] = [serverPin, localPin]) =>
    wrap(<FieldPlan plan={plan} room={ROOM} layers={layers} pins={pins} onPin={() => {}} />);

  it('each pin on the shown floor is a button named Photo pin; a queued one is marked so', () => {
    const html = plan1();
    expect(pinsIn(html)).toBe(2);
    expect(html).toMatch(/data-testid="photo-pin" data-pin="b3333333[^>]*role="button"[^>]*aria-label="Photo pin"/);
    expect(html).toMatch(/data-pin="b4444444[^"]*" data-state="queued"/);
    expect(html).toMatch(/data-pin="b3333333[^"]*" data-state="synced"/);
  });

  it('the Photo pins switch off hides them', () => {
    expect(pinsIn(plan1(toggleLayer(DEFAULT_LAYERS, 'photo_pins')))).toBe(0);
  });

  it("a pin of a room on another floor is not drawn on this one", () => {
    const elsewhere: PlanPin = { ...serverPin, key: 'x', roomId: 'c9999999-9999-4999-8999-999999999999' };
    // An unknown room counts as the first floor (F1), the one shown; a room the plan lists on another floor is left out.
    const other = { ...plan, rooms: [...plan.rooms, { ...plan.rooms[0]!, id: 'c8888888-8888-4888-8888-888888888888', level: 'f2' }] };
    const html = wrap(
      <FieldPlan
        plan={other}
        room={ROOM}
        layers={DEFAULT_LAYERS}
        pins={[elsewhere, { ...serverPin, key: 'y', roomId: 'c8888888-8888-4888-8888-888888888888' }]}
      />,
    );
    expect(pinsIn(html)).toBe(1);
    expect(html).toContain('data-pin="x"');
  });
});

describe('EZD-1410 photo pin sheet', () => {
  it('a synced pin opens its photo (read through the pin photo route) and its note', () => {
    const html = wrap(<PhotoPinSheet pin={serverPin} projectId={PROJECT} onClose={() => {}} onRetry={() => {}} />);
    expect(html).toContain('role="dialog"');
    expect(html).toContain(`src="/api/projects/${PROJECT}/field-pins/${PIN}/photo"`);
    expect(html).toContain('Outlet behind the fridge');
    expect(html).not.toContain('Photo not uploaded yet');
  });

  it('a pin still on this phone shows its own photo and "Photo not uploaded yet" with Retry', () => {
    const html = wrap(<PhotoPinSheet pin={localPin} projectId={PROJECT} onClose={() => {}} onRetry={() => {}} />);
    expect(html).toContain('data-testid="photo-pin-photo"');
    expect(html).not.toContain('/field-pins/');
    expect(html).toContain('Cracked tile');
    expect(html).toMatch(/Photo not uploaded yet <button[^>]*>Retry<\/button>/);
  });

  it('Spanish', () => {
    const html = wrap(<PhotoPinSheet pin={localPin} projectId={PROJECT} onClose={() => {}} onRetry={() => {}} />, 'es');
    expect(html).toContain('La foto aún no se ha subido');
    expect(html).toContain('Marca de foto');
  });
});

describe('EZD-1410 the field pack', () => {
  const data: PackData = { projectName: 'Kitchen remodel', clientName: 'Hendricks', pack: PACK };
  const view = (canPhoto: boolean, initialTab: 'plan' | 'photo' = 'plan') =>
    wrap(
      <FieldPackView data={data} language="en" canPhoto={canPhoto} projectId={PROJECT} initialTab={initialTab} />,
    );

  it('the Photo tab shows with Photo notes and opens the Photo panel', () => {
    expect(view(true)).toContain('data-tab="photo"');
    expect(view(true, 'photo')).toContain('data-testid="photo-panel"');
  });

  it('the Photo tab is hidden without Photo notes', () => {
    const html = view(false, 'photo');
    expect(html).not.toContain('data-tab="photo"');
    expect(html).not.toContain('data-testid="photo-panel"');
  });

  it("the Plan tab draws the pack's pins", () => {
    expect(pinsIn(view(false))).toBe(1);
  });
});
