-- EZD-1111 (S08b Data shown "Render code: room letter plus a two-digit sequence per room (K-01, F-01, B-01),
-- auto-assigned, editable, unique per project"; S08b Decision 3; vault/build/assumptions/EZD-1111.md Settled "Render
-- code (room letter + two digits)": "Letter = first letter of the angle's room name ("R" with no room); numbers count
-- per letter per project; a new render of an angle with a code reuses it with the next render_no ("K-01 · 3"); a new
-- angle gets the next code; editable, unique per project", Settled "Render name ... editable"; CLAUDE.md rule 4).
--
-- 1. A code names one angle, so the renders of one angle share it: the unique index on (project_id, code) made by
--    20261206220000_render.sql is replaced by the rule "one code, one angle", kept by the functions below under a
--    per-project lock. The code is stored without its hyphen (K01, the column check); the app shows K-01.
-- 2. private.render_assign_code (before insert, when no code is given): the previous render's code (Regenerate, Fix),
--    else the code of another render of the same saved view or site photo, else the next free number for the angle's
--    room letter. The room is the smallest room of the current model whose boundary holds the camera's x, y (model
--    inches, +z up): the saved view's position, or the unsaved camera in inputs.camera; a site photo, a camera in no
--    room, or a room name that does not start with a letter takes "R". With all 99 numbers of a letter used, the
--    render gets no code (the column allows null).
-- 3. The renders made before this file get their codes in render_no order.
-- 4. public.update_render_label (render view inspector): a member with the render's Run <tier> renders switch and the
--    project in scope sets the code (all renders of that angle move to it; refused when another angle holds it) and
--    the one render's name. RLS has no member write policy on render; this definer function is the only path.

drop index public.render_code_idx;
create index render_code_idx on public.render (project_id, code) where code is not null;

-- The project's per-project code lock (assignment and edits of one project never interleave).
create function private.render_code_lock(p_project uuid)
returns void
language sql
volatile
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('render_code:' || p_project::text, 0));
$$;
revoke all on function private.render_code_lock(uuid) from public;

-- Whether (x, y) is inside the boundary (an array of {x, y}); even-odd ray casting.
create function private.render_point_in_boundary(p_boundary jsonb, p_x double precision, p_y double precision)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_n integer;
  v_inside boolean := false;
  v_i integer;
  v_j integer;
  xi double precision;
  yi double precision;
  xj double precision;
  yj double precision;
begin
  if p_boundary is null or jsonb_typeof(p_boundary) <> 'array' then return false; end if;
  v_n := jsonb_array_length(p_boundary);
  if v_n < 3 then return false; end if;
  v_j := v_n - 1;
  for v_i in 0 .. v_n - 1 loop
    xi := (p_boundary -> v_i ->> 'x')::double precision;
    yi := (p_boundary -> v_i ->> 'y')::double precision;
    xj := (p_boundary -> v_j ->> 'x')::double precision;
    yj := (p_boundary -> v_j ->> 'y')::double precision;
    if xi is null or yi is null or xj is null or yj is null then return false; end if;
    if ((yi > p_y) <> (yj > p_y)) and (p_x < (xj - xi) * (p_y - yi) / (yj - yi) + xi) then
      v_inside := not v_inside;
    end if;
    v_j := v_i;
  end loop;
  return v_inside;
end
$$;
revoke all on function private.render_point_in_boundary(jsonb, double precision, double precision) from public;

-- The boundary's area (shoelace), for picking the smallest room that holds the point.
create function private.render_boundary_area(p_boundary jsonb)
returns double precision
language sql
immutable
set search_path = ''
as $$
  select abs(coalesce(sum(
    (p_boundary -> i ->> 'x')::double precision * (p_boundary -> ((i + 1) % n) ->> 'y')::double precision
    - (p_boundary -> ((i + 1) % n) ->> 'x')::double precision * (p_boundary -> i ->> 'y')::double precision), 0)) / 2
  from (select jsonb_array_length(p_boundary) as n) s, generate_series(0, s.n - 1) as i;
$$;
revoke all on function private.render_boundary_area(jsonb) from public;

-- The room letter of a render's angle ("R" when none).
create function private.render_room_letter(p_row public.render)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_x double precision;
  v_y double precision;
  v_name text;
  v_letter text;
begin
  if p_row.camera_view_id is not null then
    select v.position[1], v.position[2] into v_x, v_y
    from public.camera_view v where v.id = p_row.camera_view_id and v.project_id = p_row.project_id;
  elsif p_row.site_photo_id is null and jsonb_typeof(p_row.inputs -> 'camera' -> 'position') = 'array' then
    begin
      v_x := (p_row.inputs -> 'camera' -> 'position' ->> 0)::double precision;
      v_y := (p_row.inputs -> 'camera' -> 'position' ->> 1)::double precision;
    exception when others then
      v_x := null;
      v_y := null;
    end;
  end if;
  if v_x is null or v_y is null then return 'R'; end if;
  select o.data -> 'attributes' ->> 'name' into v_name
  from public.model_object o
  where o.project_id = p_row.project_id and o.tenant_id = p_row.tenant_id and o.type = 'room' and not o.deleted
    and jsonb_typeof(o.data -> 'geometry' -> 'boundary') = 'array'
    and private.render_point_in_boundary(o.data -> 'geometry' -> 'boundary', v_x, v_y)
  order by private.render_boundary_area(o.data -> 'geometry' -> 'boundary'), o.object_id
  limit 1;
  v_letter := upper(left(btrim(coalesce(v_name, '')), 1));
  if v_letter ~ '^[A-Z]$' then return v_letter; end if;
  return 'R';
end
$$;
revoke all on function private.render_room_letter(public.render) from public;

-- The code a new render of this row's angle gets (the caller holds the project's code lock).
create function private.render_code_for(p_row public.render)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_letter text;
  v_next integer;
begin
  if p_row.previous_render_id is not null then
    select r.code into v_code from public.render r
    where r.id = p_row.previous_render_id and r.project_id = p_row.project_id;
    if v_code is not null then return v_code; end if;
  end if;
  if p_row.camera_view_id is not null then
    select r.code into v_code from public.render r
    where r.project_id = p_row.project_id and r.camera_view_id = p_row.camera_view_id and r.code is not null
      and r.id <> p_row.id
    order by r.render_no desc limit 1;
  elsif p_row.site_photo_id is not null then
    select r.code into v_code from public.render r
    where r.project_id = p_row.project_id and r.site_photo_id = p_row.site_photo_id and r.code is not null
      and r.id <> p_row.id
    order by r.render_no desc limit 1;
  end if;
  if v_code is not null then return v_code; end if;
  v_letter := private.render_room_letter(p_row);
  select coalesce(max(substr(r.code, 2)::integer), 0) + 1 into v_next
  from public.render r where r.project_id = p_row.project_id and left(r.code, 1) = v_letter;
  -- A number freed by an edit is not reused before the top; past 99 the first free one is taken.
  if v_next > 99 then
    select min(g) into v_next from generate_series(1, 99) g
    where not exists (
      select 1 from public.render r where r.project_id = p_row.project_id and r.code = v_letter || lpad(g::text, 2, '0'));
  end if;
  if v_next is null then return null; end if;
  return v_letter || lpad(v_next::text, 2, '0');
end
$$;
revoke all on function private.render_code_for(public.render) from public;

create function private.render_assign_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.render_code_lock(new.project_id);
  new.code := private.render_code_for(new);
  return new;
end
$$;
revoke all on function private.render_assign_code() from public;

create trigger render_assign_code
  before insert on public.render
  for each row
  when (new.code is null)
  execute function private.render_assign_code();

-- 3. The renders made before this file, in render_no order.
do $$
declare
  v_row public.render;
begin
  for v_row in select * from public.render where code is null order by project_id, render_no loop
    perform private.render_code_lock(v_row.project_id);
    update public.render set code = private.render_code_for(v_row) where id = v_row.id;
  end loop;
end
$$;

-- 4. Set a render's code (its angle's) and name. p_code null leaves the code; p_name null leaves the name. The code
-- is given as K01 or K-01, any case. Answers { render_id, code, name }.
create function public.update_render_label(p_render uuid, p_code text default null, p_name text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_row public.render;
  v_code text;
  v_name text;
begin
  perform private.require_api_gate();
  v_tenant := private.tenant_id();
  if v_tenant is null or p_render is null then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  select * into v_row from public.render r where r.id = p_render and r.tenant_id = v_tenant;
  if not found or not private.can_see_project(v_row.project_id) then
    raise exception 'render_not_found' using errcode = 'P0002';
  end if;
  perform private.render_caller(v_row.project_id, v_row.tier);
  perform private.render_code_lock(v_row.project_id);
  select * into v_row from public.render r where r.id = p_render for update;

  if p_name is not null then
    v_name := btrim(p_name);
    if char_length(v_name) < 1 or char_length(v_name) > 80 then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    update public.render set name = v_name where id = p_render;
  end if;

  if p_code is not null then
    v_code := upper(replace(btrim(p_code), '-', ''));
    if v_code !~ '^[A-Z][0-9]{2}$' or substr(v_code, 2) = '00' then
      raise exception 'invalid_input' using errcode = '22023';
    end if;
    if v_code is distinct from v_row.code then
      -- Another angle holds it: one code, one angle.
      if exists (
        select 1 from public.render r
        where r.project_id = v_row.project_id and r.code = v_code
          and (v_row.code is null or r.code is distinct from v_row.code)
      ) then
        raise exception 'render_code_taken' using errcode = '23505';
      end if;
      if v_row.code is null then
        update public.render set code = v_code where id = p_render;
      else
        update public.render set code = v_code where project_id = v_row.project_id and code = v_row.code;
      end if;
    end if;
  end if;

  select * into v_row from public.render r where r.id = p_render;
  return jsonb_build_object('render_id', v_row.id, 'code', v_row.code, 'name', v_row.name);
end
$$;
revoke all on function public.update_render_label(uuid, text, text) from public, anon, service_role;
grant execute on function public.update_render_label(uuid, text, text) to authenticated;
