-- ORBIT unified free-time wallet.
-- Retain historical Voca tickets/uses and Bookleader coupons; MASTER perfect
-- assessments earn 10 minutes (at most once each account's KST day).
-- Existing awards are not recredited. Credits use the SAME ticket ledger
-- as Voca; unassigned credits wait safely until the learner is selected.
begin;

alter table public.voca_tickets alter column battle_id drop not null;
alter table public.voca_tickets add column if not exists master_attempt_id uuid;
do $$begin
 if not exists(select 1 from pg_constraint where conrelid='public.voca_tickets'::regclass and conname='orbit_ticket_master_attempt_fk') then
  alter table public.voca_tickets add constraint orbit_ticket_master_attempt_fk
   foreign key(master_attempt_id) references orbit_private.teaching_attempts(id) on delete cascade;
 end if;
 if not exists(select 1 from pg_constraint where conrelid='public.voca_tickets'::regclass and conname='orbit_ticket_master_attempt_unique') then
  alter table public.voca_tickets add constraint orbit_ticket_master_attempt_unique unique(master_attempt_id);
 end if;
 if not exists(select 1 from pg_constraint where conrelid='public.voca_tickets'::regclass and conname='orbit_ticket_one_source') then
  alter table public.voca_tickets add constraint orbit_ticket_one_source
   check ((battle_id is not null) <> (master_attempt_id is not null));
 end if;
end $$;

-- New ownership mapping is separate from the Voca character itself. Never
-- automatically choose a sibling/parent/hidden character. Re-selection changes
-- future earnings and unassigned earnings only, not previously assigned credit.
create table if not exists orbit_private.reward_recipients (
 user_id uuid primary key references auth.users(id) on delete cascade,
 character_id uuid not null references public.voca_characters(id) on delete cascade,
 selected_at timestamptz not null default now()
);
create table if not exists orbit_private.reward_master_earns (
 attempt_id uuid primary key references orbit_private.teaching_awards(attempt_id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 day_kst date not null,
 minutes integer not null default 10 check(minutes=10),
 recipient_id uuid references public.voca_characters(id) on delete set null,
 credited_at timestamptz,
 earned_at timestamptz not null default now(),
 unique(user_id,day_kst),
 check(recipient_id is null or credited_at is not null)
);
alter table orbit_private.reward_recipients enable row level security;
alter table orbit_private.reward_master_earns enable row level security;
revoke all on orbit_private.reward_recipients,orbit_private.reward_master_earns from public,anon,authenticated;
-- Keep the existing own-row SELECT policy and no client write grants even
-- after adding a column and a cross-schema foreign key.
revoke all on public.voca_tickets from public,anon,authenticated;
grant select on public.voca_tickets to authenticated;

-- Only callers already holding the same teaching_guard user row can credit.
-- Lock the chosen character before touching the ticket ledger, in the same
-- ordering as ticket use/delete. A hidden/missing character leaves earnings
-- pending. Never assign a credit previously assigned to another recipient.
create or replace function orbit_private.credit_pending_master_rewards(p_user uuid,p_character uuid) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if p_character is null then return; end if;
 perform 1 from public.voca_characters where id=p_character and user_id=p_user and not hidden for update;
 if not found then return; end if;

 insert into public.voca_tickets(user_id,master_attempt_id,character_id,minutes,created_at)
 select user_id,attempt_id,p_character,minutes,earned_at
 from orbit_private.reward_master_earns
 where user_id=p_user and credited_at is null
 order by day_kst,attempt_id;

 update orbit_private.reward_master_earns
 set recipient_id=p_character,credited_at=clock_timestamp()
 where user_id=p_user and credited_at is null;
end $$;
revoke all on function orbit_private.credit_pending_master_rewards(uuid,uuid) from public,anon,authenticated;

-- Own visible and hidden characters (old balances remain visible). The wallet
-- reports a single assigned balance plus a separate pending amount, not two
-- spendable balances. MASTER pending earn rows have null character_id and are
-- included only in history/report, with a stable ID before/after assignment.
create or replace function public.orbit_reward_status() returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); result jsonb;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 with chars as (
  select c.id,c.name,c.hidden,c.created_at,
   coalesce((select sum(t.minutes) from public.voca_tickets t where t.user_id=uid and t.character_id=c.id),0) issued,
   coalesce((select sum(u.minutes) from public.voca_ticket_uses u where u.user_id=uid and u.character_id=c.id and u.canceled_at is null),0) used
  from public.voca_characters c where c.user_id=uid
 ), tx as (
  select t.id,t.character_id,'earn'::text kind,'VOCA'::text source,t.minutes,
   b.played_on date,b.deck_title memo,null::timestamptz canceled_at,false pending,t.created_at sort_at
  from public.voca_tickets t
  join public.voca_battles b on b.id=t.battle_id and b.user_id=uid
  where t.user_id=uid
  union all
  select a.attempt_id,a.recipient_id,'earn','MASTER',a.minutes,a.day_kst,
   '아빠 평가 만점',null::timestamptz,a.credited_at is null,a.earned_at
  from orbit_private.reward_master_earns a where a.user_id=uid
  union all
  select u.id,u.character_id,'use','사용',u.minutes,u.used_on,u.memo,u.canceled_at,false,u.created_at
  from public.voca_ticket_uses u where u.user_id=uid
 )
 select jsonb_build_object(
  'recipient_id',(select r.character_id from orbit_private.reward_recipients r join chars c on c.id=r.character_id and not c.hidden where r.user_id=uid),
  'pending_minutes',coalesce((select sum(a.minutes) from orbit_private.reward_master_earns a where a.user_id=uid and a.credited_at is null),0),
  'characters',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'hidden',c.hidden,'issued',c.issued,'used',c.used,'balance',c.issued-c.used) order by c.hidden,c.created_at,c.id) from chars c),'[]'::jsonb),
  'transactions',coalesce((select jsonb_agg(to_jsonb(t)-'sort_at' order by t.date desc,t.sort_at desc,t.id) from tx t),'[]'::jsonb)
 ) into result;
 return result;
end $$;

create or replace function public.orbit_reward_set_recipient(p_character_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 insert into orbit_private.teaching_guard(user_id) values(uid) on conflict do nothing;
 perform 1 from orbit_private.teaching_guard where user_id=uid for update;
 perform 1 from public.voca_characters where id=p_character_id and user_id=uid and not hidden for update;
 if not found then raise exception '내 캐릭터 중 표시 중인 학습자를 선택해 주세요.'; end if;
 insert into orbit_private.reward_recipients(user_id,character_id)
 values(uid,p_character_id)
 on conflict(user_id) do update set character_id=excluded.character_id,selected_at=clock_timestamp();
 perform orbit_private.credit_pending_master_rewards(uid,p_character_id);
 return public.orbit_reward_status();
end $$;

-- Existing balance calculation includes MASTER tickets automatically; deletion
-- must include NULL battle_id rows when checking whether a Voca win can be
-- removed without overspending. Existing soft-canceled uses are still excluded.
create or replace function public.delete_voca_battle(p_battle_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); b public.voca_battles%rowtype; balance bigint;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 select * into b from public.voca_battles where id=p_battle_id and user_id=uid for update;
 if not found then raise exception '대결 기록을 찾을 수 없습니다.'; end if;
 if b.winner is not null then
  perform 1 from public.voca_characters where id=b.winner and user_id=uid for update;
  select coalesce((select sum(minutes) from public.voca_tickets where character_id=b.winner and battle_id is distinct from b.id),0)
       - coalesce((select sum(minutes) from public.voca_ticket_uses where character_id=b.winner and canceled_at is null),0)
  into balance;
  if balance<0 then raise exception '이미 사용한 티켓입니다. 시간 주머니에서 사용 내역을 먼저 취소하세요.'; end if;
 end if;
 delete from public.voca_battles where id=b.id;
end $$;

-- Preserve the actual historical score, answer details and reward entitlement.
-- Pending state is a live display field for new time awards, so retrieving or
-- replaying a completed attempt after assignment cannot show an obsolete state.
-- Old coupon attempts keep their exact saved result and response shape.
create or replace function orbit_private.teaching_public(p orbit_private.teaching_attempts)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare qs jsonb; result jsonb:=p.result;
begin
 select jsonb_agg(q - array['answer','explanation','family'] order by ord) into qs from jsonb_array_elements(p.questions) with ordinality as x(q,ord);
 if p.status='complete' and p.result->>'timeGranted'='true' then
  result:=jsonb_set(result,'{rewardPending}',to_jsonb(exists(select 1
   from orbit_private.reward_master_earns a where a.attempt_id=p.id and a.user_id=p.user_id and a.credited_at is null)));
 end if;
 return jsonb_build_object('id',p.id,'date',p.day_kst,'scope',p.scope,'status',p.status,'questions',qs)
   || case when p.status='complete' then jsonb_build_object('result',result) else '{}'::jsonb end;
end $$;
revoke all on function orbit_private.teaching_public(orbit_private.teaching_attempts) from public,anon,authenticated;

-- Return historical coupons exactly as before plus earned time for new attempts.
-- Legacy award rows (including any old coupons already used) continue to count
-- toward the daily limit; do not issue a retroactive wallet credit.
create or replace function public.master_teaching_status() returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); kst date:=timezone('Asia/Seoul',clock_timestamp())::date; x orbit_private.teaching_attempts%rowtype;
 hist jsonb; coupons jsonb;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 select * into x from orbit_private.teaching_attempts where user_id=uid and status='open' and day_kst=kst;
 select coalesce(jsonb_agg(jsonb_build_object('id',t.id,'date',t.day_kst,'scope',t.scope,'score',t.result->'score',
  'couponGranted',t.result->'couponGranted','timeGranted',coalesce((t.result->>'timeGranted')::boolean,false),
  'minutesGranted',coalesce((t.result->>'minutesGranted')::integer,0),
  'rewardPending',exists(select 1 from orbit_private.reward_master_earns a where a.attempt_id=t.id and a.user_id=uid and a.credited_at is null))
  order by t.created_at desc),'[]') into hist
 from orbit_private.teaching_attempts t where t.user_id=uid and t.status='complete';
 select coalesce(jsonb_agg(to_jsonb(c)-'user_id' order by c.issued_at desc),'[]') into coupons
 from public.bookleader_coupons c where user_id=uid and issuer='master_teaching';
 return jsonb_build_object('open',case when x.id is null then null else orbit_private.teaching_public(x) end,'history',hist,'coupons',coupons);
end $$;

-- Preserve server-only grading, exact ten-answer validation, and idempotent
-- replay. Acquire the same account guard as start/set-recipient before locking
-- the attempt; no conflicting character/account lock order.
create or replace function public.master_teaching_submit(p_id uuid,p_answers jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); kst date:=timezone('Asia/Seoul',clock_timestamp())::date; x orbit_private.teaching_attempts%rowtype;
 q jsonb; selected integer; correct_idx integer; details jsonb:='[]'; score integer:=0;
 granted boolean:=false; reward_pending boolean:=false; recipient uuid;
begin
 if uid is null then raise exception '로그인이 필요합니다.'; end if;
 insert into orbit_private.teaching_guard(user_id) values(uid) on conflict do nothing;
 perform 1 from orbit_private.teaching_guard where user_id=uid for update;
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
  insert into orbit_private.teaching_awards(user_id,day_kst,attempt_id,coupon_id)
  values(uid,kst,x.id,'master-time:'||kst::text)
  on conflict(user_id,day_kst) do nothing;
  granted:=found;
  if granted then
   insert into orbit_private.reward_master_earns(attempt_id,user_id,day_kst) values(x.id,uid,kst);
   select character_id into recipient from orbit_private.reward_recipients where user_id=uid;
   perform orbit_private.credit_pending_master_rewards(uid,recipient);
   select exists(select 1 from orbit_private.reward_master_earns a where a.attempt_id=x.id and a.user_id=uid and a.credited_at is null) into reward_pending;
  end if;
 end if;
 update orbit_private.teaching_attempts set status='complete',completed_at=clock_timestamp(),
 result=jsonb_build_object('score',score,'total',10,'details',details,'date',kst,'id',x.id,'scope',x.scope,
 'couponEligible',false,'couponGranted',false,'timeEligible',score=10,'timeGranted',granted,
 'minutesGranted',case when granted then 10 else 0 end,'rewardPending',reward_pending)
 where id=x.id and user_id=uid returning * into x;
 return orbit_private.teaching_public(x);
end $$;

revoke all on function public.orbit_reward_status(),public.orbit_reward_set_recipient(uuid),
 public.master_teaching_status(),public.master_teaching_submit(uuid,jsonb),public.delete_voca_battle(uuid)
 from public,anon,authenticated;
grant execute on function public.orbit_reward_status(),public.orbit_reward_set_recipient(uuid),
 public.master_teaching_status(),public.master_teaching_submit(uuid,jsonb),public.delete_voca_battle(uuid)
 to authenticated;
notify pgrst,'reload schema';
commit;
