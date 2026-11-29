-- Voca Battle 시간 주머니: 사용 시간을 1분 단위로 쓰고, 취소해도 기록을 남긴다.
-- 20261129_voca_battle.sql, 20261129_voca_decks.sql 다음에 실행한다.
-- 추가·교체만 하며 기존 티켓과 사용 기록은 그대로다. 여러 번 실행해도 안전하다.
-- 시간을 늘리는 길은 대결 승리 티켓뿐이다. 클라이언트는 여전히 조회만 가능하다.
begin;

-- 10분 단위 제한을 풀고 1~600분으로 바꾼다. (원래 이름: voca_ticket_uses_minutes_check)
alter table public.voca_ticket_uses drop constraint if exists voca_ticket_uses_minutes_check;
alter table public.voca_ticket_uses drop constraint if exists voca_ticket_uses_minutes_range;
alter table public.voca_ticket_uses add constraint voca_ticket_uses_minutes_range check (minutes between 1 and 600);

-- 사용 취소는 삭제하지 않고 취소 시각만 남긴다.
alter table public.voca_ticket_uses add column if not exists canceled_at timestamptz;

create or replace function public.use_voca_ticket(
  p_request_id uuid, p_character_id uuid, p_minutes integer, p_memo text, p_used_on date
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  use_id uuid;
  balance bigint;
begin
  if uid is null then raise exception '로그인이 필요합니다.'; end if;
  if p_request_id is null or p_used_on is null
    or p_minutes is null or p_minutes not between 1 and 600
    or char_length(coalesce(p_memo, '')) > 80
  then raise exception '사용 시간은 1~600분, 메모는 80자 이내입니다.'; end if;
  -- 캐릭터 행 잠금으로 같은 잔액을 두 번 쓰지 못하게 한다.
  perform 1 from public.voca_characters where id = p_character_id and user_id = uid for update;
  if not found then raise exception '캐릭터를 찾을 수 없습니다.'; end if;
  select id into use_id from public.voca_ticket_uses where user_id = uid and request_id = p_request_id;
  if found then return use_id; end if;
  select coalesce((select sum(minutes) from public.voca_tickets where character_id = p_character_id), 0)
       - coalesce((select sum(minutes) from public.voca_ticket_uses where character_id = p_character_id and canceled_at is null), 0)
    into balance;
  if p_minutes > balance then raise exception '남은 자유시간이 부족합니다.'; end if;
  insert into public.voca_ticket_uses(user_id, character_id, minutes, memo, used_on, request_id)
  values (uid, p_character_id, p_minutes, coalesce(p_memo, ''), p_used_on, p_request_id)
  returning id into use_id;
  return use_id;
end;
$$;

-- 취소: 행은 지우지 않고 canceled_at만 채운다. 이미 취소한 것을 다시 취소해도 그대로 둔다.
create or replace function public.cancel_voca_ticket_use(p_use_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다.'; end if;
  update public.voca_ticket_uses set canceled_at = now()
    where id = p_use_id and user_id = auth.uid() and canceled_at is null;
  if not found and not exists (
    select 1 from public.voca_ticket_uses where id = p_use_id and user_id = auth.uid()
  ) then raise exception '사용 내역을 찾을 수 없습니다.'; end if;
end;
$$;

create or replace function public.delete_voca_battle(p_battle_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  b public.voca_battles%rowtype;
  balance bigint;
begin
  if uid is null then raise exception '로그인이 필요합니다.'; end if;
  select * into b from public.voca_battles where id = p_battle_id and user_id = uid for update;
  if not found then raise exception '대결 기록을 찾을 수 없습니다.'; end if;
  if b.winner is not null then
    perform 1 from public.voca_characters where id = b.winner and user_id = uid for update;
    select coalesce((select sum(minutes) from public.voca_tickets where character_id = b.winner and battle_id <> b.id), 0)
         - coalesce((select sum(minutes) from public.voca_ticket_uses where character_id = b.winner and canceled_at is null), 0)
      into balance;
    if balance < 0 then raise exception '이미 사용한 티켓입니다. 시간 주머니에서 사용 내역을 먼저 취소하세요.'; end if;
  end if;
  delete from public.voca_battles where id = b.id;
end;
$$;

revoke all on function public.use_voca_ticket(uuid,uuid,integer,text,date) from public, anon;
revoke all on function public.cancel_voca_ticket_use(uuid) from public, anon;
revoke all on function public.delete_voca_battle(uuid) from public, anon;
grant execute on function public.use_voca_ticket(uuid,uuid,integer,text,date) to authenticated;
grant execute on function public.cancel_voca_ticket_use(uuid) to authenticated;
grant execute on function public.delete_voca_battle(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
