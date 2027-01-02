// EZD-3157 (AC-EZD-3157-2; 2.5D build spec "Performance targets for one floor of a house (about 40 walls and 300
// items)"; vault/build/assumptions/EZD-3157.md): the seeded house the perf CLI's sheet set, PDF export and takeoff rows
// measure. One more project in the perf session's company (so the office session opens it) holding the EZD-3002
// one-floor house, generateHouseFloorModel (its floor, 40 walls and 300 items), written as saved rows. The editor opens
// it once with the office session before the CLI runs, so a page that does not open fails here and not as a time.
// The arguments returned go to the run.mjs call that measures the house rows.
// EZD-3156 (vault/build/assumptions/EZD-3156.md): the rows also hold the house's 16 rooms, as the editor's wall tools
// make them (reconcileRooms on the walls' outlines), so the Elevation tab lists the walls' faces (elevationFaces reads
// the stored rooms) for the redraw rows. generateHouseFloorModel and its 40 walls and 300 items are unchanged.
import { parseStoredObject, reconcileRooms, type ModelObject } from '@ezdraft/geometry';
import { generateHouseFloorModel, houseFloorObjectId } from '@ezdraft/geometry/benchmark';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { createProjects, harnessSql } from '../test-harness/e2e/test';

export type HouseProject = { houseId: string; args: string[] };

type HousePage = Parameters<typeof expectEditorReady>[0];
type BrowserLike = {
  newContext(o: { baseURL: string; storageState: string }): Promise<{
    newPage(): Promise<HousePage>;
    close(): Promise<void>;
  }>;
};

/** The house in the company of `projectId` (the perf session's seeded project), opened once by `officeState`. */
export async function seedHouseProject(
  browser: BrowserLike,
  baseURL: string,
  projectId: string,
  officeState: string,
): Promise<HouseProject> {
  const sql = harnessSql();
  const [row] = await sql<{ tenant_id: string }[]>`
    select tenant_id::text from public.project where id = ${projectId}::uuid`;
  if (row === undefined) throw new Error(`perf house: no project ${projectId}`);
  const tenant = row.tenant_id;
  const [houseId] = (await createProjects(tenant, 1)) as [string];
  const house = generateHouseFloorModel();
  const objects = [
    ...house.map((o) => ({
      id: o.id,
      type: o.type,
      schema_version: o.schema_version,
      data: o.data as unknown,
    })),
    ...houseRooms(house).map((r) => ({
      id: r.id,
      type: r.type,
      schema_version: house[0]!.schema_version,
      data: r.data as unknown,
    })),
  ];
  // One statement, so the floor and the objects on it are there together at commit (model_object_level_check).
  await sql`
    insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
      deleted)
    select ${houseId}::uuid, (o ->> 'id')::uuid, ${tenant}::uuid, o ->> 'type', o -> 'data',
      (o ->> 'schema_version')::int, 1, false
    from jsonb_array_elements(${sql.json(objects as never)}) as o`;
  // EZD-3156: every new project gets an empty "Floor 1" (migration 20261105200003 project_first_floor); the house is
  // one floor, so that empty floor goes and the house's floor is the one the editor and its Elevation tab open.
  await sql`
    delete from public.model_object
    where project_id = ${houseId}::uuid and type = 'floor' and object_id <> ${houseFloorObjectId(1)}::uuid`;
  const context = await browser.newContext({ baseURL, storageState: officeState });
  try {
    const page = await context.newPage();
    const path = `/projects/${houseId}`;
    const resp = await page.goto(path);
    if (resp?.status() !== 200 || new URL(page.url()).pathname !== path) {
      throw new Error(`perf house: ${path} answered ${resp?.status()} at ${page.url()}`);
    }
    await expectEditorReady(page, { timeout: 120_000 });
  } finally {
    await context.close();
  }
  return { houseId, args: ['--house-project', houseId] };
}

/** EZD-3156: the rooms the editor makes on the house's walls, with fixed ids (b2000000-...-<n>), status new. */
export function houseRooms(house: ReturnType<typeof generateHouseFloorModel>): ModelObject[] {
  const model = house.map((o) => {
    const parsed = parseStoredObject(o);
    if (!parsed.ok) throw new Error(`perf house: object ${o.id} ${parsed.issue.issue}`);
    return parsed.object;
  });
  let n = 0;
  const newId = () => `b2000000-0000-4000-8000-${(++n).toString(16).padStart(12, '0')}`;
  return reconcileRooms(model, houseFloorObjectId(1), newId, 'new').create;
}
