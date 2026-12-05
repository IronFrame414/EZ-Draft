-- EZD-917 (S12 Controls Tool: Tag, Tool: Link, Amber "Not in plan" tag, Plan card box click; S12 Data shown "Tags:
-- code, location, linked box id, status (linked/flagged), file view"; S12 Permissions "Tag, link, Read codes: Add
-- markup, plus edit lock"; 03c Tables markup; AC-EZD-917-1; vault/build/assumptions/EZD-917.md Settled "Where tags
-- live", "Linking and status"): supplier cabinet tags on the markup layer.
-- 1. markup gains five nullable columns, set only on kind cabinet_tag with target supplier_image (target_id the
--    supplier file): source_file_id, file_view (1..n), order_line_id, code and tag_status (unlinked, linked, mismatch,
--    not_in_plan). geometry is { x, y }, fractions 0..1 of the view. linked_object_id is the plan box.
-- 2. A box holds at most one tag per file; an order line is used by at most one tag per file.
-- 3. public.add_supplier_tag: Add markup, the project scope and the edit lock at the epoch sent (the EZD-907 rule for
--    clouds). The file is a finished supplier image or supplier PDF of the project. The status is not_in_plan when no
--    cabinet box of the project carries the code, unlinked otherwise. Code validation against the cabinet library,
--    the catalog and the order lines is the route's (server/supplier-tags/code.ts); here the code is only shaped.
-- 4. public.link_supplier_tag: the same checks; the box is a cabinet box of the project that is not deleted. The tag
--    takes the first order line with the same code not used by another tag of the file, in line order (only for a
--    caller with See company costs: order reports are cost files, Q-0323), and becomes
--    linked when its code agrees with the box's, mismatch otherwise (EZD-919 compares further). Answers box_taken when
--    another tag of the file already holds the box.
-- Delete is EZD-907's delete_markup unchanged (Add markup and the lock). Reads are the markup select policy (EZD-006
-- scope) and the API gate, unchanged. The supplier_tag.linked event is written by the route after the commit. No money
-- fields (03b rule 2).

alter table public.markup
  add column source_file_id uuid references public.source_file (id) on delete cascade,
  add column file_view integer check (file_view is null or file_view between 1 and 1000),
  add column order_line_id uuid references public.order_line (id) on delete set null,
  add column code text check (code is null or (char_length(code) between 1 and 64 and code = btrim(code))),
  add column tag_status text check (tag_status is null or tag_status in ('unlinked', 'linked', 'mismatch', 'not_in_plan'));

-- The tag columns are set on supplier cabinet tags (kind cabinet_tag, target supplier_image) and on nothing else; a tag
-- is linked or mismatched exactly when it has a box. A cabinet_tag on another target (EZD-907's Markup tab lists the
-- kind on a reference) keeps them null.
alter table public.markup add constraint markup_cabinet_tag_shape check (
  case when kind = 'cabinet_tag' and target = 'supplier_image' then
    source_file_id is not null and target_id = source_file_id
    and file_view is not null and code is not null and tag_status is not null
    and text is null
    and ((linked_object_id is not null) = (tag_status in ('linked', 'mismatch')))
  else
    source_file_id is null and file_view is null and order_line_id is null and code is null and tag_status is null
  end
);

create index markup_source_file_idx on public.markup (source_file_id) where source_file_id is not null;
create index markup_order_line_idx on public.markup (order_line_id) where order_line_id is not null;
create unique index markup_tag_box_once on public.markup (source_file_id, linked_object_id)
  where kind = 'cabinet_tag' and linked_object_id is not null;
create unique index markup_tag_order_line_once on public.markup (source_file_id, order_line_id)
  where kind = 'cabinet_tag' and order_line_id is not null;

comment on column public.markup.source_file_id is 'EZD-917: a cabinet tag''s supplier file';
comment on column public.markup.file_view is 'EZD-917: a cabinet tag''s view in the file (1..n)';
comment on column public.markup.order_line_id is 'EZD-917: the order line a linked tag matched';
comment on column public.markup.code is 'EZD-917: a cabinet tag''s code or typed size, as typed';
comment on column public.markup.tag_status is 'EZD-917: unlinked, linked, mismatch or not_in_plan';

-- Whether a cabinet box of the project that is not deleted carries the code (case ignored).
create function private.supplier_tag_code_in_plan(p_project uuid, p_tenant uuid, p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.model_object o
    where o.project_id = p_project and o.tenant_id = p_tenant and o.type = 'cabinet_box' and not o.deleted
      and upper(btrim(coalesce(o.data -> 'attributes' ->> 'code', ''))) = upper(p_code)
  )
$$;

revoke all on function private.supplier_tag_code_in_plan(uuid, uuid, text) from public, anon, authenticated;

-- Answers { status: 'ok', id, tag_status } or { status: 'stale_lock_epoch' }. Raises 42501 (no Add markup), P0002
-- (project or file not found) or 22023 (a bad view, point or code).
create function public.add_supplier_tag(
  p_project uuid,
  p_source_file uuid,
  p_view integer,
  p_geometry jsonb,
  p_code text,
  p_lock_epoch bigint
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_kind text;
  v_code text := btrim(coalesce(p_code, ''));
  v_status text;
  v_id uuid;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'add_markup') c;

  if p_geometry is null or jsonb_typeof(p_geometry) <> 'object'
    or (select array_agg(k order by k) from jsonb_object_keys(p_geometry) as k) is distinct from array['x', 'y']
    or jsonb_typeof(p_geometry -> 'x') <> 'number' or jsonb_typeof(p_geometry -> 'y') <> 'number'
    or (p_geometry ->> 'x')::numeric not between 0 and 1 or (p_geometry ->> 'y')::numeric not between 0 and 1
    or char_length(v_code) not between 1 and 64
    or p_view is null or p_view < 1
  then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  select sf.kind into v_kind from public.source_file sf
    where sf.id = p_source_file and sf.tenant_id = v_tenant and sf.project_id = p_project
      and sf.uploaded_at is not null
      and (sf.kind = 'supplier_pdf' or (sf.kind = 'image' and sf.supplier_name is not null));
  if v_kind is null then
    raise exception 'source_file_not_found' using errcode = 'P0002';
  end if;
  -- An image file has one view (vault/build/assumptions/EZD-917.md Settled "Views in file").
  if v_kind = 'image' and p_view <> 1 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  v_status := case when private.supplier_tag_code_in_plan(p_project, v_tenant, v_code) then 'unlinked'
    else 'not_in_plan' end;

  insert into public.markup
    (tenant_id, project_id, target, target_id, kind, geometry, text, number, author_app_user_id,
     source_file_id, file_view, code, tag_status)
  values (v_tenant, p_project, 'supplier_image', p_source_file, 'cabinet_tag',
    jsonb_build_object('x', (p_geometry ->> 'x')::numeric, 'y', (p_geometry ->> 'y')::numeric), null, null, v_user,
    p_source_file, p_view, v_code, v_status)
  returning id into v_id;

  return jsonb_build_object('status', 'ok', 'id', v_id, 'tag_status', v_status);
exception
  when check_violation then
    raise exception 'invalid_input' using errcode = '22023';
end
$$;

-- Answers { status: 'ok', tag_status, order_line_id, source_file_id, tenant_id }, { status: 'stale_lock_epoch' } or
-- { status: 'box_taken' }. Raises 42501 (no Add markup) or P0002 (project, tag or box not found).
create function public.link_supplier_tag(p_project uuid, p_tag uuid, p_box uuid, p_lock_epoch bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_user uuid;
  v_tag public.markup%rowtype;
  v_box_code text;
  v_line uuid;
  v_status text;
begin
  perform private.require_api_gate();
  select c.tenant_id, c.app_user_id into v_tenant, v_user from private.markup_caller(p_project, 'add_markup') c;

  select * into v_tag from public.markup m
    where m.id = p_tag and m.tenant_id = v_tenant and m.project_id = p_project and m.kind = 'cabinet_tag'
      and m.target = 'supplier_image'
    for update;
  if v_tag.id is null then
    raise exception 'tag_not_found' using errcode = 'P0002';
  end if;

  select btrim(coalesce(o.data -> 'attributes' ->> 'code', '')) into v_box_code from public.model_object o
    where o.project_id = p_project and o.object_id = p_box and o.tenant_id = v_tenant
      and o.type = 'cabinet_box' and not o.deleted;
  if v_box_code is null then
    raise exception 'box_not_found' using errcode = 'P0002';
  end if;

  if not private.markup_holds_lock(p_project, v_tenant, v_user, p_lock_epoch) then
    return jsonb_build_object('status', 'stale_lock_epoch');
  end if;

  if exists (
    select 1 from public.markup m
    where m.kind = 'cabinet_tag' and m.source_file_id = v_tag.source_file_id and m.linked_object_id = p_box
      and m.id <> v_tag.id
  ) then
    return jsonb_build_object('status', 'box_taken');
  end if;

  -- The first order line with the tag's code not used by another tag of the file, in line order (reports in upload
  -- order). Order reports are cost files (Q-0323), so lines are matched only for a caller with See company costs.
  if private.markup_granted('see_company_costs') then
    select ol.id into v_line
    from public.order_line ol
    join public.source_file sf on sf.id = ol.source_file_id and sf.tenant_id = v_tenant
    where ol.project_id = p_project and ol.tenant_id = v_tenant and upper(btrim(ol.code)) = upper(v_tag.code)
      and not exists (
        select 1 from public.markup m
        where m.kind = 'cabinet_tag' and m.source_file_id = v_tag.source_file_id and m.order_line_id = ol.id
          and m.id <> v_tag.id
      )
    order by sf.uploaded_at, sf.id, ol.line_no
    limit 1;
  end if;

  v_status := case when upper(v_box_code) = upper(v_tag.code) then 'linked' else 'mismatch' end;

  update public.markup m
    set linked_object_id = p_box, order_line_id = v_line, tag_status = v_status
    where m.id = v_tag.id;

  return jsonb_build_object(
    'status', 'ok', 'tag_status', v_status, 'order_line_id', v_line, 'source_file_id', v_tag.source_file_id,
    'tenant_id', v_tenant);
exception
  -- Two links racing for the same box (or line) of a file: the one that lost answers as a held box.
  when unique_violation then
    return jsonb_build_object('status', 'box_taken');
end
$$;

revoke all on function public.add_supplier_tag(uuid, uuid, integer, jsonb, text, bigint) from public, anon, service_role;
revoke all on function public.link_supplier_tag(uuid, uuid, uuid, bigint) from public, anon, service_role;
grant execute on function public.add_supplier_tag(uuid, uuid, integer, jsonb, text, bigint) to authenticated;
grant execute on function public.link_supplier_tag(uuid, uuid, uuid, bigint) to authenticated;
