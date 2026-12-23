-- St. Mary's, school year 2026/2027: a believable Term 1 for the demo school.
-- Adds only; nothing recorded before is touched. Does nothing the second time
-- (every statement hangs on the year the first one writes).
-- Run: psql "$DATABASE_URL" --single-transaction -f src/db/demo-year.sql
insert into academic_years (id, school_id, name, starts_at, ends_at, is_current)
select 'demo-y-2627', s.id, '2026/2027', '2026-09-08', '2027-07-29', true from schools s
where s.slug = 'stmarys' and s.is_test and not exists (select 1 from academic_years y where y.school_id = s.id and y.name = '2026/2027');

insert into terms (id, school_id, year_id, name, starts_at, ends_at, is_current, opened_at)
select 'demo-t-' || x.n, y.school_id, y.id, 'Term ' || x.n, x.a::date, x.b::date, x.n = 1, case when x.n = 1 then timestamp '2026-09-08 07:00' end
from academic_years y, (values (1, '2026-09-08', '2026-12-17'), (2, '2027-01-12', '2027-04-08'), (3, '2027-05-04', '2027-07-29')) x(n, a, b)
where y.id = 'demo-y-2627'
on conflict do nothing;

update academic_years set is_current = false where school_id = (select school_id from academic_years where id = 'demo-y-2627') and id <> 'demo-y-2627';

update terms set is_current = false where school_id = (select school_id from academic_years where id = 'demo-y-2627') and id <> 'demo-t-1';

insert into term_dates (id, school_id, term_id, kind, starts_on, ends_on)
select 'demo-td-' || x.k, t.school_id, t.id, x.k, x.a::date, x.b::date from terms t,
  (values ('pta', '2026-09-25', '2026-09-25'), ('midterm', '2026-10-22', '2026-10-26'), ('exams', '2026-12-07', '2026-12-11'),
          ('scores_due', '2026-12-16', '2026-12-16'), ('reports_due', '2026-12-17', '2026-12-17')) x(k, a, b)
where t.id = 'demo-t-1' on conflict do nothing;

insert into holidays (id, school_id, date, name)
select 'demo-h-' || x.d, t.school_id, x.d::date, x.n from terms t,
  (values ('2026-09-21', 'Founder''s Day'), ('2026-12-04', 'Farmers'' Day'), ('2027-03-26', 'Good Friday'), ('2027-03-29', 'Easter Monday'), ('2027-07-01', 'Republic Day')) x(d, n)
where t.id = 'demo-t-1' on conflict do nothing;

insert into enrollments (id, school_id, student_id, year_id, class_id)
select gen_random_uuid()::text, st.school_id, st.id, y.id, st.class_id from students st join academic_years y on y.school_id = st.school_id
where y.id = 'demo-y-2627' and st.status = 'active' and st.class_id is not null on conflict do nothing;

-- who teaches what: primary by the class teacher, JHS by subject; cells already pinned stay
insert into teaching_assignments (id, school_id, teacher_id, class_id, subject_id)
select gen_random_uuid()::text, c.school_id, case when l.code like 'b_' and l.code < 'b7' then c.class_teacher_id else tt.id end, c.id, ss.subject_id
from classes c join levels l on l.id = c.level_id
join section_subjects ss on ss.school_id = c.school_id and ss.section = case when l.code in ('b7', 'b8', 'b9') then 'jhs' else 'primary' end
join subjects su on su.id = ss.subject_id
left join lateral (
  -- mathematics is the teacher with the demo login; the rest are teachers with no primary or preschool class of their own
  select id from (select st.id, case when st.user_id is not null then 0 else row_number() over (partition by st.user_id is null order by st.id) end rn from staff st
    where st.school_id = c.school_id and st.staff_role = 'teacher' and st.status = 'active' and st.deleted_at is null
      and (st.user_id is not null or not exists (select 1 from classes c2 join levels l2 on l2.id = c2.level_id where c2.class_teacher_id = st.id and l2.code !~ '^b[789]$'))) q
  where q.rn = case split_part(su.name, ' ', 1) when 'Mathematics' then 0 when 'English' then 1 when 'Science' then 2 when 'Religious' then 3
    when 'Creative' then 4 when 'Ghanaian' then 4 when 'Computing' then 5 else 6 end limit 1) tt on true
where c.school_id = (select school_id from terms where id = 'demo-t-1') and l.code ~ '^b[1-9]$'
  and coalesce(case when l.code < 'b7' then c.class_teacher_id else tt.id end, '') <> ''
on conflict do nothing;

-- the week: every teaching period of every class from KG up; no teacher in two rooms
insert into timetable_entries (id, school_id, class_id, subject_id, slot_id, day)
with sec as (
  select c.id class_id, c.school_id, case when l.code in ('b7', 'b8', 'b9') then 'jhs' when l.code ~ '^b[1-6]$' then 'primary' else 'preschool' end section,
    row_number() over (order by l.sort_order, c.id) - 1 as k
  from classes c join levels l on l.id = c.level_id where c.school_id = (select school_id from terms where id = 'demo-t-1') and l.sort_order > 0),
sub as (
  select ss.section, ss.subject_id, count(*) over (partition by ss.section) n,
    row_number() over (partition by ss.section order by position(split_part(su.name, ' ', 1) in 'English Mathematics Creative Our Science Religious Social Ghanaian Computing'), su.id) - 1 as i
  from section_subjects ss join subjects su on su.id = ss.subject_id where ss.school_id = (select school_id from terms where id = 'demo-t-1')),
slot as (
  select id, section, row_number() over (partition by section order by start_min) - 1 as p from period_slots
  where kind = 'teaching' and school_id = (select school_id from terms where id = 'demo-t-1'))
select gen_random_uuid()::text, sec.school_id, sec.class_id, sub.subject_id, slot.id, d.day::weekday
from sec join slot on slot.section = sec.section
cross join (values ('mon', 0), ('tue', 1), ('wed', 2), ('thu', 3), ('fri', 4)) d(day, o)
join sub on sub.section = sec.section and sub.i = (slot.p + d.o * 3 + sec.k) % sub.n
on conflict do nothing;

-- registers: every school day of the term. Three days are left for the tester
-- to mark: a normal Tuesday, the Tuesday of exams, and the last day.
insert into attendance_records (id, school_id, student_id, class_id, term_id, date, status, marked_by, created_at)
select gen_random_uuid()::text, st.school_id, st.id, st.class_id, t.id, d::date,
  case when h % 100 < 4 then 'absent' when h % 100 < 8 then 'late' else 'present' end, 'demo', d + interval '7 hours 50 minutes'
from terms t join students st on st.school_id = t.school_id and st.status = 'active' and st.class_id is not null
join classes c on c.id = st.class_id join levels l on l.id = c.level_id
cross join generate_series(t.starts_at::timestamp, t.ends_at::timestamp, interval '1 day') d
cross join lateral (select abs(hashtext(st.id || d::date::text)::bigint) h) x
where t.id = 'demo-t-1' and extract(isodow from d) < 6
  and not exists (select 1 from holidays ho where ho.school_id = t.school_id and ho.date = d::date)
  and not (d::date between '2026-10-22' and '2026-10-26')
  and d::date <> '2026-12-17'
  and not (d::date in ('2026-10-06', '2026-12-08') and l.sort_order in (0, 3, 7, 12))
on conflict do nothing;

-- fees: last term's price list, billed to everyone, due after four weeks
insert into fee_items (id, school_id, fee_type_id, term_id, level_id, class_id, amount_pesewas, due_date)
select gen_random_uuid()::text, f.school_id, f.fee_type_id, 'demo-t-1', f.level_id, f.class_id, f.amount_pesewas, '2026-10-06'
from fee_items f join terms t on t.id = f.term_id
where t.name = 'Term 2' and t.starts_at = '2026-01-06' and f.school_id = (select school_id from terms where id = 'demo-t-1')
  and not exists (select 1 from fee_items x where x.term_id = 'demo-t-1');

insert into fee_invoices (id, school_id, student_id, term_id, invoice_no, total_pesewas, paid_pesewas, status, due_date, created_at)
select 'demo-i-' || st.id, st.school_id, st.id, 'demo-t-1',
  'INV 2026-' || lpad((coalesce((select value from doc_counters dc where dc.school_id = st.school_id and dc.key = 'invoice-2026'), 0) + row_number() over (order by st.admission_no, st.id))::text, 6, '0'),
  b.fee + b.owed, 0, 'unpaid', '2026-10-06', '2026-09-09 09:00'
from students st join classes c on c.id = st.class_id
cross join lateral (select
  coalesce((select sum(f.amount_pesewas) from fee_items f where f.term_id = 'demo-t-1' and f.level_id = c.level_id and (f.class_id is null or f.class_id = c.id)), 0)::int fee,
  greatest(0, coalesce((select sum(le.debit_pesewas - le.credit_pesewas) from ledger_entries le where le.school_id = st.school_id and le.student_id = st.id), 0))::int owed) b
where st.school_id = (select school_id from terms where id = 'demo-t-1') and st.status = 'active' and b.fee > 0
on conflict do nothing;

insert into fee_invoice_lines (id, school_id, invoice_id, label, amount_pesewas, source, sort_order)
select gen_random_uuid()::text, i.school_id, i.id, 'Balance brought forward', o.owed, 'carry_forward', 0
from fee_invoices i cross join lateral (select coalesce(sum(debit_pesewas - credit_pesewas), 0)::int owed from ledger_entries le where le.school_id = i.school_id and le.student_id = i.student_id) o
where i.term_id = 'demo-t-1' and i.id like 'demo-i-%' and o.owed > 0 and not exists (select 1 from fee_invoice_lines l where l.invoice_id = i.id);

insert into fee_invoice_lines (id, school_id, invoice_id, label, amount_pesewas, source, fee_type_id, sort_order)
select gen_random_uuid()::text, i.school_id, i.id, ft.name, f.amount_pesewas, 'item', ft.id, 1 + ft.sort_order
from fee_invoices i join students st on st.id = i.student_id join classes c on c.id = st.class_id
join fee_items f on f.term_id = i.term_id and f.level_id = c.level_id and (f.class_id is null or f.class_id = c.id) join fee_types ft on ft.id = f.fee_type_id
where i.term_id = 'demo-t-1' and i.id like 'demo-i-%' and not exists (select 1 from fee_invoice_lines l where l.invoice_id = i.id and l.source = 'item');

insert into ledger_entries (id, school_id, student_id, kind, debit_pesewas, credit_pesewas, ref_id, memo, created_by, at)
select 'demo-li-' || i.student_id, i.school_id, i.student_id, 'invoice', (select sum(amount_pesewas) from fee_invoice_lines l where l.invoice_id = i.id and l.source = 'item'), 0,
  i.id, i.invoice_no || ' · Term 1 bill', 'demo', '2026-09-09 09:00'
from fee_invoices i where i.id like 'demo-i-%' on conflict do nothing;

insert into fee_payments (id, school_id, invoice_id, amount_pesewas, method, reference, receipt_no, recorded_by, created_at)
select 'demo-p-' || i.student_id, i.school_id, i.id, case when h % 100 < 62 then i.total_pesewas else i.total_pesewas / 2 end,
  (array['momo', 'cash', 'bank'])[1 + h % 3], 'demo-pay-' || i.student_id,
  '2026-' || lpad((coalesce((select value from doc_counters dc where dc.school_id = i.school_id and dc.key = 'receipt-2026'), 0) + row_number() over (order by i.invoice_no))::text, 6, '0'),
  'demo', timestamp '2026-09-10 10:00' + (h % 50) * interval '1 day'
from fee_invoices i cross join lateral (select abs(hashtext(i.student_id)::bigint) h) x
where i.id like 'demo-i-%' and h % 100 < 82 on conflict do nothing;

update fee_invoices i set paid_pesewas = p.amount_pesewas, status = (case when p.amount_pesewas >= i.total_pesewas then 'paid' else 'part_paid' end)::invoice_status
from fee_payments p where p.invoice_id = i.id and i.id like 'demo-i-%' and p.id = 'demo-p-' || i.student_id and i.paid_pesewas = 0;

insert into ledger_entries (id, school_id, student_id, kind, debit_pesewas, credit_pesewas, ref_id, memo, created_by, at)
select 'demo-lp-' || i.student_id, p.school_id, i.student_id, 'payment', 0, p.amount_pesewas, p.id, 'Receipt ' || p.receipt_no || ' · ' || p.method, 'demo', p.created_at
from fee_payments p join fee_invoices i on i.id = p.invoice_id where p.id like 'demo-p-%' on conflict do nothing;

insert into doc_counters (school_id, key, value)
select school_id, 'invoice-2026', max(right(invoice_no, 6)::int) from fee_invoices where id like 'demo-i-%' group by school_id
union all select school_id, 'receipt-2026', max(right(receipt_no, 6)::int) from fee_payments where id like 'demo-p-%' group by school_id
on conflict (school_id, key) do update set value = greatest(doc_counters.value, excluded.value);

-- marks: every class test is in; the exam is in for most sheets, not all
insert into score_sheets (id, school_id, term_id, class_id, subject_id, component_id, out_of, submitted, submitted_by, submitted_at)
select gen_random_uuid()::text, c.school_id, 'demo-t-1', c.id, ss.subject_id, ac.id, case when ac.is_exam then 100 else 20 end, true, 'demo',
  case when ac.is_exam then timestamp '2026-12-14 15:00' else timestamp '2026-10-02 15:00' + ac.sort_order * interval '28 days' end
from classes c join levels l on l.id = c.level_id and l.code ~ '^b[1-9]$'
join assessment_components ac on ac.school_id = c.school_id and ac.section = case when l.code >= 'b7' then 'jhs' else 'primary' end
join section_subjects ss on ss.school_id = c.school_id and ss.section = ac.section join subjects su on su.id = ss.subject_id
where c.school_id = (select school_id from terms where id = 'demo-t-1')
  and not (ac.is_exam and (abs(hashtext(l.code || su.name)::bigint) % 6 = 0 or (l.code in ('b8', 'b9') and su.name = 'Mathematics')))
on conflict do nothing;

insert into component_scores (id, school_id, term_id, class_id, subject_id, component_id, student_id, raw, entered_by, updated_at)
select gen_random_uuid()::text, sh.school_id, sh.term_id, sh.class_id, sh.subject_id, sh.component_id, st.id,
  round(sh.out_of * least(0.98, greatest(0.2, 0.42 + (a % 40) / 100.0 + (b % 21 - 10) / 100.0))::numeric), 'demo', sh.submitted_at
from score_sheets sh join students st on st.class_id = sh.class_id and st.status = 'active'
cross join lateral (select abs(hashtext(st.id)::bigint) a, abs(hashtext(st.id || sh.subject_id || sh.component_id)::bigint) b) x
where sh.term_id = 'demo-t-1' and sh.submitted_by = 'demo' on conflict do nothing;

insert into skill_ratings (school_id, student_id, term_id, domain_id, rating, rated_by)
select st.school_id, st.id, 'demo-t-1', d.id, (array['emerging', 'developing', 'developing', 'secure', 'secure'])[1 + abs(hashtext(st.id || d.id)::bigint) % 5], 'demo'
from students st join classes c on c.id = st.class_id join levels l on l.id = c.level_id and l.preschool join skill_domains d on d.school_id = st.school_id
where st.school_id = (select school_id from terms where id = 'demo-t-1') and st.status = 'active' on conflict do nothing;

insert into assignments (id, school_id, class_id, subject_id, title, instructions, due_date, created_by, created_at)
select 'demo-a-' || x.n || '-' || l.code, c.school_id, c.id, ta.subject_id, x.title, x.how, x.due::date, 'demo', x.due::timestamp - interval '5 days'
from classes c join levels l on l.id = c.level_id and l.code in ('b6', 'b7', 'b8', 'b9')
join (values (1, 'Mathematics', 'Fractions: exercise 3, questions 1 to 10', 'Show your working in your exercise book.', '2026-10-09'),
             (2, 'English Language', 'Write a letter to a friend about your mid-term break', 'One page. Remember the address and the date.', '2026-10-30'),
             (3, 'Science', 'Draw and label the parts of a flower', 'Use a pencil. A full page.', '2026-11-20'),
             (4, 'Mathematics', 'Revision paper before exams', 'Do every question. We go through it in class.', '2026-12-03')) x(n, subj, title, how, due) on true
join subjects su on su.school_id = c.school_id and su.name = x.subj
join teaching_assignments ta on ta.class_id = c.id and ta.subject_id = su.id
where c.school_id = (select school_id from terms where id = 'demo-t-1') on conflict do nothing;

insert into submissions (assignment_id, student_id, school_id, note, submitted_at, mark, feedback)
select a.id, st.id, a.school_id, 'Done in my exercise book.', a.due_date - interval '1 day' + interval '17 hours',
  case when a.id like 'demo-a-4-%' and h % 3 = 0 then null else 5 + h % 6 end, case when a.id like 'demo-a-4-%' and h % 3 = 0 then null else 'Good work.' end
from assignments a join students st on st.class_id = a.class_id and st.status = 'active' cross join lateral (select abs(hashtext(a.id || st.id)::bigint) h) x
where a.id like 'demo-a-%' and h % 10 < 8 on conflict do nothing;

insert into events (id, school_id, title, description, starts_at)
select 'demo-e-' || x.n, t.school_id, x.title, x.d, x.at::timestamp from terms t,
  (values (1, 'Inter-house sports', 'At the school park. Parents are welcome.', '2026-11-13 09:00'), (2, 'Carols night', 'Every class sings. Doors open at 5pm.', '2026-12-15 17:30'),
          (3, 'Our Day', 'Last day of term. Wear your own clothes.', '2026-12-17 08:00'), (4, 'Open day for new parents', 'Meet the teachers and see the classrooms.', '2027-01-23 09:00')) x(n, title, d, at)
where t.id = 'demo-t-1' on conflict do nothing;

insert into announcements (id, school_id, title, body, created_by, created_at)
select 'demo-n-1', school_id, 'End of term exams', 'Exams run from Monday 7 to Friday 11 December. Children should be in school by 7:30 with a pen, a pencil and a ruler.', 'demo', '2026-11-30 08:00'
from terms where id = 'demo-t-1' on conflict do nothing;
