-- Voca Battle 1단계: 캐릭터, 대결 기록, 자유시간 티켓.
-- 추가만 한다. 기존 테이블과 학습 기록은 건드리지 않는다. 여러 번 실행해도 안전하다.
begin;

create table if not exists public.voca_characters (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 20),
  avatar_key text not null check (avatar_key in ('rocket','cat','fox','panda','alien','owl')),
  color text not null check (color ~ '^#[0-9a-f]{6}$'),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.voca_battles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  deck_title text not null check (char_length(btrim(deck_title)) between 1 and 80),
  direction text not null check (direction in ('en_ko','ko_en','mixed')),
  total integer not null check (total between 1 and 500),
  player_a uuid not null references public.voca_characters(id) on delete cascade,
  player_b uuid not null references public.voca_characters(id) on delete cascade,
  score_a integer not null,
  score_b integer not null,
  winner uuid references public.voca_characters(id) on delete cascade,
  played_on date not null,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, request_id),
  check (player_a <> player_b),
  check (score_a between 0 and total and score_b between 0 and total),
  check (winner is not distinct from
    case when score_a > score_b then player_a when score_b > score_a then player_b end)
);

create table if not exists public.voca_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  battle_id uuid not null unique references public.voca_battles(id) on delete cascade,
  character_id uuid not null references public.voca_characters(id) on delete cascade,
  minutes integer not null default 10 check (minutes = 10),
  created_at timestamptz not null default now()
);

create table if not exists public.voca_ticket_uses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  character_id uuid not null references public.voca_characters(id) on delete cascade,
  minutes integer not null check (minutes > 0 and minutes % 10 = 0),
  memo text not null default '' check (char_length(memo) <= 80),
  used_on date not null,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  unique (user_id, request_id)
);

create index if not exists voca_battles_user_idx on public.voca_battles(user_id, created_at desc);
create index if not exists voca_tickets_character_idx on public.voca_tickets(character_id);
create index if not exists voca_ticket_uses_character_idx on public.voca_ticket_uses(character_id);

alter table public.voca_characters enable row level security;
alter table public.voca_battles enable row level security;
alter table public.voca_tickets enable row level security;
alter table public.voca_ticket_uses enable row level security;

-- 대결·티켓·사용 내역은 조회만 허용하고, 쓰기는 아래 함수로만 한다.
revoke all on public.voca_characters, public.voca_battles, public.voca_tickets, public.voca_ticket_uses from public, anon, authenticated;
grant select on public.voca_characters, public.voca_battles, public.voca_tickets, public.voca_ticket_uses to authenticated;
grant insert (name, avatar_key, color), update (name, avatar_key, color, hidden) on public.voca_characters to authenticated;

drop policy if exists "voca_characters_select_own" on public.voca_characters;
drop policy if exists "voca_characters_insert_own" on public.voca_characters;
drop policy if exists "voca_characters_update_own" on public.voca_characters;
create policy "voca_characters_select_own" on public.voca_characters for select using (auth.uid() = user_id);
create policy "voca_characters_insert_own" on public.voca_characters for insert with check (auth.uid() = user_id);
create policy "voca_characters_update_own" on public.voca_characters for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "voca_battles_select_own" on public.voca_battles;
create policy "voca_battles_select_own" on public.voca_battles for select using (auth.uid() = user_id);
drop policy if exists "voca_tickets_select_own" on public.voca_tickets;
create policy "voca_tickets_select_own" on public.voca_tickets for select using (auth.uid() = user_id);
drop policy if exists "voca_ticket_uses_select_own" on public.voca_ticket_uses;
create policy "voca_ticket_uses_select_own" on public.voca_ticket_uses for select using (auth.uid() = user_id);

create or replace function public.record_voca_battle(
  p_request_id uuid, p_deck_title text, p_direction text, p_total integer,
  p_player_a uuid, p_player_b uuid, p_score_a integer, p_score_b integer, p_played_on date
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  battle_id uuid;
  winner_id uuid;
begin
  if uid is null then raise exception '로그인이 필요합니다.'; end if;
  -- 재시도: 이미 저장된 요청이면 그대로 돌려준다.
  select id into battle_id from public.voca_battles where user_id = uid and request_id = p_request_id;
  if found then return battle_id; end if;

  if p_request_id is null or p_played_on is null
    or coalesce(char_length(btrim(p_deck_title)), 0) not between 1 and 80
    or p_direction is null or p_direction not in ('en_ko','ko_en','mixed')
    or p_total is null or p_total not between 1 and 500
    or p_score_a is null or p_score_a not between 0 and p_total
    or p_score_b is null or p_score_b not between 0 and p_total
  then raise exception '단어장 이름·문항 수·점수를 확인해 주세요.'; end if;
  if p_player_a is null or p_player_b is null or p_player_a = p_player_b
    or (select count(*) from public.voca_characters
        where id in (p_player_a, p_player_b) and user_id = uid and not hidden) <> 2
  then raise exception '서로 다른 내 캐릭터 두 명을 선택해 주세요.'; end if;

  winner_id := case when p_score_a > p_score_b then p_player_a
                    when p_score_b > p_score_a then p_player_b end;
  insert into public.voca_battles(user_id, deck_title, direction, total, player_a, player_b,
    score_a, score_b, winner, played_on, request_id)
  values (uid, btrim(p_deck_title), p_direction, p_total, p_player_a, p_player_b,
    p_score_a, p_score_b, winner_id, p_played_on, p_request_id)
  on conflict (user_id, request_id) do nothing returning id into battle_id;
  if battle_id is null then -- 동시에 들어온 같은 요청
    select id into battle_id from public.voca_battles where user_id = uid and request_id = p_request_id;
    return battle_id;
  end if;
  if winner_id is not null then
    insert into public.voca_tickets(user_id, battle_id, character_id) values (uid, battle_id, winner_id);
  end if;
  return battle_id;
end;
$$;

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
    or p_minutes is null or p_minutes <= 0 or p_minutes % 10 <> 0
    or char_length(coalesce(p_memo, '')) > 80
  then raise exception '사용 시간은 10분 단위, 메모는 80자 이내입니다.'; end if;
  -- 캐릭터 행 잠금으로 같은 잔액을 두 번 쓰지 못하게 한다.
  perform 1 from public.voca_characters where id = p_character_id and user_id = uid for update;
  if not found then raise exception '캐릭터를 찾을 수 없습니다.'; end if;
  select id into use_id from public.voca_ticket_uses where user_id = uid and request_id = p_request_id;
  if found then return use_id; end if;
  select coalesce((select sum(minutes) from public.voca_tickets where character_id = p_character_id), 0)
       - coalesce((select sum(minutes) from public.voca_ticket_uses where character_id = p_character_id), 0)
    into balance;
  if p_minutes > balance then raise exception '남은 자유시간이 부족합니다.'; end if;
  insert into public.voca_ticket_uses(user_id, character_id, minutes, memo, used_on, request_id)
  values (uid, p_character_id, p_minutes, coalesce(p_memo, ''), p_used_on, p_request_id)
  returning id into use_id;
  return use_id;
end;
$$;

create or replace function public.cancel_voca_ticket_use(p_use_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다.'; end if;
  delete from public.voca_ticket_uses where id = p_use_id and user_id = auth.uid();
  if not found then raise exception '사용 내역을 찾을 수 없습니다.'; end if;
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
         - coalesce((select sum(minutes) from public.voca_ticket_uses where character_id = b.winner), 0)
      into balance;
    if balance < 0 then raise exception '이미 사용한 티켓입니다. 티켓 탭에서 사용 내역을 먼저 취소하세요.'; end if;
  end if;
  delete from public.voca_battles where id = b.id;
end;
$$;

revoke all on function public.record_voca_battle(uuid,text,text,integer,uuid,uuid,integer,integer,date) from public, anon;
revoke all on function public.use_voca_ticket(uuid,uuid,integer,text,date) from public, anon;
revoke all on function public.cancel_voca_ticket_use(uuid) from public, anon;
revoke all on function public.delete_voca_battle(uuid) from public, anon;
grant execute on function public.record_voca_battle(uuid,text,text,integer,uuid,uuid,integer,integer,date) to authenticated;
grant execute on function public.use_voca_ticket(uuid,uuid,integer,text,date) to authenticated;
grant execute on function public.cancel_voca_ticket_use(uuid) to authenticated;
grant execute on function public.delete_voca_battle(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
