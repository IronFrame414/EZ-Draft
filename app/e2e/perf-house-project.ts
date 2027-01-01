// EZD-3157 (AC-EZD-3157-2; 2.5D build spec "Performance targets for one floor of a house (about 40 walls and 300
// items)"; vault/build/assumptions/EZD-3157.md): the seeded house the perf CLI's sheet set, PDF export and takeoff rows
// measure. One more project in the perf session's company (so the office session opens it) holding the EZD-3002
// one-floor house, generateHouseFloorModel (its floor, 40 walls and 300 items), written as saved rows. The editor opens
// it once with the office session before the CLI runs, so a page that does not open fails here and not as a time.
// The arguments returned go to the run.mjs call that measures the house rows.
import { generateHouseFloorModel } from '@ezdraft/geometry/benchmark';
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
  const objects = generateHouseFloorModel().map((o) => ({
    id: o.id,
    type: o.type,
    schema_version: o.schema_version,
    data: o.data,
  }));
  // One statement, so the floor and the objects on it are there together at commit (model_object_level_check).
  await sql`
    insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
      deleted)
    select ${houseId}::uuid, (o ->> 'id')::uuid, ${tenant}::uuid, o ->> 'type', o -> 'data',
      (o ->> 'schema_version')::int, 1, false
    from jsonb_array_elements(${sql.json(objects as never)}) as o`;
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
