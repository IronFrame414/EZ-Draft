-- EZD-1210 (S18 Signature card "Verify email input + Verify", Validation "Email must match the customer profile
-- (case-insensitive)", Events "client.verified (new)"; R24 #32; 03b rule 11 "Comment and verify endpoints are
-- rate-limited ... five attempts per hour"; AC-EZD-1210-1; vault/build/assumptions/EZD-1210.md Settled "Email check",
-- "Verified state"): the client's email check before signing.
--
-- 1. public.client_link_attempt: one row per wrong verify attempt on a client send (the limiter EZD-1201 row 29 left
--    to this ticket). Table access as sent_package and selection: default grants, one deny-all policy plus the API
--    gate; only the definer function below writes or reads it.
-- 2. private.client_email_matches(send, email): trims and lower-cases both sides and compares them with the email of
--    the project's customer (project.customer_id) at call time. A project with no customer never matches. Kept
--    separate so the Approve recheck (EZD-1211) runs the same compare.
-- 3. public.verify_client_email(token hash, email), anon only: the same live-link filters as choose_selection. With 5
--    wrong attempts on the send in the last hour it answers `throttled` with no compare. A wrong email records one
--    attempt and answers `mismatch` (nothing about the stored email). A match answers `verified` with the stored
--    email masked ("j••••@example.com") and the customer's name for the signature caption, and writes
--    client.verified once per send.

create table public.client_link_attempt (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenant (id) on delete cascade,
  project_id uuid not null,
  sent_package_id uuid not null references public.sent_package (id) on delete cascade,
  action text not null default 'verify' check (action in ('verify')),
  at timestamptz not null default clock_timestamp(),
  foreign key (project_id, tenant_id) references public.project (id, tenant_id) on delete cascade
);

create index client_link_attempt_tenant_id_idx on public.client_link_attempt (tenant_id);
create index client_link_attempt_project_id_idx on public.client_link_attempt (project_id);
create index client_link_attempt_send_idx on public.client_link_attempt (sent_package_id, action, at desc);

alter table public.client_link_attempt enable row level security;

create policy client_link_attempt_none on public.client_link_attempt
  for all to authenticated
  using (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false)
  with check (tenant_id = (select private.tenant_id()) and private.can_see_project(project_id) and false);

create policy client_link_attempt_api_gate on public.client_link_attempt as restrictive for all to authenticated
  using ((select private.require_api_gate())) with check ((select private.require_api_gate()));

revoke all on public.client_link_attempt from public, anon, authenticated;
grant select, insert, update, delete on public.client_link_attempt to authenticated;
grant select, insert, update, delete on public.client_link_attempt to service_role;

comment on table public.client_link_attempt is
  'Wrong client email checks per client send (EZD-1210; 03b rule 11: five attempts per hour)';

create function private.client_email_matches(p_send public.sent_package, p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select lower(btrim(c.email)) = lower(btrim(p_email))
    from public.project p
    join public.customer c on c.id = p.customer_id and c.tenant_id = p.tenant_id
    where p.id = p_send.project_id and p.tenant_id = p_send.tenant_id
  ), false)
  and p_email is not null and length(btrim(p_email)) > 0
$$;

revoke all on function private.client_email_matches(public.sent_package, text)
  from public, anon, authenticated, service_role;

create function public.verify_client_email(p_token_hash text, p_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.sent_package;
  v_email text;
  v_name text;
  v_local text;
begin
  perform private.require_api_gate();

  v_row := private.live_client_send(p_token_hash);
  if v_row.id is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  if not exists (select 1 from public.project p where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id) then
    return jsonb_build_object('status', 'not_found');
  end if;

  -- Lock the send's row first, so tries on one send run one at a time: parallel wrong tries cannot all read 4 and
  -- pass the limit, and client.verified is written once (EZD-321: lock before counting).
  perform 1 from public.sent_package s where s.id = v_row.id for update;

  -- 03b rule 11: five attempts per hour; past them the answer is refused with no compare.
  if (
    select count(*) from public.client_link_attempt a
    where a.sent_package_id = v_row.id and a.action = 'verify' and a.at > now() - interval '1 hour'
  ) >= 5 then
    return jsonb_build_object('status', 'throttled');
  end if;

  if p_email is null or char_length(p_email) > 320 or not private.client_email_matches(v_row, p_email) then
    insert into public.client_link_attempt (tenant_id, project_id, sent_package_id, action)
    values (v_row.tenant_id, v_row.project_id, v_row.id, 'verify');
    return jsonb_build_object('status', 'mismatch');
  end if;

  select lower(btrim(c.email)), c.name into v_email, v_name
  from public.project p
  join public.customer c on c.id = p.customer_id and c.tenant_id = p.tenant_id
  where p.id = v_row.project_id and p.tenant_id = v_row.tenant_id;

  if not exists (
    select 1 from public.event_log e
    where e.tenant_id = v_row.tenant_id and e.action = 'client.verified'
      and e.object_type = 'sent_package' and e.object_id = v_row.id
  ) then
    perform private.write_event_log_as('client.verified', v_row.tenant_id, null, 'sent_package', v_row.id,
      jsonb_build_object('projectId', v_row.project_id, 'sentPackageId', v_row.id), null);
  end if;

  v_local := split_part(v_email, '@', 1);
  return jsonb_build_object(
    'status', 'verified',
    'maskedEmail', left(v_local, 1) || '••••@' || split_part(v_email, '@', 2),
    'name', v_name
  );
end
$$;

revoke all on function public.verify_client_email(text, text) from public, anon, authenticated, service_role;
grant execute on function public.verify_client_email(text, text) to anon;

comment on function public.verify_client_email(text, text) is
  'The client''s email check against the project''s customer before signing (EZD-1210; R24 #32; five wrong per hour)';
