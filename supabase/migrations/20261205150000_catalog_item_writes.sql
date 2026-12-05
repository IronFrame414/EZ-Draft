-- EZD-1606 (S09 Controls "Checkbox: Save to company library | When on, item saves to the tenant catalog. Default on. |
-- When off, item is saved to this project only", "Add to catalog", "Add and place"; S09 Decision 5; Q-0192;
-- AC-EZD-1606-1 "An item saved with the box off appears only in this project"; vault/build/assumptions/EZD-1606.md
-- Settled "Writes and the AC"; CLAUDE.md rule 4): members may add and change catalog items.
-- The EZD-006 template: tenant from the claim, and an item saved to one project (project_id set) only for a project
-- in the member's scope. RLS checks tenant and scope only, never permission rows (architecture Row-level security):
-- POST /api/catalog checks Edit catalog (and the money switches) before it writes. No delete policy: Delete comes with
-- the item detail (EZD-1607).
create policy catalog_item_insert on public.catalog_item for insert to authenticated
  with check (
    tenant_id = (select private.tenant_id())
    and (
      project_id is null
      or (select private.all_projects())
      or project_id = any ((select private.listed_project_ids())::uuid[])
    )
  );

create policy catalog_item_update on public.catalog_item for update to authenticated
  using (
    tenant_id = (select private.tenant_id())
    and (
      project_id is null
      or (select private.all_projects())
      or project_id = any ((select private.listed_project_ids())::uuid[])
    )
  )
  with check (
    tenant_id = (select private.tenant_id())
    and (
      project_id is null
      or (select private.all_projects())
      or project_id = any ((select private.listed_project_ids())::uuid[])
    )
  );
