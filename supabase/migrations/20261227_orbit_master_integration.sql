-- Additive MASTER / Voca paper / academy schedule storage. Seed question bank separately,
-- privately: never place production answer keys in public Git or an exposed schema.
begin;

create schema if not exists orbit_private;
revoke all on schema orbit_private from public, anon, authenticated;
create table if not exists orbit_private.master_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 state jsonb not null default '{"v":1,"attempts":[],"links":{},"exams":[],"exposedExam":[],"scope":null,"examDate":""}',
 updated_at timestamptz not null default now()
);
create table if not exists orbit_private.master_events (
 user_id uuid not null references auth.users(id) on delete cascade,
 event_id text not null check (length(event_id) between 1 and 180),
 revision integer not null check (revision > 0),
 data jsonb not null,
 primary key(user_id,event_id)
);
create table if not exists orbit_private.academy_schedules (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision integer not null default 0 check(revision >= 0),
 data jsonb not null default '{"rules":[],"exceptions":[],"frozenByMonth":{}}'
);
create table if not exists orbit_private.teaching_bank (
 item_id text primary key,
 version integer not null check(version > 0),
 standard text not null,
 family text unique not null,
 category text not null check(category in('concept','application','reasoning')),
 prompt text not null,
 options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options) between 2 and 8),
 answer integer not null check(answer >= 0 and answer < jsonb_array_length(options)),
 explanation text not null
);
create table if not exists orbit_private.teaching_guard (
 user_id uuid primary key references auth.users(id) on delete cascade
);
create table if not exists orbit_private.teaching_attempts (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 day_kst date not null,
 scope text[] not null,
 questions jsonb not null check(jsonb_typeof(questions)='array' and jsonb_array_length(questions)=10),
 status text not null default 'open' check(status in('open','complete','expired')),
 result jsonb,
 created_at timestamptz not null default now(),
 completed_at timestamptz
);
create unique index if not exists orbit_teaching_one_open_idx on orbit_private.teaching_attempts(user_id) where status='open';
create index if not exists orbit_teaching_user_idx on orbit_private.teaching_attempts(user_id,created_at);
create table if not exists orbit_private.teaching_awards (
 user_id uuid not null references auth.users(id) on delete cascade,
 day_kst date not null,
 attempt_id uuid not null unique references orbit_private.teaching_attempts(id) on delete cascade,
 coupon_id text not null,
 issued_at timestamptz not null default now(),
 primary key(user_id,day_kst)
);
create table if not exists orbit_private.voca_words (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 deck_id uuid not null references public.voca_decks(id) on delete cascade,
 unit_no integer not null check(unit_no between 1 and 500),
 english text not null check(char_length(english) between 1 and 200),
 english_norm text not null,
 korean text not null check(char_length(korean) between 1 and 300),
 version integer not null default 1 check(version > 0),
 created_at timestamptz not null default now(),
 unique(user_id,deck_id,unit_no,english_norm,korean)
);
create index if not exists orbit_voca_words_deck_idx on orbit_private.voca_words(deck_id,unit_no);
create table if not exists orbit_private.voca_paper_exams (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 deck_id uuid not null references public.voca_decks(id) on delete cascade,
 deck_title text not null,
 unit_from integer not null check(unit_from between 1 and 500),
 unit_to integer not null check(unit_to >= unit_from and unit_to <= 500),
 direction text not null check(direction in('en_ko','ko_en','mixed')),
 questions jsonb not null check(jsonb_typeof(questions)='array' and jsonb_array_length(questions) between 1 and 40),
 request_id uuid not null,
 created_at timestamptz not null default now(),
 unique(user_id,request_id)
);
create index if not exists orbit_voca_paper_deck_idx on orbit_private.voca_paper_exams(deck_id,unit_to);
do $$
declare t text;
begin
 foreach t in array array['master_accounts','master_events','academy_schedules','teaching_bank','teaching_guard','teaching_attempts','teaching_awards','voca_words','voca_paper_exams'] loop
  execute format('alter table orbit_private.%I enable row level security', t);
  execute format('revoke all on table orbit_private.%I from public, anon, authenticated', t);
 end loop;
end $$;

-- Client CRUD remains as before for existing legacy coupons. Protected MASTER reward
-- rows can only be issued by the trusted marking RPC, and can only advance through
-- existing Bookleader redemption statuses. No client-supplied timestamps/metadata.
alter table public.bookleader_coupons add column if not exists issuer text not null default 'legacy';
do $$begin
 if not exists(select 1 from pg_constraint where conrelid='public.bookleader_coupons'::regclass and conname='orbit_coupon_issuer_valid') then
  alter table public.bookleader_coupons add constraint orbit_coupon_issuer_valid check(issuer in ('legacy','master_teaching') and
   (issuer='legacy' or (id like 'master-teach:%' and prize_id='master_teaching' and label='MASTER · 가르치기 만점')));
 end if;
end $$;
create or replace function orbit_private.guard_master_coupon() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare old_protected boolean:=false; new_protected boolean:=false;
begin
 if current_user not in ('anon','authenticated') then
  if tg_op='DELETE' then return old; else return new; end if;
 end if;
 if tg_op <> 'INSERT' then
  old_protected := old.issuer='master_teaching' or old.id like 'master-teach:%'
        or coalesce(old.prize_id,'')='master_teaching';
 end if;
 if tg_op <> 'DELETE' then
  new_protected := new.issuer<>'legacy' or new.id like 'master-teach:%'
        or coalesce(new.prize_id,'')='master_teaching' or new.label='MASTER · 가르치기 만점';
 end if;
 if tg_op='INSERT' then
  if new_protected then raise exception 'MASTER 쿠폰은 서버에서만 발행할 수 있습니다.'; end if;
  return new;
 end if;
 if tg_op='DELETE' then
  if old_protected then raise exception 'MASTER 발행 쿠폰을 삭제할 수 없습니다.'; end if;
  return old;
 end if;
 if not old_protected and not new_protected then return new; end if;
 if not old_protected or not new_protected or
    (to_jsonb(old) - array['status','requested_at','approved_at','used_at'])
       is distinct from (to_jsonb(new) - array['status','requested_at','approved_at','used_at']) then
  raise exception 'MASTER 쿠폰의 발행 정보를 변경할 수 없습니다.';
 end if;
 -- Same-status retries are idempotent and cannot edit timestamps.
 if new.status=old.status then return old; end if;
 if not ((old.status='issued' and new.status='requested') or
         (old.status='requested' and new.status='approved') or
         (old.status='approved' and new.status='used')) then
  raise exception 'MASTER 쿠폰 상태는 순서대로 진행해야 합니다.';
 end if;
 new.requested_at := old.requested_at;
 new.approved_at := old.approved_at;
 new.used_at := old.used_at;
 if new.status='requested' then new.requested_at:=clock_timestamp();
 elsif new.status='approved' then new.approved_at:=clock_timestamp();
 else new.used_at:=clock_timestamp(); end if;
 return new;
end $$;
revoke all on function orbit_private.guard_master_coupon() from public, anon, authenticated;
drop trigger if exists orbit_master_coupon_guard on public.bookleader_coupons;
create trigger orbit_master_coupon_guard before insert or update or delete on public.bookleader_coupons
 for each row execute function orbit_private.guard_master_coupon();

-- Private helper: preserve order and accept immutable records by ID. A divergent ID
-- cannot overwrite another device's answer, result or assessment.
create or replace function orbit_private.master_merge_records(p_old jsonb, p_new jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare item jsonb; result jsonb;
begin
 if jsonb_typeof(p_new) is distinct from 'array' or jsonb_array_length(p_new)>2000 then raise exception '기록 형식 또는 개수 오류'; end if;
 for item in select value from jsonb_array_elements(p_new) loop
  if jsonb_typeof(item) is distinct from 'object' or length(coalesce(item->>'id','')) not between 1 and 180 or octet_length(item::text)>12000 then raise exception '기록 형식 오류'; end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_new) n group by n->>'id' having count(distinct n)>1)
 or exists(select 1 from jsonb_array_elements(p_new) n join jsonb_array_elements(p_old) o on n->>'id'=o->>'id' where n is distinct from o)
 then raise exception '기존 기록 ID 충돌'; end if;
 with additions as (
 select distinct on (n->>'id') n,ord from jsonb_array_elements(p_new) with ordinality v(n,ord)
 where not exists(select 1 from jsonb_array_elements(p_old) o where o->>'id'=n->>'id')
 order by n->>'id',ord
 )
 select p_old||coalesce(jsonb_agg(n order by ord),'[]') into result from additions;
 if jsonb_array_length(result)>20000 then raise exception '기록 한도를 초과했습니다.'; end if;
 return result;
end $$;
revoke all on function orbit_private.master_merge_records(jsonb,jsonb) from public, anon, authenticated;

-- Learner records are self-practice telemetry, not trusted proof for coupon issuance.
-- This is a single account scoped sync; dad tests cannot mutate the learner record.
create or replace function public.master_sync(p_state jsonb default '{}',p_events jsonb default '[]')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid:=auth.uid(); st jsonb; ev jsonb; prev jsonb; rev integer; seg jsonb; exposures jsonb; all_events jsonb; attempts jsonb; exams jsonb;
  ev_day date; seg_start timestamptz; seg_end timestamptz; last_end timestamptz; span interval; attempt jsonb;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 if jsonb_typeof(p_state) is distinct from 'object' or octet_length(p_state::text)>4000000
    or jsonb_typeof(p_events) is distinct from 'array' or jsonb_array_length(p_events)>2000 or octet_length(p_events::text)>4000000 then
  raise exception '기록 형식 또는 크기 오류';
 end if;
 if p_state ? 'v' and p_state->>'v' is distinct from '1' then raise exception '지원하지 않는 기록 버전'; end if;
 insert into orbit_private.master_accounts(user_id) values(uid) on conflict do nothing;
 select state into st from orbit_private.master_accounts where user_id=uid for update;
 attempts:=coalesce(p_state->'attempts','[]'::jsonb); exams:=coalesce(p_state->'exams','[]'::jsonb);
 if jsonb_typeof(attempts) is distinct from 'array' or jsonb_typeof(exams) is distinct from 'array' then raise exception '학습 기록 형식 오류'; end if;
 for ev in select value from jsonb_array_elements(attempts) loop
  if ev->>'mode' not in ('practice','exam') or ev->>'mode' is null
  or coalesce(ev->>'itemId','') !~ '^[A-Za-z0-9-]{1,120}$' or length(coalesce(ev->>'standard','')) not between 1 and 80 or coalesce(ev->>'version','') !~ '^[1-9][0-9]{0,7}$' or coalesce(ev->>'at','') !~ '^\d{4}-\d{2}-\d{2}$'
  or (ev->>'at')::date > timezone('Asia/Seoul',clock_timestamp())::date or not (ev ? 'correct')
  or jsonb_typeof(ev->'correct') not in ('boolean','null') or length(coalesce(ev->>'answer',''))>4000 then raise exception '학습 문항 기록 오류'; end if;
 end loop;
 for ev in select value from jsonb_array_elements(exams) loop
  if coalesce(ev->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' or (ev->>'date')::date>timezone('Asia/Seoul',clock_timestamp())::date or jsonb_typeof(ev->'itemIds') is distinct from 'array' or jsonb_array_length(ev->'itemIds') not between 1 and 100
  then raise exception '모의고사 기록 오류'; end if;
 end loop;
 st:=jsonb_set(st,'{attempts}',orbit_private.master_merge_records(st->'attempts',attempts));
 st:=jsonb_set(st,'{exams}',orbit_private.master_merge_records(st->'exams',exams));
 exposures:=coalesce(p_state->'exposedExam','[]'::jsonb);
 if jsonb_typeof(exposures) is distinct from 'array' or jsonb_array_length(exposures)>2000 then raise exception '노출 기록 오류'; end if;
 for ev in select value from jsonb_array_elements(exposures) loop
  if jsonb_typeof(ev) is distinct from 'string' or length(ev#>>'{}')>180 then raise exception '노출 기록 오류'; end if;
  if not ((st->'exposedExam') @> jsonb_build_array(ev)) then st:=jsonb_set(st,'{exposedExam}',st->'exposedExam'||jsonb_build_array(ev)); end if;
 end loop;
 if jsonb_array_length(st->'exposedExam')>20000 then raise exception '노출 기록 한도 초과'; end if;
 if p_state ? 'links' then
  if jsonb_typeof(p_state->'links') is distinct from 'object' or octet_length((p_state->'links')::text)>12000 then raise exception '연결 설정 오류'; end if;
  if exists(select 1 from jsonb_each(p_state->'links') x where length(x.key)>180 or jsonb_typeof(x.value) is distinct from 'string' or length(x.value#>>'{}')>80) then raise exception '연결 설정 오류'; end if;
  st:=jsonb_set(st,'{links}',p_state->'links');
 end if;
 if p_state ? 'scope' then
  if jsonb_typeof(p_state->'scope') not in ('array','null') or octet_length((p_state->'scope')::text)>12000 then raise exception '범위 설정 오류'; end if;
  if jsonb_typeof(p_state->'scope')='array' and exists(select 1 from jsonb_array_elements(p_state->'scope') x where jsonb_typeof(x) is distinct from 'string' or length(x#>>'{}')>80) then raise exception '범위 설정 오류'; end if;
  st:=jsonb_set(st,'{scope}',p_state->'scope');
 end if;
 if p_state ? 'examDate' then
  if jsonb_typeof(p_state->'examDate') is distinct from 'string' or (p_state->>'examDate'<>'' and p_state->>'examDate' !~ '^\d{4}-\d{2}-\d{2}$') then raise exception '시험일 설정 오류'; end if;
  st:=jsonb_set(st,'{examDate}',p_state->'examDate');
 end if;
 for ev in select value from jsonb_array_elements(p_events) loop
  if jsonb_typeof(ev) is distinct from 'object' or ev->>'source' is distinct from 'master'
     or ev ? 'ownerId' or ev ? 'user_id' or ev ? 'userId'
     or ev->>'learnerConfirmed' is distinct from 'true'
     or ev->>'subject' is distinct from '통합과학' or ev->>'mode' is distinct from 'self'
     or coalesce(ev->>'kind','') not in ('activity','outcome')
     or length(coalesce(ev->>'id','')) not between 1 and 180
     or coalesce(ev->>'revision','') !~ '^[1-9][0-9]{0,8}$'
     or coalesce(ev->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
     or (ev->>'date')::date > timezone('Asia/Seoul',clock_timestamp())::date
     or (ev->>'updatedAt') is null or (ev->>'updatedAt')::timestamptz > clock_timestamp()+interval '5 min'
     or octet_length(ev::text)>60000 then raise exception '학습 활동 형식 오류'; end if;
  ev_day:=(ev->>'date')::date;
  if ev->>'kind'='activity' then
   if ev->>'durationKind' is distinct from 'timed' or jsonb_typeof(ev->'segments') is distinct from 'array' or jsonb_array_length(ev->'segments') not between 1 and 1000 then raise exception '활동 시간 형식 오류'; end if;
   last_end:=null;span:=interval '0';
   for seg in select value from jsonb_array_elements(ev->'segments') loop
    if seg->>'start' is null or seg->>'end' is null then raise exception '활동 시간 구간 오류'; end if;
    seg_start:=(seg->>'start')::timestamptz;seg_end:=(seg->>'end')::timestamptz;
    if seg_end<=seg_start or (last_end is not null and seg_start<last_end) or
       timezone('Asia/Seoul',seg_start)::date not between ev_day and ev_day+1 or
       timezone('Asia/Seoul',seg_end)::date not between ev_day and ev_day+1 or
       seg_end>clock_timestamp()+interval '5 min' or seg_end>(ev->>'updatedAt')::timestamptz+interval '1 sec'
       then raise exception '활동 시간 구간 오류'; end if;
    span:=span+(seg_end-seg_start);last_end:=seg_end;
   end loop;
   if span>interval '12 hours' then raise exception '활동 시간 구간 한도 초과'; end if;
  else
   if ev->>'durationKind' is distinct from 'unknown' or ev->>'items' is distinct from '1'
      or coalesce(ev->>'correct','') not in ('0','1') or coalesce(ev->>'wrong','') not in ('0','1') or coalesce(ev->>'written','') not in ('0','1')
      or (ev->>'correct')::integer+(ev->>'wrong')::integer+(ev->>'written')::integer<>1 then raise exception '학습 성과 형식 오류'; end if;
   select value into attempt from jsonb_array_elements(st->'attempts') where value->>'id'=ev->>'id' limit 1;
   if not found or attempt->>'itemId' is distinct from ev->>'itemId' or attempt->>'version' is distinct from ev->>'itemVersion'
      or attempt->>'standard' is distinct from ev->>'standard' or attempt->>'mode' is distinct from ev->>'assessmentMode'
      or attempt->>'at' is distinct from ev->>'date'
      or (ev->>'correct')::integer<>(case when attempt->>'correct'='true' then 1 else 0 end)
      or (ev->>'wrong')::integer<>(case when attempt->>'correct'='false' then 1 else 0 end)
      or (ev->>'written')::integer<>(case when attempt->'correct'='null'::jsonb then 1 else 0 end)
   then raise exception '학습 답안과 활동 성과가 일치하지 않습니다.'; end if;
  end if;
  rev:=(ev->>'revision')::integer;
  select data into prev from orbit_private.master_events where user_id=uid and event_id=ev->>'id';
  if found and (prev->>'kind' is distinct from ev->>'kind' or prev->>'date' is distinct from ev->>'date') then raise exception '활동 식별 정보 충돌'; end if;
  if found and (prev->>'revision')::integer=rev and prev is distinct from ev then raise exception '동일 활동 버전 충돌'; end if;
  if found and ev->>'kind'='outcome' and prev is distinct from ev then raise exception '완료된 문항 기록을 수정할 수 없습니다.'; end if;
  insert into orbit_private.master_events(user_id,event_id,revision,data) values(uid,ev->>'id',rev,ev)
  on conflict(user_id,event_id) do update set revision=excluded.revision,data=excluded.data
  where orbit_private.master_events.revision<excluded.revision;
 end loop;
 if (select count(*) from orbit_private.master_events where user_id=uid)>40000 then raise exception '활동 기록 한도를 초과했습니다.'; end if;
 update orbit_private.master_accounts set state=st,updated_at=now() where user_id=uid;
 select coalesce(jsonb_agg(data order by data->>'date',event_id),'[]') into all_events from orbit_private.master_events where user_id=uid;
 return jsonb_build_object('state',st,'events',all_events);
end $$;

create or replace function public.orbit_schedule_get() returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); r orbit_private.academy_schedules%rowtype;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 insert into orbit_private.academy_schedules(user_id) values(uid) on conflict do nothing;
 select * into r from orbit_private.academy_schedules where user_id=uid;
 return r.data||jsonb_build_object('revision',r.revision);
end $$;

create or replace function orbit_private.valid_schedule_rules(p_rules jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare rule jsonb;
begin
 if jsonb_typeof(p_rules) is distinct from 'array' or jsonb_array_length(p_rules)>300 then raise exception '반복 일정 형식 오류'; end if;
 if exists(select 1 from jsonb_array_elements(p_rules) v group by v->>'id' having count(*)>1) then raise exception '중복 일정 ID'; end if;
 for rule in select value from jsonb_array_elements(p_rules) loop
  if jsonb_typeof(rule) is distinct from 'object' or coalesce(rule->>'id','') !~ '^[A-Za-z0-9_.-]{1,100}$'
   or length(coalesce(rule->>'title','')) not between 1 and 160 or length(coalesce(rule->>'subject','')) not between 1 and 80
   or coalesce(rule->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(rule->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
   or rule->>'start'>=rule->>'end' or jsonb_typeof(rule->'weekdays') is distinct from 'array' or jsonb_array_length(rule->'weekdays') not between 1 and 7
   or exists(select 1 from jsonb_array_elements(rule->'weekdays') day where jsonb_typeof(day) is distinct from 'number' or day#>>'{}' !~ '^[0-6]$')
   or (select count(distinct v) from jsonb_array_elements(rule->'weekdays') v)<>jsonb_array_length(rule->'weekdays')
   or (coalesce(rule->>'validFrom','')<>'' and rule->>'validFrom' !~ '^\d{4}-\d{2}-\d{2}$')
   or (coalesce(rule->>'validTo','')<>'' and rule->>'validTo' !~ '^\d{4}-\d{2}-\d{2}$')
   then raise exception '반복 일정 형식 오류'; end if;
  if coalesce(rule->>'validFrom','')<>'' then perform (rule->>'validFrom')::date; end if;
  if coalesce(rule->>'validTo','')<>'' then perform (rule->>'validTo')::date; end if;
  if coalesce(rule->>'validFrom','')<>'' and coalesce(rule->>'validTo','')<>'' and (rule->>'validFrom')::date>(rule->>'validTo')::date then raise exception '반복 일정 기간 오류'; end if;
 end loop;
end $$;
revoke all on function orbit_private.valid_schedule_rules(jsonb) from public,anon,authenticated;
create or replace function orbit_private.valid_schedule_exceptions(p_ex jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare ex jsonb;
begin
 if jsonb_typeof(p_ex) is distinct from 'array' or jsonb_array_length(p_ex)>2500 then raise exception '휴강·보강 일정 형식 오류'; end if;
 if exists(select 1 from jsonb_array_elements(p_ex) v group by v->>'key' having count(*)>1) then raise exception '중복 휴강·보강 일정 ID'; end if;
 for ex in select value from jsonb_array_elements(p_ex) loop
  if jsonb_typeof(ex) is distinct from 'object' or coalesce(ex->>'key','') !~ '^[A-Za-z0-9_.-]{1,100}:\d{4}-\d{2}-\d{2}$'
   or coalesce(ex->>'status','') not in ('cancelled','moved') then raise exception '휴강·보강 일정 형식 오류'; end if;
  perform split_part(ex->>'key',':',2)::date;
  if ex->>'status'='moved' and (coalesce(ex->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
   or coalesce(ex->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(ex->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
   or ex->>'start'>=ex->>'end') then raise exception '보강 일정 형식 오류'; end if;
  if ex->>'status'='moved' then perform (ex->>'date')::date; end if;
 end loop;
end $$;
revoke all on function orbit_private.valid_schedule_exceptions(jsonb) from public,anon,authenticated;
create or replace function orbit_private.schedule_occurrences(p_month text,p_rules jsonb,p_exceptions jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 with rs as (select rule from jsonb_array_elements(p_rules) rule),
 dates as (select (p_month||'-01')::date+g.n as d from generate_series(0,((p_month||'-01')::date+interval '1 month')::date-(p_month||'-01')::date-1) as g(n)),
 base as (select rule,d,rule->>'id'||':'||d::text key from rs cross join dates
  where (rule->'weekdays') @> jsonb_build_array(extract(dow from d)::integer)
   and (nullif(rule->>'validFrom','') is null or d >= (rule->>'validFrom')::date)
   and (nullif(rule->>'validTo','') is null or d <= (rule->>'validTo')::date)),
 joined as (select b.rule,b.d,b.key,ex from base b left join lateral (select value ex from jsonb_array_elements(p_exceptions) where value->>'key'=b.key limit 1) x on true),
 expanded as (select key,rule,case when ex->>'status'='moved' then ex->>'date' else d::text end as date,
  case when ex->>'status'='moved' then ex->>'start' else rule->>'start' end as start,
  case when ex->>'status'='moved' then ex->>'end' else rule->>'end' end as finish,
  coalesce(ex->>'status','planned') status from joined),
 result as (select jsonb_build_object('key',key,'ruleId',rule->>'id','date',date,'subject',rule->>'subject','title',rule->>'title','start',start,'end',finish,'status',status)
   ||case when substring(date,1,7)<>p_month then '{"crossMonth":true}'::jsonb else '{}'::jsonb end event from expanded)
 select coalesce(jsonb_agg(event),'[]') from result
$$;
revoke all on function orbit_private.schedule_occurrences(text,jsonb,jsonb) from public,anon,authenticated;
create or replace function public.orbit_schedule_save(p_data jsonb,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); r orbit_private.academy_schedules%rowtype; d jsonb; frozen record; occ jsonb; expected_occ jsonb;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 if p_revision is null or p_revision<0 or jsonb_typeof(p_data) is distinct from 'object'
   or octet_length(p_data::text)>1500000 or jsonb_typeof(p_data->'rules') is distinct from 'array'
   or jsonb_array_length(p_data->'rules')>300 or jsonb_typeof(p_data->'exceptions') is distinct from 'array'
   or jsonb_array_length(p_data->'exceptions')>2500 or jsonb_typeof(p_data->'frozenByMonth') is distinct from 'object' then raise exception '일정 형식 오류'; end if;
 perform orbit_private.valid_schedule_rules(p_data->'rules');
 perform orbit_private.valid_schedule_exceptions(p_data->'exceptions');
 insert into orbit_private.academy_schedules(user_id) values(uid) on conflict do nothing;
 select * into r from orbit_private.academy_schedules where user_id=uid for update;
 if r.revision<>p_revision then raise exception '다른 기기에서 일정이 변경되었습니다. 최신 내용을 불러와 주세요.'; end if;
 for frozen in select key,value from jsonb_each(r.data->'frozenByMonth') loop
  if p_data->'frozenByMonth'->frozen.key is distinct from frozen.value then raise exception '이미 확정한 월 일정은 변경할 수 없습니다.'; end if;
 end loop;
 for frozen in select key,value from jsonb_each(p_data->'frozenByMonth') loop
  if frozen.key !~ '^\d{4}-(0[1-9]|1[0-2])$' or jsonb_typeof(frozen.value) is distinct from 'object' or frozen.value->>'month' is distinct from frozen.key or frozen.value->>'revision' is distinct from '1'
   or frozen.value->>'approvedAt' is null or (frozen.value->>'approvedAt')::timestamptz>clock_timestamp()+interval '5 min'
   or jsonb_typeof(frozen.value->'occurrences') is distinct from 'array' or jsonb_array_length(frozen.value->'occurrences')>10000
   then raise exception '확정 월 일정 형식 오류'; end if;
  if not (r.data->'frozenByMonth' ? frozen.key) then
   if frozen.value->'rules' is distinct from p_data->'rules' or frozen.value->'exceptions' is distinct from p_data->'exceptions' then raise exception '현재 설정과 확정 월 일정이 다릅니다.'; end if;
   expected_occ:=orbit_private.schedule_occurrences(frozen.key,p_data->'rules',p_data->'exceptions');
   if jsonb_array_length(expected_occ)<>jsonb_array_length(frozen.value->'occurrences')
     or not (expected_occ @> (frozen.value->'occurrences')) or not ((frozen.value->'occurrences') @> expected_occ)
     then raise exception '반복 설정과 확정 월의 시간표가 일치하지 않습니다.'; end if;
   for occ in select value from jsonb_array_elements(frozen.value->'occurrences') loop
    if jsonb_typeof(occ) is distinct from 'object' or coalesce(occ->>'key','') !~ '^[A-Za-z0-9_.-]{1,100}:\d{4}-\d{2}-\d{2}$'
      or split_part(occ->>'key',':',1) is distinct from occ->>'ruleId'
      or substring(split_part(occ->>'key',':',2),1,7) is distinct from frozen.key
      or coalesce(occ->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' or coalesce(occ->>'status','') not in ('planned','cancelled','moved')
      or coalesce(occ->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(occ->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or occ->>'start'>=occ->>'end' or length(coalesce(occ->>'title','')) not between 1 and 160 or length(coalesce(occ->>'subject','')) not between 1 and 80
      then raise exception '확정 일정 항목 오류'; end if;
    perform (occ->>'date')::date;
   end loop;
  end if;
 end loop;
 d:=jsonb_build_object('rules',p_data->'rules','exceptions',p_data->'exceptions','frozenByMonth',p_data->'frozenByMonth');
 if d=r.data then return r.data||jsonb_build_object('revision',r.revision); end if;
 update orbit_private.academy_schedules set revision=r.revision+1,data=d where user_id=uid;
 return d||jsonb_build_object('revision',r.revision+1);
end $$;

-- Never return private answer fields before successful final submission.
create or replace function orbit_private.teaching_public(p orbit_private.teaching_attempts)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare qs jsonb;
begin
 select jsonb_agg(q - array['answer','explanation','family'] order by ord) into qs from jsonb_array_elements(p.questions) with ordinality as x(q,ord);
 return jsonb_build_object('id',p.id,'date',p.day_kst,'scope',p.scope,'status',p.status,'questions',qs)
   || case when p.status='complete' then jsonb_build_object('result',p.result) else '{}'::jsonb end;
end $$;
revoke all on function orbit_private.teaching_public(orbit_private.teaching_attempts) from public, anon, authenticated;

create or replace function public.master_teaching_status() returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); kst date:=timezone('Asia/Seoul',clock_timestamp())::date; x orbit_private.teaching_attempts%rowtype;
 hist jsonb; coupons jsonb;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 select * into x from orbit_private.teaching_attempts where user_id=uid and status='open' and day_kst=kst;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'date',t.day_kst,'scope',t.scope,'score',t.result->'score','couponGranted',t.result->'couponGranted') order by t.created_at desc),'[]')
 into hist from orbit_private.teaching_attempts t where user_id=uid and status='complete';
 select coalesce(jsonb_agg(to_jsonb(c)-'user_id' order by c.issued_at desc),'[]') into coupons from public.bookleader_coupons c where user_id=uid and issuer='master_teaching';
 return jsonb_build_object('open',case when x.id is null then null else orbit_private.teaching_public(x) end,'history',hist,'coupons',coupons);
end $$;

create or replace function public.master_teaching_start(p_scope text[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); kst date:=timezone('Asia/Seoul',clock_timestamp())::date; x orbit_private.teaching_attempts%rowtype;
 bank_item orbit_private.teaching_bank%rowtype; scopes text[]; qs jsonb:='[]'; selected_families text[]:='{}';
 prior_families text[]; cat text; quota integer; k integer; answer_index integer; options_new jsonb;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 insert into orbit_private.teaching_guard(user_id) values(uid) on conflict do nothing;
 perform 1 from orbit_private.teaching_guard where user_id=uid for update;
 update orbit_private.teaching_attempts set status='expired' where user_id=uid and status='open' and day_kst<>kst;
 select * into x from orbit_private.teaching_attempts where user_id=uid and status='open';
 if found then return orbit_private.teaching_public(x); end if;
 if p_scope is null or cardinality(p_scope) not between 1 and 10 or exists(select 1 from unnest(p_scope) s where s is null or not exists(select 1 from orbit_private.teaching_bank b where b.standard=s)) then raise exception '지원하는 소단원을 선택하세요.'; end if;
 select array_agg(distinct s order by s) into scopes from unnest(p_scope) s;
 select coalesce(array_agg(distinct q->>'family'),'{}') into prior_families
 from orbit_private.teaching_attempts t cross join lateral jsonb_array_elements(t.questions) q where t.user_id=uid;
 foreach cat in array array['concept','application','reasoning'] loop
  quota := case when cat='application' then 4 else 3 end;
  for k in 1..quota loop
   select * into bank_item from orbit_private.teaching_bank b
    where b.standard=any(scopes) and b.category=cat and not (b.family=any(prior_families)) and not (b.family=any(selected_families))
    order by (select count(*) from jsonb_array_elements(qs) q where q->>'standard'=b.standard),random() limit 1;
   if not found then raise exception '적정 난이도의 미노출 문항이 부족합니다. 범위를 넓히거나 새 문항 추가 후 진행해 주세요.'; end if;
   selected_families:=array_append(selected_families,bank_item.family);
   with shuffled as (select o,ord,row_number() over(order by random())-1 as pos from jsonb_array_elements(bank_item.options) with ordinality as z(o,ord))
    select jsonb_agg(o order by pos), max(pos) filter(where ord=bank_item.answer+1) into options_new,answer_index from shuffled;
   qs:=qs||jsonb_build_array(jsonb_build_object('id',bank_item.item_id,'version',bank_item.version,'standard',bank_item.standard,'family',bank_item.family,'category',bank_item.category,'prompt',bank_item.prompt,'options',options_new,'answer',answer_index,'explanation',bank_item.explanation));
  end loop;
 end loop;
 if exists(select 1 from unnest(scopes) s where not exists(select 1 from jsonb_array_elements(qs) q where q->>'standard'=s)) then raise exception '모든 선택 범위를 충족할 수 없습니다.'; end if;
 select jsonb_agg(q order by random()) into qs from jsonb_array_elements(qs) q;
 insert into orbit_private.teaching_attempts(user_id,day_kst,scope,questions) values(uid,kst,scopes,qs) returning * into x;
 return orbit_private.teaching_public(x);
end $$;

create or replace function public.master_teaching_submit(p_id uuid,p_answers jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); kst date:=timezone('Asia/Seoul',clock_timestamp())::date; x orbit_private.teaching_attempts%rowtype;
 q jsonb; selected integer; correct_idx integer; details jsonb:='[]'; score integer:=0; coupon text; granted boolean:=false;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 select * into x from orbit_private.teaching_attempts where id=p_id and user_id=uid for update;
 if not found then raise exception '시험을 찾지 못했습니다.'; end if;
 if x.status='complete' then return orbit_private.teaching_public(x); end if;
 if x.status<>'open' or x.day_kst<>kst then raise exception '날짜가 바뀌었습니다. 새 시험을 시작하세요.'; end if;
 if jsonb_typeof(p_answers) is distinct from 'object' or octet_length(p_answers::text)>16000 then raise exception '10문항에 모두 응답해 주세요.'; end if;
 if (select count(*) from jsonb_object_keys(p_answers))<>10 then raise exception '10문항에 모두 응답해 주세요.'; end if;
 for q in select value from jsonb_array_elements(x.questions) loop
  if jsonb_typeof(p_answers->(q->>'id')) is distinct from 'number' or coalesce(p_answers->>(q->>'id'),'') !~ '^[0-7]$'
  then raise exception '10문항에 모두 응답해 주세요.'; end if;
  selected:=(p_answers->>(q->>'id'))::integer; correct_idx:=(q->>'answer')::integer;
  if selected>=jsonb_array_length(q->'options') then raise exception '문항 답안을 확인하세요.'; end if;
  if selected=correct_idx then score:=score+1; end if;
  details:=details||jsonb_build_array(jsonb_build_object('id',q->'id','standard',q->'standard','category',q->'category','prompt',q->'prompt',
      'selected',q->'options'->selected,'answer',q->'options'->correct_idx,'correct',selected=correct_idx,'explanation',q->'explanation'));
 end loop;
 if score=10 then
  coupon:='master-teach:'||kst::text;
  insert into orbit_private.teaching_awards(user_id,day_kst,attempt_id,coupon_id) values(uid,kst,x.id,coupon)
  on conflict (user_id,day_kst) do nothing;
  granted:=found;
  if granted then
   insert into public.bookleader_coupons(user_id,id,prize_id,label,emoji,status,issued_at,issuer)
    values(uid,coupon,'master_teaching','MASTER · 가르치기 만점','🏆','issued',clock_timestamp(),'master_teaching');
  end if;
 end if;
 update orbit_private.teaching_attempts set status='complete',completed_at=clock_timestamp(),
 result=jsonb_build_object('score',score,'total',10,'details',details,'date',kst,'id',x.id,'scope',x.scope,'couponEligible',score=10,'couponGranted',granted)
 where id=x.id and user_id=uid returning * into x;
 return orbit_private.teaching_public(x);
end $$;

create or replace function public.master_teaching_result(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); x orbit_private.teaching_attempts%rowtype;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 select * into x from orbit_private.teaching_attempts where id=p_id and user_id=uid and status='complete';
 if not found then raise exception '완료된 시험을 찾지 못했습니다.'; end if;
 return orbit_private.teaching_public(x);
end $$;

-- Photo OCR stays on the device. Only confirmed terms and fixed print manifests
-- are stored, and the deck's owner is rechecked for every request.
create or replace function orbit_private.voca_exam_public(p orbit_private.voca_paper_exams)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('id',p.id,'deck',p.deck_id,'title',p.deck_title,'from',p.unit_from,'to',p.unit_to,'kind',p.direction,'qs',p.questions,'createdAt',p.created_at)
$$;
revoke all on function orbit_private.voca_exam_public(orbit_private.voca_paper_exams) from public, anon, authenticated;

create or replace function public.voca_photo_bank(p_deck uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); entries jsonb; exams jsonb;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 if not exists(select 1 from public.voca_decks where id=p_deck and user_id=uid and not archived) then raise exception '내 단어장을 선택하세요.'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'deck',w.deck_id,'day',w.unit_no,'en',w.english,'ko',w.korean,'version',w.version) order by w.unit_no,w.created_at,w.id),'[]') into entries from orbit_private.voca_words w where deck_id=p_deck and user_id=uid;
 select coalesce(jsonb_agg(orbit_private.voca_exam_public(e) order by e.created_at desc),'[]') into exams from orbit_private.voca_paper_exams e where deck_id=p_deck and user_id=uid;
 return jsonb_build_object('entries',entries,'exams',exams);
end $$;

create or replace function public.voca_photo_add(p_deck uuid,p_day integer,p_rows jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); d public.voca_decks%rowtype; r jsonb; en text; ko text; added integer:=0;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 -- Serialize add against deck resize and concurrent additions on same deck.
 select * into d from public.voca_decks where id=p_deck and user_id=uid and not archived for update;
 if not found then raise exception '내 단어장을 선택하세요.'; end if;
 if p_day is null or p_day not between 1 and d.total_units or jsonb_typeof(p_rows) is distinct from 'array'
    or jsonb_array_length(p_rows) not between 1 and 500 or octet_length(p_rows::text)>500000 then raise exception '단어장·Day·단어 형식 오류'; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(r) is distinct from 'object' or jsonb_typeof(r->'en') is distinct from 'string' or jsonb_typeof(r->'ko') is distinct from 'string' then raise exception '단어 형식 오류'; end if;
  en:=normalize(btrim(regexp_replace(r->>'en','\s+',' ','g')),NFC);
  ko:=normalize(btrim(regexp_replace(r->>'ko','\s+',' ','g')),NFC);
  if char_length(en) not between 1 and 200 or char_length(ko) not between 1 and 300 then raise exception '빈 단어 또는 너무 긴 단어'; end if;
  insert into orbit_private.voca_words(user_id,deck_id,unit_no,english,english_norm,korean) values(uid,p_deck,p_day,en,lower(en),ko)
   on conflict (user_id,deck_id,unit_no,english_norm,korean) do nothing;
  if found then added:=added+1; end if;
 end loop;
 if (select count(*) from orbit_private.voca_words where deck_id=p_deck and user_id=uid)>25000 then raise exception '단어 수 한도 초과'; end if;
 return public.voca_photo_bank(p_deck)||jsonb_build_object('added',added);
end $$;

create or replace function public.voca_photo_generate(p_deck uuid,p_from integer,p_to integer,p_direction text,p_count integer,p_request_id uuid default gen_random_uuid()) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); d public.voca_decks%rowtype; e orbit_private.voca_paper_exams%rowtype; qs jsonb; en_count integer; ko_count integer; retry integer;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 select * into d from public.voca_decks where id=p_deck and user_id=uid and not archived for share;
 if not found then raise exception '내 단어장을 선택하세요.'; end if;
 if p_from is null or p_to is null or p_from<1 or p_to<p_from or p_to>d.total_units or p_direction is null or p_direction not in ('en_ko','ko_en','mixed') or p_count is null or p_count not between 1 and 40 or p_request_id is null then raise exception '범위·방향·문항 수를 확인하세요.'; end if;
 select * into e from orbit_private.voca_paper_exams where user_id=uid and request_id=p_request_id;
 if found then
  if e.deck_id<>p_deck or e.unit_from<>p_from or e.unit_to<>p_to or e.direction<>p_direction or jsonb_array_length(e.questions)<>p_count then raise exception '같은 요청 ID의 시험 범위가 다릅니다.'; end if;
  return orbit_private.voca_exam_public(e);
 end if;
 en_count:=case when p_direction='en_ko' then p_count when p_direction='mixed' then (p_count+1)/2 else 0 end;
 ko_count:=p_count-en_count;
 -- Same normalized prompts with several legitimate meanings become one prompt
 -- and an accepted-answer list; avoid a reciprocal question from a selected group.
 for retry in 1..12 loop
 with pool as (select * from orbit_private.voca_words w where user_id=uid and deck_id=p_deck and unit_no between p_from and p_to),
 en_groups as (select min(id::text)::uuid word_id,max(version) version,array_agg(id) word_ids,min(english) prompt,string_agg(distinct korean,' / ' order by korean) answer from pool group by english_norm),
 ko_groups as (select min(id::text)::uuid word_id,max(version) version,array_agg(id) word_ids,korean prompt,string_agg(distinct english,' / ' order by english) answer from pool group by korean),
 en_chosen as (select * from en_groups order by random() limit en_count),
 ko_chosen as (select * from ko_groups k where not exists(select 1 from en_chosen ep where ep.word_ids && k.word_ids) order by random() limit ko_count),
 output as (
  select word_id,version,word_ids,prompt,answer,2*row_number() over(order by random())-1 n from en_chosen
  union all
  select word_id,version,word_ids,prompt,answer,2*row_number() over(order by random()) n from ko_chosen
 )
 select jsonb_agg(jsonb_build_object('wordId',word_id,'wordIds',word_ids,'version',version,'prompt',prompt,'answer',answer) order by n) into qs from output;
 exit when qs is not null and jsonb_array_length(qs)=p_count;
 end loop;
 if qs is null or jsonb_array_length(qs)<>p_count then raise exception '선택 범위의 서로 다른 단어가 부족합니다. 범위를 넓혀 주세요.'; end if;
 insert into orbit_private.voca_paper_exams(user_id,deck_id,deck_title,unit_from,unit_to,direction,questions,request_id) values(uid,p_deck,d.title,p_from,p_to,p_direction,qs,p_request_id)
 on conflict(user_id,request_id) do nothing returning * into e;
 if not found then
  select * into e from orbit_private.voca_paper_exams where user_id=uid and request_id=p_request_id;
  if e.deck_id<>p_deck or e.unit_from<>p_from or e.unit_to<>p_to or e.direction<>p_direction or jsonb_array_length(e.questions)<>p_count then raise exception '같은 요청 ID의 시험 범위가 다릅니다.'; end if;
 end if;
 return orbit_private.voca_exam_public(e);
end $$;

create or replace function orbit_private.guard_voca_photo_units() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.total_units<old.total_units and (
    exists(select 1 from orbit_private.voca_words where deck_id=old.id and unit_no>new.total_units)
    or exists(select 1 from orbit_private.voca_paper_exams where deck_id=old.id and unit_to>new.total_units))
 then raise exception '이미 저장된 단어 또는 시험 범위보다 작게 줄일 수 없습니다.'; end if;
 return new;
end $$;
revoke all on function orbit_private.guard_voca_photo_units() from public, anon, authenticated;
drop trigger if exists orbit_voca_photo_units on public.voca_decks;
create trigger orbit_voca_photo_units before update on public.voca_decks for each row execute function orbit_private.guard_voca_photo_units();

-- Every exposed RPC uses auth.uid() and explicit own row predicates; only
-- authenticated can execute. Never grant raw table/answer bank access.
revoke all on function public.master_sync(jsonb,jsonb),public.orbit_schedule_get(),public.orbit_schedule_save(jsonb,integer),
 public.master_teaching_status(),public.master_teaching_start(text[]),public.master_teaching_submit(uuid,jsonb),public.master_teaching_result(uuid),
 public.voca_photo_bank(uuid),public.voca_photo_add(uuid,integer,jsonb),public.voca_photo_generate(uuid,integer,integer,text,integer,uuid)
 from public,anon,authenticated;
grant execute on function public.master_sync(jsonb,jsonb),public.orbit_schedule_get(),public.orbit_schedule_save(jsonb,integer),
 public.master_teaching_status(),public.master_teaching_start(text[]),public.master_teaching_submit(uuid,jsonb),public.master_teaching_result(uuid),
 public.voca_photo_bank(uuid),public.voca_photo_add(uuid,integer,jsonb),public.voca_photo_generate(uuid,integer,integer,text,integer,uuid)
 to authenticated;

notify pgrst, 'reload schema';
commit;
