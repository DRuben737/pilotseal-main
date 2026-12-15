begin;
create extension if not exists pgtap with schema extensions;
select no_plan();

select has_table('public', 'organization_roles', 'schools have configurable roles');
select has_table('public', 'training_course_enrollments', 'course enrollment lifecycle exists');
select has_table('public', 'training_course_lessons', 'course lessons can be scheduled independently of Billing');
select has_function('public', 'save_organization_role', array['uuid','uuid','text','text','text[]'], 'custom roles can be saved');
select has_function('public', 'save_training_course_enrollment', array['jsonb'], 'course enrollment can be saved without Billing');
select has_function('public', 'list_organization_course_catalog', array['uuid'], 'course catalog has its own permission boundary');
select has_function('public', 'set_organization_training_course_enabled', array['uuid','uuid','boolean'], 'course catalog can be managed independently');
select has_function('public', 'save_training_course_lesson', array['jsonb'], 'course lessons can be scheduled');

select set_config('course_loop.owner', (select id::text from public.profiles where email = 'pilot.one@example.test'), true);
select set_config('course_loop.cfi', (select id::text from public.profiles where email = 'cfi@example.test'), true);
select set_config('course_loop.organization', '10000000-0000-4000-8000-000000000001', true);
select set_config('course_loop.course', (select id::text from public.training_courses where stable_key = 'usats.instrument-rating-airplane-single-engine-land.rev-0'), true);

update public.organization_members member
set organization_role_id = role.id
from public.organization_roles role
where member.organization_id = current_setting('course_loop.organization')::uuid
  and member.user_id = current_setting('course_loop.owner')::uuid
  and role.organization_id = member.organization_id
  and role.system_key = 'school_admin';

select set_config('request.jwt.claim.sub', current_setting('course_loop.owner'), true);
set local role authenticated;

select set_config(
  'course_loop.student_person',
  (select coalesce(person_id, saved_person_id, student_user_id)::text
   from public.list_organization_students(current_setting('course_loop.organization')::uuid)
   where student_user_id = current_setting('course_loop.owner')::uuid
   limit 1),
  true
);

select lives_ok(
  format($sql$select public.save_organization_role(%L::uuid, null, 'Course Coordinator', '', array['course_catalog_view','course_enrollment_view','course_enrollment_manage'])$sql$, current_setting('course_loop.organization')),
  'school admin can compose an independent course role'
);

select is(
  (select count(*)::integer from public.list_organization_roles(current_setting('course_loop.organization')::uuid) where name = 'Course Coordinator'),
  1,
  'custom role is returned to the school'
);

select lives_ok(
  format($sql$select public.save_training_course_enrollment(jsonb_build_object(
    'organization_id', %L, 'course_id', %L,
    'student_person_id', %L, 'student_user_id', %L,
    'assigned_instructor_user_id', %L, 'status', 'enrolled'
  ))$sql$,
    current_setting('course_loop.organization'),
    current_setting('course_loop.course'),
    current_setting('course_loop.student_person'),
    current_setting('course_loop.owner'),
    current_setting('course_loop.cfi')
  ),
  'authorized enrollment works without a billing record'
);

select is(
  (select status from public.training_course_enrollments
   where organization_id = current_setting('course_loop.organization')::uuid
     and course_id = current_setting('course_loop.course')::uuid
     and student_person_id = current_setting('course_loop.student_person')::uuid),
  'enrolled',
  'course lifecycle begins at enrolled'
);

select lives_ok(
  format(
    $sql$select public.save_training_course_lesson(jsonb_build_object(
      'organization_id', %L, 'enrollment_id', %L, 'course_module_id', %L,
      'instructor_user_id', %L, 'start_at', '2027-01-15T15:00:00Z',
      'end_at', '2027-01-15T17:00:00Z', 'status', 'scheduled', 'notes', 'Synthetic lesson'
    ))$sql$,
    current_setting('course_loop.organization'),
    (select id::text from public.training_course_enrollments
     where organization_id = current_setting('course_loop.organization')::uuid
       and course_id = current_setting('course_loop.course')::uuid
       and student_person_id = current_setting('course_loop.student_person')::uuid),
    (select id::text from public.training_course_modules
     where course_id = current_setting('course_loop.course')::uuid
     order by stage_number, module_number limit 1),
    current_setting('course_loop.cfi')
  ),
  'authorized course manager can schedule an enrolled course lesson'
);

select is(
  (select status from public.training_course_lessons
   where organization_id = current_setting('course_loop.organization')::uuid limit 1),
  'scheduled',
  'course lesson lifecycle begins at scheduled'
);

select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'training_course_enrollments'
      and column_name in ('invoice_id', 'payment_id', 'wallet_id', 'billing_id')
  ),
  'course enrollment has no Billing dependency'
);

reset role;
select * from finish();
rollback;
