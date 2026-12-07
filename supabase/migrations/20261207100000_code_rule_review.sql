-- EZD-1710 (09c Code check engine "a licensed person marks it verified"; S15g; R26 R19; vault/build/assumptions/
-- EZD-1710.md Settled "Where Mark verified, the note and the typed 9th Edition section are stored", "Permission",
-- "Editing a verified rule's section"; CLAUDE.md rule 4): one company's review of a code rule.
--
-- 1. code_rule_review: (tenant_id, rule_id) is unique. code_rule stays system-wide and seed-written, so a company's
--    Mark verified, its note and its typed 9th Edition section live here; one company's check never marks a rule
--    verified for another. rule_id is not a foreign key: the company rules of the engine registry (BC-001 and the
--    rest) have no code_rule row, so the API checks the id against the registry. verified_by and verified_at are both
--    set or both null. RLS: members read their own company's rows; no member write policy.
-- 2. mark_code_rule_verified(p_rule_id, p_note): settings_code_edition (42501); records who and when and the note.
-- 3. edit_code_rule(p_rule_id, p_section_next, p_note): settings_code_edition (42501); stores the typed 9th Edition
--    section (empty: back to the catalog's) and the note. A changed section clears the verification, because the
--    check was made against the old section.
-- Both return the row; a bad rule id, section or note is 22023.

create table public.code_rule_review (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  rule_id text not null check (char_length(rule_id) between 1 and 32),
  verified_by uuid references public.app_user (id) on delete set null,
  verified_at timestamptz,
  note text check (note is null or char_length(note) <= 4000),
  section_next_override text
    check (section_next_override is null or char_length(section_next_override) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- verified_by may go null when the person is removed; verified_at alone records that it was verified.
  check (verified_by is null or verified_at is not null)
);

create unique index code_rule_review_tenant_rule_idx on public.code_rule_review (tenant_id, rule_id);
create index code_rule_review_verified_by_idx on public.code_rule_review (verified_by);

alter table public.code_rule_review enable row level security;

create trigger code_rule_review_set_updated_at
  before update on public.code_rule_review
  for each row execute function public.set_updated_at();

create policy code_rule_review_select on public.code_rule_review
  for select to authenticated
  using (tenant_id = (select private.tenant_id()));

create policy code_rule_review_api_gate on public.code_rule_review as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

-- The standard grant (EZD-006 Step 6). No write policy: the two functions below are the only writes.
grant select, insert, update, delete on public.code_rule_review to authenticated;
grant select, insert, update, delete on public.code_rule_review to service_role;

comment on table public.code_rule_review is
  'Data model entity: code_rule_review (one company''s verification of a code rule; EZD-1710)';

-- The caller's company, after the API gate and the settings_code_edition switch (42501 otherwise).
create function private.code_rule_reviewer()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.tenant_id();
  v_membership uuid := nullif(auth.jwt() ->> 'membership_id', '')::uuid;
begin
  perform private.require_api_gate();
  if v_tenant is null or v_membership is null or private.app_user_id() is null then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.user_permission up
    join public.membership m on m.id = up.membership_id and m.tenant_id = up.tenant_id
    where up.membership_id = v_membership and up.tenant_id = v_tenant and m.status = 'active'
      and up.permission_key = 'settings_code_edition' and up.granted
  ) then
    raise exception 'permission_denied' using errcode = '42501';
  end if;
  return v_tenant;
end
$$;
revoke all on function private.code_rule_reviewer() from public, anon, authenticated, service_role;

create function public.mark_code_rule_verified(p_rule_id text, p_note text)
returns setof public.code_rule_review
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.code_rule_reviewer();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.require_api_gate();
  if p_rule_id is null or char_length(p_rule_id) not between 1 and 32
    or (v_note is not null and char_length(v_note) > 4000) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  return query
  insert into public.code_rule_review as r (tenant_id, rule_id, verified_by, verified_at, note)
  values (v_tenant, p_rule_id, private.app_user_id(), now(), v_note)
  on conflict (tenant_id, rule_id) do update
    set verified_by = excluded.verified_by,
        verified_at = excluded.verified_at,
        note = coalesce(excluded.note, r.note)
  returning r.*;
end
$$;
revoke all on function public.mark_code_rule_verified(text, text) from public, anon, service_role;
grant execute on function public.mark_code_rule_verified(text, text) to authenticated;

create function public.edit_code_rule(p_rule_id text, p_section_next text, p_note text)
returns setof public.code_rule_review
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid := private.code_rule_reviewer();
  v_section text := nullif(btrim(coalesce(p_section_next, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  perform private.require_api_gate();
  if p_rule_id is null or char_length(p_rule_id) not between 1 and 32
    or (v_section is not null and char_length(v_section) > 200)
    or (v_note is not null and char_length(v_note) > 4000) then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  return query
  insert into public.code_rule_review as r (tenant_id, rule_id, section_next_override, note)
  values (v_tenant, p_rule_id, v_section, v_note)
  on conflict (tenant_id, rule_id) do update
    set section_next_override = excluded.section_next_override,
        note = excluded.note,
        verified_by = case when r.section_next_override is distinct from excluded.section_next_override
          then null else r.verified_by end,
        verified_at = case when r.section_next_override is distinct from excluded.section_next_override
          then null else r.verified_at end
  returning r.*;
end
$$;
revoke all on function public.edit_code_rule(text, text, text) from public, anon, service_role;
grant execute on function public.edit_code_rule(text, text, text) to authenticated;
