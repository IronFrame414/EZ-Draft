// EZD-914 (S12 Entry points "Left rail Supplier markup tool"; Permissions "View: View projects. Upload: Upload
// references"): the Supplier markup screen for one project at /projects/[id]/supplier. It requires a session (signed
// out goes to /sign-in); the panel's routes check the permissions again (and See company costs, Q-0323). Without View
// projects on this project, or with a malformed id, the page is not found.
// EZD-1987 (audit F10; S12 board header): the page reads the project's name and client for the editor header card; a
// failed read is reported and the header shows the wordmark alone, as the editor does before its project loads.
// EZD-917 (S12 plan card; vault/build/assumptions/EZD-917.md Settled "Plan card"): the plan card's cabinet runs are read
// here, with the project, and sent as plain rectangles (no geometry code in the page). A failed read is reported and
// the card shows no runs. The two reads start together (CLAUDE.md rule 11).
// EZD-919: the runs carry their fit chips at the Defaults fit tolerance, read together with the objects.
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { StateHost } from '../../../../../components/states/StateHost';
import { SupplierMarkupScreen } from './SupplierMarkupScreen';
import { MessagesProvider } from '../../../../../lib/messages';
import { requireSession } from '../../../../../server/auth/session';
import { createSessionClient } from '../../../../../server/auth/supabase-server';
import { reportError } from '../../../../../server/errors/report';
import { pageMessages } from '../../../../../server/messages/page-messages';
import { can } from '../../../../../server/permissions';
import { settingsPermissionContext } from '../../../../../server/settings/shell-data';
import { readPlanObjects, readSupplierDefaults, supplierPlanOf } from '../../../../../server/supplier-tags/plan';
import { DEFAULT_BINDINGS, type ShortcutBindings } from '../../../../../lib/defaults/shortcut-keys';
import type { SupplierPlan } from '../../../../../lib/supplier/tags';

export default async function SupplierMarkupPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<ReactElement> {
  await connection();
  await requireSession();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const ctx = await settingsPermissionContext();
  if (ctx === 'failed') {
    await reportError(new Error('supplier_permissions_load_failed'), {
      source: 'function',
      location: 'supplier.page',
    });
  }
  const known = ctx !== null && ctx !== 'failed';
  if (known && !can(ctx, 'view_projects', { projectId: id })) notFound();
  const canUpload = known && can(ctx, 'upload_references', { projectId: id });
  // EZD-922b: reading an order report is an import of it (Edit model and See company costs, EZD-916).
  const canReadReport =
    known && can(ctx, 'edit_model', { projectId: id }) && can(ctx, 'see_company_costs', { projectId: id });
  let project: { name: string; clientName: string | null } | null = null;
  const client = createSessionClient();
  const [read, planRead] = await Promise.all([
    client.from('project').select('name, customer!project_customer_fk(name)').eq('id', id).maybeSingle(),
    // EZD-919: each run carries its fit chip, at the Defaults fit tolerance (read together with the objects).
    // EZD-1708: the same Defaults read carries the company key map for the rail.
    Promise.all([readPlanObjects(client, id), readSupplierDefaults(client)]).then(
      ([objects, d]) => ({ ok: true as const, plan: supplierPlanOf(objects, d.tolerance), bindings: d.bindings }),
      () => ({ ok: false as const }),
    ),
  ]);
  let plan: SupplierPlan = { runs: [] };
  let bindings: ShortcutBindings = DEFAULT_BINDINGS;
  if (planRead.ok) {
    plan = planRead.plan;
    bindings = planRead.bindings;
  } else {
    await reportError(new Error('supplier_plan_load_failed'), {
      source: 'function',
      location: 'supplier.plan',
    });
  }
  if (read.error) {
    await reportError(new Error('supplier_project_load_failed'), {
      source: 'function',
      location: 'supplier.header',
    });
  } else if (read.data !== null) {
    project = { name: read.data.name, clientName: read.data.customer?.name ?? null };
  }
  return (
    <MessagesProvider language="en" messages={pageMessages('supplier')}>
      <StateHost>
        <SupplierMarkupScreen
          projectId={id}
          canUpload={canUpload}
          canReadReport={canReadReport}
          project={project}
          plan={plan}
          bindings={bindings}
        />
      </StateHost>
    </MessagesProvider>
  );
}
