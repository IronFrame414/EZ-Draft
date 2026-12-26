// EZD-3135b AC-EZD-3135b-2 (2.5D build spec "Selections and materials"; ticket spec_ref "In the office the slot shows
// Approved with the date; if the slot's selection changes afterward it shows as not approved again because the
// approval names the selection id"; vault/build/assumptions/EZD-3135b.md). The Material section's markup through
// renderToStaticMarkup in the real office catalog, English, on the sample kitchen's cabinet; the selection change made
// through the model store as the section makes it (slotChange, one applyEdit). Expected values: the approval this file
// writes (Dec 24, 2026 at 15:00 UTC) and the ticket's rule, never a run of the code.
import { sampleKitchenModel } from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';
import { MessagesProvider } from '../../lib/messages';
import type { ObjectValue } from '../../lib/outbox/model-api';
import type { MaterialSelection } from '../../lib/selections/kinds';
import type { PickerState } from '../../lib/selections/selection-picker';
import { catalogFor } from '../../server/messages/catalog';
import { objectSlots, slotApprovedAt, slotChange, type SlotApproval } from '../materials/object-slots';
import { createModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { MaterialSectionView, approvalDate, readSlotApprovals } from './MaterialSection';

const PROJECT = '5b0c2d1e-3f4a-4b5c-8d6e-7f8091a2b3c4';
const OAK = '7e1d0c3b-2a4f-4b6e-9d8c-0f1e2a3b4c5d';
const WHITE = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const AT = '2026-12-24T15:00:00Z';

const row = (id: string, kind: MaterialSelection['kind'], name: string) =>
  ({
    id,
    projectId: PROJECT,
    sourceSelectionId: null,
    kind,
    name,
    data: {},
    createdAt: '2026-12-23T00:00:00Z',
    updatedAt: '2026-12-23T00:00:00Z',
  }) as unknown as MaterialSelection;

const READY: PickerState = {
  status: 'ready',
  project: [row(OAK, 'stone_slab', 'Calacatta slab'), row(WHITE, 'color', 'Alabaster')],
  company: [],
};

const kitchen = (): Map<string, ObjectValue> =>
  new Map(
    sampleKitchenModel().map((o) => [
      o.id,
      { type: o.type, schemaVersion: o.schema_version, data: o.data as Record<string, unknown> },
    ]),
  );

const idOf = (objects: Objects, type: string) => [...objects].find(([, v]) => v.type === type)![0];

const view = (objects: Objects, id: string, approvals: readonly SlotApproval[]) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <MaterialSectionView
        slots={objectSlots(objects, id)}
        objectId={id}
        approvals={approvals}
        state={READY}
        canEdit
        open
      />
    </MessagesProvider>,
  );

const approvedOf = (html: string) =>
  elements(html, 'inspector-material-slot').flatMap((li) => {
    const slot = attr(li.attrs, 'data-slot');
    const found = elements(li.inner, 'inspector-material-approved');
    return found.length === 0 ? [] : [[slot, textOf(found[0]!.inner)]];
  });

describe('EZD-3135b the approved state in the office Material section', () => {
  it('AC-EZD-3135b-2 an approved slot shows Approved with the date; the other slots show none', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', WHITE)!]);
    store.applyEdit([slotChange(store.getState().objects, id, 'box', OAK)!]);
    const approvals: SlotApproval[] = [{ objectId: id, slotKey: 'fronts', selectionId: WHITE, approvedAt: AT }];
    const html = view(store.getState().objects, id, approvals);
    expect(approvedOf(html)).toEqual([['fronts', `Approved ${approvalDate(AT)}`]]);
    expect(approvalDate(AT, 'UTC')).toBe('Dec 24, 2026');
  });

  it('AC-EZD-3135b-2 after the slot’s selection is changed it is not approved; back to the approved one it is again', () => {
    const store = createModelStore({ objects: kitchen() });
    const id = idOf(store.getState().objects, 'cabinet_box');
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', WHITE)!]);
    const approvals: SlotApproval[] = [{ objectId: id, slotKey: 'fronts', selectionId: WHITE, approvedAt: AT }];
    expect(approvedOf(view(store.getState().objects, id, approvals))).toHaveLength(1);
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', OAK)!]);
    expect(approvedOf(view(store.getState().objects, id, approvals))).toEqual([]);
    store.applyEdit([slotChange(store.getState().objects, id, 'fronts', null)!]);
    expect(approvedOf(view(store.getState().objects, id, approvals))).toEqual([]);
    store.undo();
    store.undo();
    expect(approvedOf(view(store.getState().objects, id, approvals))).toHaveLength(1);
  });

  it('an approval of another object or slot does not mark this one', () => {
    const slot = { key: 'fronts', selectionId: WHITE };
    const other = '00000000-0000-4000-8000-000000000009';
    expect(slotApprovedAt([{ objectId: other, slotKey: 'fronts', selectionId: WHITE, approvedAt: AT }], OAK, slot)).toBeNull();
    expect(slotApprovedAt([{ objectId: OAK, slotKey: 'box', selectionId: WHITE, approvedAt: AT }], OAK, slot)).toBeNull();
    expect(slotApprovedAt([{ objectId: OAK.toUpperCase(), slotKey: 'fronts', selectionId: WHITE, approvedAt: AT }], OAK, slot)).toBe(AT);
  });

  it('reads GET /api/projects/<id>/surface-approvals; a failed read gives no approval', async () => {
    const urls: string[] = [];
    const ok = async (url: string) => {
      urls.push(url);
      return Response.json({
        approvals: [{ objectId: OAK, slotKey: 'fronts', selectionId: WHITE, approvedAt: AT }, { objectId: 3 }],
      });
    };
    expect(await readSlotApprovals(ok, PROJECT)).toEqual([
      { objectId: OAK, slotKey: 'fronts', selectionId: WHITE, approvedAt: AT },
    ]);
    expect(urls).toEqual([`/api/projects/${PROJECT}/surface-approvals`]);
    expect(await readSlotApprovals(async () => Response.json({}, { status: 403 }), PROJECT)).toEqual([]);
    expect(
      await readSlotApprovals(async () => {
        throw new Error('offline');
      }, PROJECT),
    ).toEqual([]);
  });
});
