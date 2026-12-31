// EZD-120a Build step 7 (vault/plans/EZD-120a.md Decided "Route order", "Error mapping", "Event"; section 3;
// AC-EZD-120a-1 to -3, -5, -6): save a batch of changed objects to the working copy. Order: 401, 403 (no Edit
// model switch), 404 (a malformed id or a project out of scope), 400 (bad JSON or body), then `save_objects`
// under the member's session (it checks the switch and scope again). 200 `{ objects }`; 409 for a stale lock
// generation or a sequence conflict. `model.saved` is emitted only on a save; a failed emit is reported
// (EZD-283) and does not fail the save.
// EZD-205b Build step 10 (vault/plans/EZD-205b.md Decided "Emit"; S02 Events; Q-0570): after `model.saved`, one
// `room.closure_overridden` per room whose closure override is new or changed, in change order; a failed emit is
// reported and does not fail the save.
// EZD-299a Build step 9 (vault/plans/EZD-299a.md Decided D-Order, D-Resolves; Q-0626): after the body is parsed, a
// save from an older app build is 409 `app_outdated` with the server's build in `x-ezdraft-app-build`; a save
// naming `resolves` answers which recorded refused changes it removed.
// EZD-5605 (vault/plans/EZD-5605.md D-Marker): a save with `assistant: true` also emits `model.ai_change_accepted`
// after `model.saved`.
// EZD-215 (07 Q-0708): after the closure events, `wall.engineer_required` and `wall.engineer_note_attached` for the
// engineer notes the save raised.
// EZD-409 (S04 Events emitted "cabinet_schedule.updated (new)"): last, one `cabinet_schedule.updated` when the save
// wrote any cabinet object. A removed member always comes with its run's new row lists, so the run's id stands for it.
// EZD-1009 (S07 Events emitted; AC-EZD-1009-3; vault/build/assumptions.md EZD-1009): after that, one event per saved
// design option, in change order: `design_option.created` for a new object (base seq 0, the save's own new-object
// rule), else `design_option.updated` (a status change included). The three-per-group limit is the database's
// deferred check (20261121183700), answered 400 invalid_input like any refused save.
// EZD-801 (S10 Events emitted; vault/build/assumptions/EZD-801.md "detail.created / detail.updated"): last, one event
// per saved detail, in change order: `detail.created` for a new object (base seq 0), else `detail.updated`.
// EZD-810 (S10 Events emitted "detail.placed (new): detail id, sheet number, callout locations"; vault/build/assumptions/
// EZD-810.md Settled "Creates the callout"): a save holding a placed detail first reads the placements stored for those
// details and the permit set's paper (one read each, together, only then); after the detail events, one
// `detail.placed` per saved detail whose placement is new or moved, with its title bubble's place on the sheet
// (lib/sheets/detail-sheet.ts detailCalloutAt). A failed read sends no detail.placed and does not fail the save.
// EZD-813 (S10 Events emitted "detail.extruded (new)"; phase-08 EZD-813 row): a save holding a detail with extrusions
// first reads the extrusions stored for those details (one read, started with the placement reads); after the
// detail.placed events, one `detail.extruded` per extrusion that is new or whose length changed, with its profile
// shape and length. A failed read sends no detail.extruded and does not fail the save.
// EZD-1608 (S09 Decision 6): after the save, the price snapshot of each catalog item the save links to the project.
import { SHEET_SIZES, type DesignOptionData, type DetailData, type SheetSize } from '@ezdraft/geometry';
import { defaultSheetSetData } from '../../../../../lib/sheets/sheet-set';
import { detailCalloutAt } from '../../../../../lib/sheets/detail-sheet';
import { z } from 'zod';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { errorType } from '../../../../../server/errors/fingerprint';
import { reportError } from '../../../../../server/errors/report';
import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { emit } from '../../../../../server/events';
import { parseSaveRequest, saveObjects } from '../../../../../server/model/model';
import { linkedCatalogItemIds, snapshotLinkedItems } from '../../../../../server/catalog/price-snapshot';
import { APP_BUILD_HEADER, appBuild, isOlderBuild } from '../../../../../lib/app-version';
import { MEMBERSHIP_HEADER } from '../../../../../lib/outbox/outbox';
import {
  getPermissionContext,
  requireApiPermission,
  requirePermission,
} from '../../../../../server/permissions';
import { endedSessionResponse } from '../../../../../server/auth/ended-session';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/projects/[id]/objects';
const EMIT_FAILED = 'model_saved_event_failed';
const CLOSURE_EMIT_FAILED = 'room_closure_overridden_event_failed';
const AI_EMIT_FAILED = 'model_ai_change_accepted_event_failed';
const ENGINEER_EMIT_FAILED = 'wall_engineer_event_failed';
const CABINET_EMIT_FAILED = 'cabinet_schedule_updated_event_failed';
const OPTION_EMIT_FAILED = 'design_option_event_failed';
const DETAIL_EMIT_FAILED = 'detail_event_failed';
const PLACED_READ_FAILED = 'detail_placed_read_failed';
const EXTRUDED_READ_FAILED = 'detail_extruded_read_failed';
const SNAPSHOT_FAILED = 'price_snapshot_failed';

// EZD-813: stored extrusions as profile shape id → length (anything else stored is left out).
const extrusionLengths = (v: unknown): Map<string, number> => {
  const out = new Map<string, number>();
  if (!Array.isArray(v)) return out;
  for (const e of v as { profileShapeId?: unknown; length?: unknown }[]) {
    if (typeof e?.profileShapeId === 'string' && typeof e.length === 'number')
      out.set(e.profileShapeId.toLowerCase(), e.length);
  }
  return out;
};

// A placement as a comparable key ('' for none).
const placementKey = (p: unknown): string => {
  if (typeof p !== 'object' || p === null) return '';
  const { sheet, position } = p as { sheet?: unknown; position?: { x?: unknown; y?: unknown } };
  return JSON.stringify([sheet, position?.x, position?.y]);
};

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    // EZD-120d Decided "Membership check": a save from a device whose signed-in person is not the one that
    // queued it is refused before anything else.
    const ctx = await getPermissionContext();
    if (ctx !== null && request.headers.get(MEMBERSHIP_HEADER) !== ctx.membershipId) {
      return fail(401, 'not_signed_in');
    }
    const p = await requireApiPermission('edit_model');
    if (p instanceof Response) return p;
    if (!z.uuid().safeParse(id).success) return fail(404, 'project_not_found');
    const denied = requirePermission(p.ctx, 'edit_model', { projectId: id });
    if (denied) return denied;

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const req = parseSaveRequest(raw);
    if (req === null) return fail(400, 'invalid_input');

    // EZD-299a Decided D-Order (Q-0626): a save from an older app build is refused before anything is written.
    if (isOlderBuild(request.headers.get(APP_BUILD_HEADER), appBuild())) {
      return Response.json(
        { error: { code: 'app_outdated', message_key: 'error.app_outdated' } },
        { status: 409, headers: { ...headers, [APP_BUILD_HEADER]: String(appBuild()) } },
      );
    }

    const client = createSessionClient();
    // EZD-810: the stored placements of the placed details this save holds, and the permit set's paper; null when
    // the save holds none or the read failed.
    const placing = req.changes.flatMap((c) =>
      !c.deleted && c.type === 'detail' && (c.data as Partial<DetailData>).placement != null ? [c] : [],
    );
    // EZD-813: the details this save holds that have extrusions; their stored extrusions are read alongside the
    // placement reads (started here, awaited after them).
    const extruding = req.changes.flatMap((c) =>
      !c.deleted && c.type === 'detail' && ((c.data as Partial<DetailData>).extrusions?.length ?? 0) > 0
        ? [c]
        : [],
    );
    const extrudedRead =
      extruding.length === 0
        ? null
        : client
            .from('model_object')
            .select('object_id, extrusions:data->extrusions')
            .eq('project_id', id)
            .eq('deleted', false)
            .in(
              'object_id',
              extruding.map((c) => c.id),
            )
            .then((r) => r);
    let placedBefore: { stored: Map<string, string>; size: SheetSize } | null = null;
    if (placing.length > 0) {
      const [prior, sets] = await Promise.all([
        client
          .from('model_object')
          .select('object_id, placement:data->placement')
          .eq('project_id', id)
          .eq('deleted', false)
          .in(
            'object_id',
            placing.map((c) => c.id),
          ),
        client
          .from('model_object')
          .select('size:data->>size')
          .eq('project_id', id)
          .eq('type', 'sheet_set')
          .eq('deleted', false)
          .eq('data->>kind', 'permit')
          .order('object_id')
          .limit(1),
      ]);
      if (prior.error || sets.error) {
        try {
          await reportError(new Error(PLACED_READ_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(prior.error ?? sets.error) },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      } else {
        const size = sets.data[0]?.size;
        placedBefore = {
          stored: new Map(prior.data.map((r) => [r.object_id.toLowerCase(), placementKey(r.placement)])),
          // EZD-3088a: any of the three sizes; with no stored set, the default (11x17).
          size: SHEET_SIZES.find((s) => s === size) ?? defaultSheetSetData('permit').size,
        };
      }
    }

    // EZD-813: object id → its stored extrusions; null when the save holds none or the read failed.
    let extrudedBefore: Map<string, Map<string, number>> | null = null;
    if (extrudedRead !== null) {
      const prior = await extrudedRead;
      if (prior.error) {
        try {
          await reportError(new Error(EXTRUDED_READ_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(prior.error) },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      } else {
        extrudedBefore = new Map(
          prior.data.map((r) => [r.object_id.toLowerCase(), extrusionLengths(r.extrusions)]),
        );
      }
    }

    const result = await saveObjects(client, id, req, p.session.appUserId);
    if (!result.ok) {
      switch (result.code) {
        case 'permission_denied':
          return fail(403, 'permission_denied', 'error.not_authorized');
        case 'project_not_found':
          return fail(404, 'project_not_found');
        case 'invalid_input':
          return fail(400, 'invalid_input');
        case 'invalid_object':
          // EZD-202 section 3: the refused objects and why, under the invalid-input wording.
          return Response.json(
            {
              error: { code: 'invalid_object', message_key: 'error.invalid_input' },
              invalid: result.invalid,
            },
            { status: 400, headers },
          );
        case 'stale_lock_epoch':
          return fail(409, 'stale_lock_epoch', 'error.stale_lock_epoch');
        case 'save_conflict':
          return Response.json(
            {
              error: { code: 'save_conflict', message_key: 'error.save_conflict' },
              conflicts: result.conflicts,
            },
            { status: 409, headers },
          );
      }
    }

    // EZD-1608 (S09 Decision 6; vault/build/assumptions/EZD-1608.md Settled "When the snapshot is taken"): the save is
    // committed; each catalog item it links to the project gets its price snapshot, once per project and item (an
    // offline placement when the outbox drains, through this same route). A failed snapshot is reported and does not
    // fail the save.
    const linked = linkedCatalogItemIds(req.changes);
    if (linked.length > 0) {
      try {
        await snapshotLinkedItems(client, id, linked);
      } catch (e) {
        try {
          await reportError(new Error(SNAPSHOT_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(e) },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }

    try {
      await emit(
        'model.saved',
        { objectIds: result.objects.map((o) => o.id) },
        { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
      );
    } catch (e) {
      // EZD-283: the save is committed; a failed emit is reported and does not fail the save.
      try {
        await reportError(new Error(EMIT_FAILED), {
          source: 'function',
          location: ROUTE,
          tags: { 'ezd.cause': errorType(e) },
        });
      } catch {
        /* reportError never throws; guarded as route-failure.ts does */
      }
    }

    // EZD-5605 (Q-0638 gap 11; AC-EZD-5605-2): a saved Assistant change is marked as AI in the event log, with the
    // request's ids (removes included) and no prompt or reply text; a failed emit does not fail the save.
    if (req.assistant === true) {
      try {
        await emit(
          'model.ai_change_accepted',
          { objectIds: req.changes.map((c) => c.id), count: req.changes.length },
          { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
        );
      } catch (e) {
        try {
          await reportError(new Error(AI_EMIT_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(e) },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }

    for (const o of result.overridden) {
      try {
        await emit(
          'room.closure_overridden',
          { roomId: o.roomId, gapIn: o.gapIn, userId: p.session.appUserId },
          { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
        );
      } catch (e) {
        try {
          await reportError(new Error(CLOSURE_EMIT_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(e) },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }

    // EZD-215 (07 Q-0708; AC-EZD-215-5): one event per new note and per note whose letter was ticked, in change
    // order, after the closure events; a failed emit is reported and does not fail the save.
    for (const e of result.engineer) {
      try {
        await emit(
          e.name,
          { wallId: e.wallId, noteId: e.noteId, fileId: e.fileId },
          { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
        );
      } catch (err) {
        try {
          await reportError(new Error(ENGINEER_EMIT_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(err), 'ezd.event': e.name },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }

    // EZD-409: the cabinet objects this save wrote (removes carry no type and are left out).
    const cabinetIds = req.changes.flatMap((c) =>
      !c.deleted && c.type.startsWith('cabinet_') ? [c.id] : [],
    );
    if (cabinetIds.length > 0) {
      try {
        await emit(
          'cabinet_schedule.updated',
          { objectIds: cabinetIds },
          { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
        );
      } catch (e) {
        try {
          await reportError(new Error(CABINET_EMIT_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(e) },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }

    // EZD-1009: the saved design options (removes carry no type and are left out). The data passed the schema in
    // saveObjects, so the fields read here are the schema's.
    for (const c of req.changes) {
      if (c.deleted || c.type !== 'design_option') continue;
      const { name } =
        c.baseSeq === 0
          ? { name: 'design_option.created' as const }
          : { name: 'design_option.updated' as const };
      const d = c.data as DesignOptionData;
      try {
        await emit(
          name,
          { optionId: c.id, groupId: d.groupId, label: d.label, status: d.status },
          { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
        );
      } catch (e) {
        try {
          await reportError(new Error(OPTION_EMIT_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(e), 'ezd.event': name },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }

    // EZD-801: the saved details (removes carry no type and are left out); the data passed the schema in saveObjects.
    for (const c of req.changes) {
      if (c.deleted || c.type !== 'detail') continue;
      const { name } =
        c.baseSeq === 0
          ? { name: 'detail.created' as const }
          : { name: 'detail.updated' as const };
      try {
        await emit(
          name,
          { detailId: c.id, number: (c.data as DetailData).number },
          { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
        );
      } catch (e) {
        try {
          await reportError(new Error(DETAIL_EMIT_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(e), 'ezd.event': name },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }

    // EZD-810: a placement that is new or moved.
    if (placedBefore !== null) {
      for (const c of placing) {
        const d = c.data as DetailData;
        if (placedBefore.stored.get(c.id.toLowerCase()) === placementKey(d.placement)) continue;
        const at = detailCalloutAt(d, placedBefore.size);
        if (at === null) continue;
        try {
          await emit(
            'detail.placed',
            { detailId: c.id, number: d.number, sheet: at.sheet, callouts: [at] },
            { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
          );
        } catch (e) {
          try {
            await reportError(new Error(DETAIL_EMIT_FAILED), {
              source: 'function',
              location: ROUTE,
              tags: { 'ezd.cause': errorType(e), 'ezd.event': 'detail.placed' },
            });
          } catch {
            /* reportError never throws; guarded as route-failure.ts does */
          }
        }
      }
    }

    // EZD-813: an extrusion that is new or has a new length.
    if (extrudedBefore !== null) {
      for (const c of extruding) {
        const d = c.data as DetailData;
        const stored = extrudedBefore.get(c.id.toLowerCase());
        for (const x of d.extrusions) {
          if (stored?.get(x.profileShapeId.toLowerCase()) === x.length) continue;
          try {
            await emit(
              'detail.extruded',
              { detailId: c.id, number: d.number, profileShapeId: x.profileShapeId, length: x.length },
              { tenantId: result.tenantId, projectId: id, actorId: p.session.appUserId },
            );
          } catch (e) {
            try {
              await reportError(new Error(DETAIL_EMIT_FAILED), {
                source: 'function',
                location: ROUTE,
                tags: { 'ezd.cause': errorType(e), 'ezd.event': 'detail.extruded' },
              });
            } catch {
              /* reportError never throws; guarded as route-failure.ts does */
            }
          }
        }
      }
    }

    // EZD-299a section 3: `resolved` only when the request named `resolves`.
    return Response.json(
      req.resolves === undefined
        ? { objects: result.objects }
        : { objects: result.objects, resolved: result.resolved ?? [] },
      { status: 200, headers },
    );
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
