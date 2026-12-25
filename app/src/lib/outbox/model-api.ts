// EZD-120b Build step 3 (vault/plans/EZD-120b.md section 3 model-api row; Decided "Reopen"; AC-EZD-120b-4, -5):
// the model load answer shared by the browser and the server, the browser's load request and the working copy
// rebuilt from a load and the device outbox. No React, no IndexedDB.
// EZD-294 Build step 7 (vault/plans/EZD-294.md section 3 ModelLoad row; Q-0625 (a)): the load answers each number
// key's highest stored number.
import type { NumberHighs, ObjectIssue } from '@ezdraft/geometry';
import type { OutboxEntry } from './outbox';
import type { PlanScale } from '../plan/plan-scale';
import type { PhaseView } from '../plan/phase-view';
import type { OriginalLayout } from '../plan/original-layout';
import type { IpadDrawing } from '../profile/profile';
import type { EffectiveDefaults } from '../defaults/values';
import type { CodeEdition } from '../code-edition/edition-rules';

export type ObjectValue = { type: string; schemaVersion: number; data: Record<string, unknown> };

export type LoadedObject = ObjectValue & { id: string; updatedSeq: number };

export type ModelLoad = {
  // EZD-214: `phaseDefault` is the project's saved View (03 Q-0664); missing reads as Existing.
  project: {
    id: string;
    name: string;
    clientName: string | null;
    planScale: PlanScale;
    phaseDefault?: PhaseView;
    // EZD-3038b: the project's Original layout step; missing reads as not set.
    originalLayout?: OriginalLayout;
    // EZD-121 (Q-0700 05): the highest sent version number for the header; null or missing before any send.
    versionNo?: number | null;
    // EZD-717: the newest issued permit revision (Rev N) for the header; missing before Rev 0.
    revNo?: number | null;
    // EZD-123 (Q-0700 05): true when a working version is up for cleanup; the editor then reads the sheet's rows.
    cleanupDue?: boolean;
  };
  // EZD-223: `ipadDrawing` is the viewer's own iPad drawing setting (S15d, Q-0392); missing reads as finger.
  viewer: {
    appUserId: string;
    tenantId: string;
    membershipId: string;
    canEdit: boolean;
    ipadDrawing?: IpadDrawing;
  };
  lockEpoch: number;
  objects: LoadedObject[];
  invalid: ObjectIssue[];
  numberHighs: NumberHighs;
  // EZD-116 (Q-0697 03): the effective defaults: the project's copy over the company values over the registry.
  defaults?: EffectiveDefaults;
  // EZD-2118 (Q-0765): the project's code edition, the one the code check runs with (its own, else the company
  // default for its dates). Missing on a device copy stored before it; the editor then shows the v1 default.
  codeEdition?: CodeEdition;
  // EZD-1403: set only on the device's stored copy, answered with no network, when this person held the lock at
  // the last online open (lib/pwa/project-cache.ts); `lockEpoch` is then that lock's epoch.
  offlineHeld?: boolean;
};

export type ModelLoadResult =
  { ok: true; model: ModelLoad } | { ok: false; status: number; code: string };

const NETWORK: ModelLoadResult = { ok: false, status: 0, code: 'network' };

export async function fetchModel(
  projectId: string,
  opts?: { fetchImpl?: typeof fetch },
): Promise<ModelLoadResult> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  let res: Response;
  let body: unknown;
  try {
    res = await fetchImpl(`/api/projects/${encodeURIComponent(projectId)}/model`);
    body = await res.json();
  } catch {
    return NETWORK;
  }
  if (res.status === 200) return { ok: true, model: body as ModelLoad };
  const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
  return { ok: false, status: res.status, code: typeof code === 'string' ? code : 'network' };
}

// Decided "Reopen": the loaded objects with that project's outbox entries on top (a null value removes).
export function loadWorkingCopy(load: ModelLoad, entries: OutboxEntry[]): Map<string, ObjectValue> {
  const map = new Map<string, ObjectValue>();
  for (const o of load.objects) {
    map.set(o.id, { type: o.type, schemaVersion: o.schemaVersion, data: o.data });
  }
  for (const e of entries) {
    if (e.projectId !== load.project.id) continue;
    if (e.value === null) map.delete(e.id);
    else map.set(e.id, e.value);
  }
  return map;
}
