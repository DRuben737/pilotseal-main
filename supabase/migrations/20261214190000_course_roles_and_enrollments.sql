-- Course operations are intentionally independent from Billing.  Schools can
-- compose organization roles from small functional capabilities and manage a
-- student's course lifecycle without a wallet, invoice, or payment record.

alter table public.organization_role_permissions
  drop constraint if exists organization_role_permissions_values_check;

alter table public.organization_role_permissions
  add constraint organization_role_permissions_values_check check (
    permissions <@ array[
      'members', 'fleet', 'endorsements', 'notifications', 'audit',
      'roles_manage',
      'course_catalog_view', 'course_catalog_manage',
      'course_enrollment_view', 'course_enrollment_manage',
      'course_schedule_view', 'course_schedule_manage',
      'training_records_view', 'training_records_manage'
    ]::text[]
  );

create table public.organization_roles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text not null default '',
  permissions text[] not null default '{}'::text[],
  system_key text,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (organization_id, name),
  check (char_length(btrim(name)) between 1 and 80),
  check (char_length(description) <= 500),
  check (system_key is null or system_key in ('school_admin', 'dispatch', 'instructor', 'student', 'customer')),
  check (permissions <@ array[
    'members', 'fleet', 'endorsements', 'notifications', 'audit',
    'roles_manage',
    'course_catalog_view', 'course_catalog_manage',
    'course_enrollment_view', 'course_enrollment_manage',
    'course_schedule_view', 'course_schedule_manage',
    'training_records_view', 'training_records_manage'
  ]::text[])
);

alter table public.organization_members
  add column organization_role_id uuid references public.organization_roles(id) on delete set null;

create index organization_roles_organization_idx on public.organization_roles (organization_id, name);
create unique index organization_roles_system_key_idx
  on public.organization_roles (organization_id, system_key)
  where system_key is not null;
create index organization_members_custom_role_idx on public.organization_members (organization_role_id)
  where organization_role_id is not null;

insert into public.organization_roles (organization_id, name, description, permissions, system_key, created_by)
select organization.id, template.name, template.description, template.permissions, template.system_key, organization.created_by
from public.organizations organization
cross join lateral (values
  ('School Admin', 'Configure the school and oversee every course workflow.', array['members','fleet','endorsements','notifications','audit','roles_manage','course_catalog_view','course_catalog_manage','course_enrollment_view','course_enrollment_manage','course_schedule_view','course_schedule_manage','training_records_view','training_records_manage']::text[], 'school_admin'),
  ('Dispatch', 'Coordinate enrollment, instructors, aircraft, and lesson scheduling.', array['members','fleet','course_catalog_view','course_enrollment_view','course_enrollment_manage','course_schedule_view','course_schedule_manage','training_records_view']::text[], 'dispatch'),
  ('Instructor', 'Teach assigned students and create training records.', array['course_catalog_view','course_enrollment_view','course_schedule_view','course_schedule_manage','training_records_view','training_records_manage']::text[], 'instructor'),
  ('Student', 'View assigned courses, schedule, progress, and records.', array['course_catalog_view','course_enrollment_view','course_schedule_view','training_records_view']::text[], 'student'),
  ('Customer', 'View the courses and lessons associated with the account.', array['course_catalog_view','course_enrollment_view','course_schedule_view','training_records_view']::text[], 'customer')
) as template(name, description, permissions, system_key)
on conflict (organization_id, system_key) where system_key is not null do nothing;

create or replace function private.initialize_organization_custom_roles()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.organization_roles (organization_id, name, description, permissions, system_key, created_by)
  values
    (new.id, 'School Admin', 'Configure the school and oversee every course workflow.', array['members','fleet','endorsements','notifications','audit','roles_manage','course_catalog_view','course_catalog_manage','course_enrollment_view','course_enrollment_manage','course_schedule_view','course_schedule_manage','training_records_view','training_records_manage'], 'school_admin', new.created_by),
    (new.id, 'Dispatch', 'Coordinate enrollment, instructors, aircraft, and lesson scheduling.', array['members','fleet','course_catalog_view','course_enrollment_view','course_enrollment_manage','course_schedule_view','course_schedule_manage','training_records_view'], 'dispatch', new.created_by),
    (new.id, 'Instructor', 'Teach assigned students and create training records.', array['course_catalog_view','course_enrollment_view','course_schedule_view','course_schedule_manage','training_records_view','training_records_manage'], 'instructor', new.created_by),
    (new.id, 'Student', 'View assigned courses, schedule, progress, and records.', array['course_catalog_view','course_enrollment_view','course_schedule_view','training_records_view'], 'student', new.created_by),
    (new.id, 'Customer', 'View the courses and lessons associated with the account.', array['course_catalog_view','course_enrollment_view','course_schedule_view','training_records_view'], 'customer', new.created_by)
  on conflict (organization_id, system_key) where system_key is not null do nothing;
  return new;
end;
$$;

create trigger initialize_organization_custom_roles
after insert on public.organizations
for each row execute function private.initialize_organization_custom_roles();

update public.organization_members member
set organization_role_id = role.id
from public.organization_roles role
where role.organization_id = member.organization_id
  and member.organization_role_id is null
  and role.system_key = case
    when member.role = 'organization_admin' then 'school_admin'
    when member.teaching_role = 'instructor' then 'instructor'
    when member.teaching_role = 'student' then 'student'
    else 'customer'
  end;

create or replace function private.organization_permissions(
  p_organization_id uuid,
  p_user_id uuid default auth.uid()
)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_user_id is null then '{}'::text[]
    when private.is_platform_admin(p_user_id) then array[
      'members','fleet','endorsements','notifications','audit','roles_manage',
      'course_catalog_view','course_catalog_manage','course_enrollment_view','course_enrollment_manage',
      'course_schedule_view','course_schedule_manage','training_records_view','training_records_manage'
    ]::text[]
    else coalesce((
      select case
        when member.role = 'owner' then array[
          'members','fleet','endorsements','notifications','audit','roles_manage',
          'course_catalog_view','course_catalog_manage','course_enrollment_view','course_enrollment_manage',
          'course_schedule_view','course_schedule_manage','training_records_view','training_records_manage'
        ]::text[]
        when custom_role.id is not null then custom_role.permissions
        when member.role = 'organization_admin' then array(
          select distinct permission
          from unnest(coalesce(legacy.permissions, '{}'::text[]) || array['fleet','endorsements']::text[]) permission
          order by permission
        )
        else array(
          select distinct permission from unnest(coalesce(legacy.permissions, '{}'::text[])) permission
          where permission <> 'fleet' order by permission
        )
      end
      from public.organization_members member
      left join public.organization_roles custom_role
        on custom_role.id = member.organization_role_id
       and custom_role.organization_id = member.organization_id
      left join public.organization_role_permissions legacy
        on legacy.organization_id = member.organization_id and legacy.role = member.role
      where member.organization_id = p_organization_id and member.user_id = p_user_id
    ), '{}'::text[])
  end;
$$;

create or replace function private.has_organization_permission(
  p_organization_id uuid,
  p_permission text,
  p_user_id uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_permission = any(array[
    'members','fleet','endorsements','notifications','audit','roles_manage',
    'course_catalog_view','course_catalog_manage','course_enrollment_view','course_enrollment_manage',
    'course_schedule_view','course_schedule_manage','training_records_view','training_records_manage'
  ]::text[])
  and p_permission = any(coalesce(private.organization_permissions(p_organization_id, p_user_id), '{}'::text[]));
$$;

create or replace function public.list_organization_roles(p_organization_id uuid)
returns table (
  id uuid, name text, description text, permissions text[], system_key text,
  member_count bigint, updated_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'roles_manage', auth.uid()) then
    raise exception 'Role management permission is required.' using errcode = '42501';
  end if;
  return query
  select role.id, role.name, role.description, role.permissions, role.system_key,
    count(member.user_id), role.updated_at
  from public.organization_roles role
  left join public.organization_members member on member.organization_role_id = role.id
  where role.organization_id = p_organization_id
  group by role.id
  order by role.name;
end;
$$;

create or replace function public.save_organization_role(
  p_organization_id uuid, p_role_id uuid, p_name text, p_description text, p_permissions text[]
)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  role_id uuid := coalesce(p_role_id, gen_random_uuid());
  allowed text[] := array[
    'members','fleet','endorsements','notifications','audit','roles_manage',
    'course_catalog_view','course_catalog_manage','course_enrollment_view','course_enrollment_manage',
    'course_schedule_view','course_schedule_manage','training_records_view','training_records_manage'
  ]::text[];
  normalized text[];
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'roles_manage', auth.uid()) then
    raise exception 'Role management permission is required.' using errcode = '42501';
  end if;
  if p_role_id is not null and not exists (
    select 1 from public.organization_roles where id = p_role_id and organization_id = p_organization_id
  ) then raise exception 'Role not found.' using errcode = 'P0002'; end if;
  select coalesce(array_agg(distinct value order by value), '{}'::text[]) into normalized
  from unnest(coalesce(p_permissions, '{}'::text[])) value where value = any(allowed);
  insert into public.organization_roles (id, organization_id, name, description, permissions, created_by, updated_by)
  values (role_id, p_organization_id, btrim(p_name), left(btrim(coalesce(p_description, '')), 500), normalized, auth.uid(), auth.uid())
  on conflict (id) do update set
    name = excluded.name, description = excluded.description, permissions = excluded.permissions,
    updated_by = auth.uid(), updated_at = timezone('utc', now());
  return role_id;
end;
$$;

create or replace function public.delete_organization_role(p_organization_id uuid, p_role_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'roles_manage', auth.uid()) then
    raise exception 'Role management permission is required.' using errcode = '42501';
  end if;
  if exists (select 1 from public.organization_members where organization_role_id = p_role_id) then
    raise exception 'Move members to another role before deleting this role.' using errcode = '23503';
  end if;
  delete from public.organization_roles where id = p_role_id and organization_id = p_organization_id and system_key is null;
  if not found then raise exception 'Only custom unused roles can be deleted.' using errcode = '42501'; end if;
end;
$$;

create or replace function public.set_organization_member_custom_role(
  p_organization_id uuid, p_user_id uuid, p_role_id uuid
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'roles_manage', auth.uid()) then
    raise exception 'Role assignment permission is required.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organization_roles where id = p_role_id and organization_id = p_organization_id) then
    raise exception 'Role not found.' using errcode = 'P0002';
  end if;
  update public.organization_members
  set organization_role_id = p_role_id
  where organization_id = p_organization_id and user_id = p_user_id and role <> 'owner';
  if not found then raise exception 'Member not found or owner role cannot be replaced.' using errcode = '42501'; end if;
end;
$$;

create or replace function public.list_organization_role_assignments(p_organization_id uuid)
returns table (user_id uuid, role_id uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'roles_manage', auth.uid()) then
    raise exception 'Role management permission is required.' using errcode = '42501';
  end if;
  return query select member.user_id, member.organization_role_id
  from public.organization_members member where member.organization_id = p_organization_id;
end;
$$;

alter table public.organization_roles enable row level security;
revoke all on table public.organization_roles from public, anon;
grant select on table public.organization_roles to authenticated;
create policy organization_roles_read_member on public.organization_roles for select to authenticated
using (private.has_organization_permission(organization_id, 'roles_manage', auth.uid()) or private.is_platform_admin(auth.uid()));

create table public.training_course_enrollments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  course_id uuid not null references public.training_courses(id) on delete restrict,
  student_person_id uuid not null,
  student_user_id uuid references auth.users(id) on delete set null,
  assigned_instructor_user_id uuid references auth.users(id) on delete set null,
  status text not null default 'enrolled' check (status in ('enrolled','active','completed','withdrawn')),
  completed_module_count integer not null default 0 check (completed_module_count >= 0),
  total_module_count integer not null default 0 check (total_module_count >= 0),
  enrolled_at timestamptz not null default timezone('utc', now()),
  started_at timestamptz,
  completed_at timestamptz,
  withdrawn_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default timezone('utc', now()),
  unique (organization_id, course_id, student_person_id)
);

create index training_course_enrollments_student_idx on public.training_course_enrollments (student_user_id, status);
create index training_course_enrollments_instructor_idx on public.training_course_enrollments (assigned_instructor_user_id, status);

create table public.training_course_lessons (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  enrollment_id uuid not null references public.training_course_enrollments(id) on delete cascade,
  course_module_id uuid not null references public.training_course_modules(id) on delete restrict,
  instructor_user_id uuid not null references auth.users(id) on delete restrict,
  training_record_id uuid unique references public.training_records(id) on delete set null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','completed','cancelled')),
  notes text not null default '',
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  check (end_at > start_at),
  check (char_length(notes) <= 1000)
);

create index training_course_lessons_organization_time_idx
  on public.training_course_lessons (organization_id, start_at);
create index training_course_lessons_enrollment_idx
  on public.training_course_lessons (enrollment_id, status, start_at);
create index training_course_lessons_instructor_idx
  on public.training_course_lessons (instructor_user_id, status, start_at);

create or replace function private.refresh_training_course_enrollment(
  p_organization_id uuid, p_course_id uuid, p_student_person_id uuid
)
returns void language plpgsql security definer set search_path = '' as $$
declare completed_count integer; module_count integer;
begin
  select count(*) into module_count from public.training_course_modules where course_id = p_course_id;
  select count(distinct record.course_module_id) into completed_count
  from public.training_records record
  where record.organization_id = p_organization_id and record.course_id = p_course_id
    and record.student_person_id = p_student_person_id and record.passed;
  update public.training_course_enrollments set
    completed_module_count = completed_count,
    total_module_count = module_count,
    status = case when module_count > 0 and completed_count >= module_count then 'completed'
      when status = 'enrolled' and completed_count > 0 then 'active' else status end,
    started_at = case when completed_count > 0 then coalesce(started_at, timezone('utc', now())) else started_at end,
    completed_at = case when module_count > 0 and completed_count >= module_count then coalesce(completed_at, timezone('utc', now())) else null end,
    updated_at = timezone('utc', now())
  where organization_id = p_organization_id and course_id = p_course_id and student_person_id = p_student_person_id
    and status <> 'withdrawn';
end;
$$;

create or replace function private.sync_training_record_enrollment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform private.refresh_training_course_enrollment(old.organization_id, old.course_id, old.student_person_id);
    return old;
  end if;
  insert into public.training_course_enrollments (
    organization_id, course_id, student_person_id, student_user_id,
    assigned_instructor_user_id, status, created_by, updated_by
  ) values (
    new.organization_id, new.course_id, new.student_person_id, new.student_user_id,
    new.instructor_user_id, case when new.record_status = 'completed' then 'active' else 'enrolled' end,
    new.created_by_user_id, new.created_by_user_id
  ) on conflict (organization_id, course_id, student_person_id) do nothing;
  perform private.refresh_training_course_enrollment(new.organization_id, new.course_id, new.student_person_id);
  if tg_op = 'UPDATE' and (old.organization_id, old.course_id, old.student_person_id)
      is distinct from (new.organization_id, new.course_id, new.student_person_id) then
    perform private.refresh_training_course_enrollment(old.organization_id, old.course_id, old.student_person_id);
  end if;
  return new;
end;
$$;

create trigger sync_training_record_enrollment
after insert or update or delete on public.training_records
for each row execute function private.sync_training_record_enrollment();

create or replace function private.sync_training_record_lesson()
returns trigger language plpgsql security definer set search_path = '' as $$
declare matched_lesson_id uuid;
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update public.training_course_lessons
    set training_record_id = null, status = 'scheduled', updated_at = timezone('utc', now())
    where training_record_id = old.id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.record_status = 'completed' then
    select lesson.id into matched_lesson_id
    from public.training_course_lessons lesson
    join public.training_course_enrollments enrollment on enrollment.id = lesson.enrollment_id
    where lesson.organization_id = new.organization_id
      and enrollment.course_id = new.course_id
      and enrollment.student_person_id = new.student_person_id
      and lesson.course_module_id = new.course_module_id
      and lesson.instructor_user_id = new.instructor_user_id
      and lesson.status = 'scheduled'
      and lesson.start_at::date = new.lesson_date
    order by lesson.start_at
    limit 1;
    if matched_lesson_id is not null then
      update public.training_course_lessons
      set training_record_id = new.id, status = 'completed', updated_by = new.created_by_user_id,
          updated_at = timezone('utc', now())
      where id = matched_lesson_id;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger sync_training_record_lesson
after insert or update or delete on public.training_records
for each row execute function private.sync_training_record_lesson();

create or replace function public.list_training_course_enrollments(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or not (
    private.has_organization_permission(p_organization_id, 'course_enrollment_view', auth.uid())
    or private.has_organization_permission(p_organization_id, 'course_schedule_manage', auth.uid())
  ) then
    raise exception 'Course enrollment view permission is required.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', enrollment.id, 'organization_id', enrollment.organization_id, 'course_id', enrollment.course_id,
    'course_title', course.title, 'student_person_id', enrollment.student_person_id,
    'student_user_id', enrollment.student_user_id,
    'student_name', coalesce(nullif(student_profile.display_name,''), nullif(student_profile.email,''), 'Student'),
    'assigned_instructor_user_id', enrollment.assigned_instructor_user_id,
    'instructor_name', coalesce(nullif(instructor_profile.display_name,''), nullif(instructor_profile.email,''), 'Unassigned'),
    'status', enrollment.status, 'completed_module_count', enrollment.completed_module_count,
    'total_module_count', enrollment.total_module_count, 'enrolled_at', enrollment.enrolled_at,
    'started_at', enrollment.started_at, 'completed_at', enrollment.completed_at, 'updated_at', enrollment.updated_at
  ) order by course.title, student_profile.display_name), '[]'::jsonb) into result
  from public.training_course_enrollments enrollment
  join public.training_courses course on course.id = enrollment.course_id
  left join public.profiles student_profile on student_profile.id = enrollment.student_user_id
  left join public.profiles instructor_profile on instructor_profile.id = enrollment.assigned_instructor_user_id
  where enrollment.organization_id = p_organization_id
    and (
      private.has_organization_permission(p_organization_id, 'course_enrollment_manage', auth.uid())
      or private.has_organization_permission(p_organization_id, 'course_schedule_manage', auth.uid())
      or enrollment.student_user_id = auth.uid()
      or enrollment.assigned_instructor_user_id = auth.uid()
    );
  return result;
end;
$$;

create or replace function public.list_organization_course_catalog(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or not (
    private.has_organization_permission(p_organization_id, 'course_catalog_view', auth.uid())
    or private.has_organization_permission(p_organization_id, 'course_enrollment_manage', auth.uid())
    or private.has_organization_permission(p_organization_id, 'course_schedule_manage', auth.uid())
  ) then
    raise exception 'Course catalog view permission is required.' using errcode = '42501';
  end if;
  return public.list_organization_training_courses(p_organization_id);
end;
$$;

create or replace function public.list_organization_course_options(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'course_catalog_view', auth.uid()) then
    raise exception 'Course catalog view permission is required.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', course.id, 'stable_key', course.stable_key, 'provider_name', course.provider_name,
    'title', course.title, 'revision_label', course.revision_label,
    'module_count', (select count(*) from public.training_course_modules module where module.course_id = course.id),
    'enabled', coalesce(assignment.enabled, false)
  ) order by course.title), '[]'::jsonb) into result
  from public.training_courses course
  left join public.organization_training_courses assignment
    on assignment.course_id = course.id and assignment.organization_id = p_organization_id
  where course.status = 'published';
  return result;
end;
$$;

create or replace function public.set_organization_training_course_enabled(
  p_organization_id uuid, p_course_id uuid, p_enabled boolean
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'course_catalog_manage', auth.uid()) then
    raise exception 'Course catalog management permission is required.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.training_courses where id = p_course_id and status = 'published') then
    raise exception 'Published course not found.' using errcode = 'P0002';
  end if;
  if not p_enabled and exists (
    select 1 from public.training_course_enrollments
    where organization_id = p_organization_id and course_id = p_course_id and status in ('enrolled','active')
  ) then
    raise exception 'Withdraw or complete active enrollments before disabling this course.' using errcode = '23514';
  end if;
  insert into public.organization_training_courses (organization_id, course_id, enabled)
  values (p_organization_id, p_course_id, p_enabled)
  on conflict (organization_id, course_id) do update
  set enabled = excluded.enabled, updated_at = timezone('utc', now());
end;
$$;

create or replace function public.list_training_course_lessons(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'course_schedule_view', auth.uid()) then
    raise exception 'Course schedule view permission is required.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', lesson.id, 'organization_id', lesson.organization_id, 'enrollment_id', lesson.enrollment_id,
    'course_module_id', lesson.course_module_id, 'course_title', course.title,
    'module_label', concat('Stage ', module.stage_number, ' · Module ', module.module_number, ' · ', module.module_type),
    'student_name', coalesce(nullif(student_profile.display_name,''), nullif(student_profile.email,''), 'Student'),
    'instructor_user_id', lesson.instructor_user_id,
    'instructor_name', coalesce(nullif(instructor_profile.display_name,''), nullif(instructor_profile.email,''), 'Instructor'),
    'training_record_id', lesson.training_record_id, 'start_at', lesson.start_at, 'end_at', lesson.end_at,
    'status', lesson.status, 'notes', lesson.notes, 'updated_at', lesson.updated_at
  ) order by lesson.start_at), '[]'::jsonb) into result
  from public.training_course_lessons lesson
  join public.training_course_enrollments enrollment on enrollment.id = lesson.enrollment_id
  join public.training_courses course on course.id = enrollment.course_id
  join public.training_course_modules module on module.id = lesson.course_module_id
  left join public.profiles student_profile on student_profile.id = enrollment.student_user_id
  left join public.profiles instructor_profile on instructor_profile.id = lesson.instructor_user_id
  where lesson.organization_id = p_organization_id
    and (
      private.has_organization_permission(p_organization_id, 'course_schedule_manage', auth.uid())
      or enrollment.student_user_id = auth.uid()
      or lesson.instructor_user_id = auth.uid()
    );
  return result;
end;
$$;

create or replace function public.save_training_course_lesson(p_lesson jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := coalesce(nullif(p_lesson->>'id','')::uuid, gen_random_uuid());
  v_organization_id uuid := nullif(p_lesson->>'organization_id','')::uuid;
  v_enrollment_id uuid := nullif(p_lesson->>'enrollment_id','')::uuid;
  v_module_id uuid := nullif(p_lesson->>'course_module_id','')::uuid;
  v_instructor_id uuid := nullif(p_lesson->>'instructor_user_id','')::uuid;
  v_start_at timestamptz := nullif(p_lesson->>'start_at','')::timestamptz;
  v_end_at timestamptz := nullif(p_lesson->>'end_at','')::timestamptz;
  v_status text := coalesce(nullif(p_lesson->>'status',''), 'scheduled');
  v_enrollment public.training_course_enrollments%rowtype;
begin
  if auth.uid() is null or not private.has_organization_permission(v_organization_id, 'course_schedule_manage', auth.uid()) then
    raise exception 'Course schedule management permission is required.' using errcode = '42501';
  end if;
  if v_status not in ('scheduled','cancelled') then
    raise exception 'Lessons are completed by submitting a training record.' using errcode = '22023';
  end if;
  select * into v_enrollment from public.training_course_enrollments
  where id = v_enrollment_id and organization_id = v_organization_id;
  if not found or v_enrollment.status not in ('enrolled', 'active') then
    raise exception 'Active course enrollment not found.' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.training_course_modules where id = v_module_id and course_id = v_enrollment.course_id) then
    raise exception 'Course module does not belong to the enrollment.' using errcode = '23514';
  end if;
  v_instructor_id := coalesce(v_instructor_id, v_enrollment.assigned_instructor_user_id);
  if v_instructor_id is null or not private.is_organization_instructor(v_organization_id, v_instructor_id) then
    raise exception 'An organization instructor is required.' using errcode = '42501';
  end if;
  if v_start_at is null or v_end_at is null or v_end_at <= v_start_at then
    raise exception 'Lesson start and end time are invalid.' using errcode = '22023';
  end if;
  if exists (select 1 from public.training_course_lessons where id = v_id and status = 'completed') then
    raise exception 'Completed lessons cannot be changed.' using errcode = '23514';
  end if;
  insert into public.training_course_lessons (
    id, organization_id, enrollment_id, course_module_id, instructor_user_id,
    start_at, end_at, status, notes, created_by, updated_by
  ) values (
    v_id, v_organization_id, v_enrollment_id, v_module_id, v_instructor_id,
    v_start_at, v_end_at, v_status, left(coalesce(p_lesson->>'notes',''), 1000), auth.uid(), auth.uid()
  ) on conflict (id) do update set
    enrollment_id = excluded.enrollment_id, course_module_id = excluded.course_module_id,
    instructor_user_id = excluded.instructor_user_id, start_at = excluded.start_at, end_at = excluded.end_at,
    status = excluded.status, notes = excluded.notes, updated_by = auth.uid(), updated_at = timezone('utc', now())
  where public.training_course_lessons.organization_id = v_organization_id;
  if not found then raise exception 'Lesson not found in this organization.' using errcode = 'P0002'; end if;
  return v_id;
end;
$$;

create or replace function public.save_training_course_enrollment(p_enrollment jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_organization_id uuid := nullif(p_enrollment->>'organization_id','')::uuid;
  v_course_id uuid := nullif(p_enrollment->>'course_id','')::uuid;
  v_student_person_id uuid := nullif(p_enrollment->>'student_person_id','')::uuid;
  v_student_user_id uuid := nullif(p_enrollment->>'student_user_id','')::uuid;
  v_instructor_id uuid := nullif(p_enrollment->>'assigned_instructor_user_id','')::uuid;
  v_enrollment_id uuid := coalesce(nullif(p_enrollment->>'id','')::uuid, gen_random_uuid());
  next_status text := coalesce(nullif(p_enrollment->>'status',''), 'enrolled');
  v_student record;
begin
  if auth.uid() is null or not private.has_organization_permission(v_organization_id, 'course_enrollment_manage', auth.uid()) then
    raise exception 'Course enrollment management permission is required.' using errcode = '42501';
  end if;
  if next_status not in ('enrolled','active','completed','withdrawn') then
    raise exception 'Enrollment status is invalid.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organization_training_courses assignment where assignment.organization_id = v_organization_id and assignment.course_id = v_course_id and assignment.enabled) then
    raise exception 'Course is not enabled for this organization.' using errcode = '42501';
  end if;
  select candidate.* into v_student
  from public.list_organization_students(v_organization_id) candidate
  where candidate.person_id = v_student_person_id
     or candidate.saved_person_id = v_student_person_id
     or candidate.student_user_id = v_student_person_id
  limit 1;
  if not found then
    raise exception 'The selected student is not active in this organization.' using errcode = '42501';
  end if;
  v_student_user_id := coalesce(v_student_user_id, v_student.student_user_id);
  if v_instructor_id is not null and not private.is_organization_instructor(v_organization_id, v_instructor_id) then
    raise exception 'Assigned instructor is not an organization instructor.' using errcode = '42501';
  end if;
  insert into public.training_course_enrollments (
    id, organization_id, course_id, student_person_id, student_user_id, assigned_instructor_user_id,
    status, started_at, completed_at, withdrawn_at, created_by, updated_by
  ) values (
    v_enrollment_id, v_organization_id, v_course_id, v_student_person_id, v_student_user_id, v_instructor_id, next_status,
    case when next_status in ('active','completed') then timezone('utc', now()) end,
    case when next_status = 'completed' then timezone('utc', now()) end,
    case when next_status = 'withdrawn' then timezone('utc', now()) end,
    auth.uid(), auth.uid()
  ) on conflict (organization_id, course_id, student_person_id) do update set
    student_user_id = excluded.student_user_id,
    assigned_instructor_user_id = excluded.assigned_instructor_user_id,
    status = excluded.status,
    started_at = case when excluded.status in ('active','completed') then coalesce(public.training_course_enrollments.started_at, timezone('utc', now())) else public.training_course_enrollments.started_at end,
    completed_at = case when excluded.status = 'completed' then coalesce(public.training_course_enrollments.completed_at, timezone('utc', now())) else null end,
    withdrawn_at = case when excluded.status = 'withdrawn' then timezone('utc', now()) else null end,
    updated_by = auth.uid(), updated_at = timezone('utc', now())
  returning id into v_enrollment_id;
  perform private.refresh_training_course_enrollment(v_organization_id, v_course_id, v_student_person_id);
  return v_enrollment_id;
end;
$$;

alter table public.training_course_enrollments enable row level security;
alter table public.training_course_lessons enable row level security;
revoke all on table public.training_course_enrollments from public, anon;
revoke all on table public.training_course_lessons from public, anon;
grant select on table public.training_course_enrollments to authenticated;
grant select on table public.training_course_lessons to authenticated;

create or replace function private.can_read_training_course_enrollment(
  p_organization_id uuid, p_student_user_id uuid, p_instructor_user_id uuid
)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    private.is_platform_admin(auth.uid())
    or p_student_user_id = auth.uid()
    or p_instructor_user_id = auth.uid()
    or private.has_organization_permission(p_organization_id, 'course_enrollment_manage', auth.uid())
    or private.has_organization_permission(p_organization_id, 'course_schedule_manage', auth.uid())
  );
$$;

create or replace function private.can_read_training_course_lesson(
  p_organization_id uuid, p_enrollment_id uuid, p_instructor_user_id uuid
)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    private.is_platform_admin(auth.uid())
    or p_instructor_user_id = auth.uid()
    or private.has_organization_permission(p_organization_id, 'course_schedule_manage', auth.uid())
    or exists (
      select 1 from public.training_course_enrollments enrollment
      where enrollment.id = p_enrollment_id and enrollment.student_user_id = auth.uid()
    )
  );
$$;

revoke all on function private.can_read_training_course_enrollment(uuid,uuid,uuid) from public, anon;
revoke all on function private.can_read_training_course_lesson(uuid,uuid,uuid) from public, anon;
grant execute on function private.can_read_training_course_enrollment(uuid,uuid,uuid) to authenticated;
grant execute on function private.can_read_training_course_lesson(uuid,uuid,uuid) to authenticated;

create policy training_course_enrollments_read_authorized on public.training_course_enrollments for select to authenticated
using (
  private.can_read_training_course_enrollment(
    organization_id, student_user_id, assigned_instructor_user_id
  )
);

create policy training_course_lessons_read_authorized on public.training_course_lessons for select to authenticated
using (
  private.can_read_training_course_lesson(
    organization_id, enrollment_id, instructor_user_id
  )
);

revoke all on function public.list_organization_roles(uuid) from public, anon;
revoke all on function public.save_organization_role(uuid,uuid,text,text,text[]) from public, anon;
revoke all on function public.delete_organization_role(uuid,uuid) from public, anon;
revoke all on function public.set_organization_member_custom_role(uuid,uuid,uuid) from public, anon;
revoke all on function public.list_organization_role_assignments(uuid) from public, anon;
revoke all on function public.list_training_course_enrollments(uuid) from public, anon;
revoke all on function public.list_organization_course_catalog(uuid) from public, anon;
revoke all on function public.list_organization_course_options(uuid) from public, anon;
revoke all on function public.set_organization_training_course_enabled(uuid,uuid,boolean) from public, anon;
revoke all on function public.list_training_course_lessons(uuid) from public, anon;
revoke all on function public.save_training_course_lesson(jsonb) from public, anon;
revoke all on function public.save_training_course_enrollment(jsonb) from public, anon;
grant execute on function public.list_organization_roles(uuid) to authenticated;
grant execute on function public.save_organization_role(uuid,uuid,text,text,text[]) to authenticated;
grant execute on function public.delete_organization_role(uuid,uuid) to authenticated;
grant execute on function public.set_organization_member_custom_role(uuid,uuid,uuid) to authenticated;
grant execute on function public.list_organization_role_assignments(uuid) to authenticated;
grant execute on function public.list_training_course_enrollments(uuid) to authenticated;
grant execute on function public.list_organization_course_catalog(uuid) to authenticated;
grant execute on function public.list_organization_course_options(uuid) to authenticated;
grant execute on function public.set_organization_training_course_enabled(uuid,uuid,boolean) to authenticated;
grant execute on function public.list_training_course_lessons(uuid) to authenticated;
grant execute on function public.save_training_course_lesson(jsonb) to authenticated;
grant execute on function public.save_training_course_enrollment(jsonb) to authenticated;

-- Apply the new course capabilities to the existing course/record RPCs while
-- retaining their validation and snapshot logic.
create or replace function public.list_organization_training_records(p_organization_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null or not private.has_organization_permission(p_organization_id, 'training_records_view', auth.uid()) then
    raise exception 'Training record view permission is required.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(to_jsonb(record_row) order by record_row.lesson_date desc, record_row.created_at desc), '[]'::jsonb)
  into result from public.training_records record_row
  where record_row.organization_id = p_organization_id
    and (
      private.has_organization_permission(p_organization_id, 'training_records_manage', auth.uid())
      or record_row.student_user_id = auth.uid()
      or record_row.instructor_user_id = auth.uid()
    );
  return result;
end;
$$;

do $$
declare definition text; updated_definition text;
begin
  definition := pg_catalog.pg_get_functiondef('public.list_training_record_instructors(uuid)'::regprocedure);
  updated_definition := regexp_replace(
    definition,
    'private\.is_organization_instructor\(p_organization_id, auth\.uid\(\)\)\s+or\s+private\.is_organization_manager\(p_organization_id, auth\.uid\(\)\)',
    '(private.has_organization_permission(p_organization_id, ''training_records_manage'', auth.uid()) or private.has_organization_permission(p_organization_id, ''course_enrollment_manage'', auth.uid()) or private.has_organization_permission(p_organization_id, ''course_schedule_manage'', auth.uid()))',
    'i'
  );
  if updated_definition = definition then raise exception 'Training instructor permission gate not found.'; end if;
  execute updated_definition;

  definition := pg_catalog.pg_get_functiondef('public.list_organization_students(uuid)'::regprocedure);
  updated_definition := regexp_replace(
    definition,
    'private\.is_organization_instructor\(p_organization_id, auth\.uid\(\)\)\s+or\s+private\.has_organization_permission\(p_organization_id, ''members'', auth\.uid\(\)\)',
    'private.is_organization_instructor(p_organization_id, auth.uid()) or private.has_organization_permission(p_organization_id, ''members'', auth.uid()) or private.has_organization_permission(p_organization_id, ''course_enrollment_manage'', auth.uid())',
    'i'
  );
  if updated_definition = definition then raise exception 'Course student permission gate not found.'; end if;
  execute updated_definition;

  definition := pg_catalog.pg_get_functiondef('public.list_organization_members(uuid)'::regprocedure);
  updated_definition := regexp_replace(
    definition,
    'private\.has_organization_permission\(p_organization_id, ''members'', auth\.uid\(\)\)\s+or\s+private\.is_organization_instructor\(p_organization_id, auth\.uid\(\)\)',
    'private.has_organization_permission(p_organization_id, ''members'', auth.uid()) or private.has_organization_permission(p_organization_id, ''roles_manage'', auth.uid()) or private.is_organization_instructor(p_organization_id, auth.uid())',
    'i'
  );
  if updated_definition = definition then raise exception 'Role member-list permission gate not found.'; end if;
  execute updated_definition;

  definition := pg_catalog.pg_get_functiondef('public.save_my_training_record(jsonb)'::regprocedure);
  updated_definition := regexp_replace(
    definition,
    'private\.is_organization_instructor\(v_organization_id, caller\)\s+or\s+private\.is_organization_manager\(v_organization_id, caller\)',
    'private.has_organization_permission(v_organization_id, ''training_records_manage'', caller)',
    'i'
  );
  updated_definition := replace(
    updated_definition,
    'private.is_organization_manager(existing.organization_id, caller)',
    'private.has_organization_permission(existing.organization_id, ''training_records_manage'', caller)'
  );
  if updated_definition = definition then raise exception 'Training record save permission gates not found.'; end if;
  execute updated_definition;

  definition := pg_catalog.pg_get_functiondef('public.delete_my_training_record(uuid)'::regprocedure);
  updated_definition := replace(
    definition,
    'private.is_organization_manager(organization_id, auth.uid())',
    'private.has_organization_permission(organization_id, ''training_records_manage'', auth.uid())'
  );
  if updated_definition = definition then raise exception 'Training record delete permission gate not found.'; end if;
  execute updated_definition;
end;
$$;

revoke all on function public.list_organization_training_records(uuid) from public, anon;
grant execute on function public.list_organization_training_records(uuid) to authenticated, service_role;

