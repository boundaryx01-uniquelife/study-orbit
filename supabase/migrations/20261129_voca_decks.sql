-- Voca Battle: 단어장 등록과 대결의 시험 범위(Day).
-- 20261129_voca_battle.sql 다음에 실행한다. 추가만 하며 기존 대결 기록은 그대로 남는다.
begin;

create table if not exists public.voca_decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  publisher text not null default '' check (char_length(publisher) <= 80),
  isbn text not null default '' check (char_length(isbn) <= 40),
  thumbnail_url text check (thumbnail_url like 'https://%' and char_length(thumbnail_url) <= 500),
  total_units integer not null check (total_units between 1 and 500),
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists voca_decks_user_idx on public.voca_decks(user_id, created_at);

alter table public.voca_battles
  add column if not exists deck_id uuid references public.voca_decks(id) on delete set null,
  add column if not exists unit_from integer,
  add column if not exists unit_to integer;
alter table public.voca_battles drop constraint if exists voca_battles_units_check;
alter table public.voca_battles add constraint voca_battles_units_check check (
  (unit_from is null and unit_to is null)
  or (unit_from is not null and unit_to is not null and unit_from >= 1 and unit_to >= unit_from));

alter table public.voca_decks enable row level security;
revoke all on public.voca_decks from public, anon, authenticated;
grant select on public.voca_decks to authenticated;
grant insert (title, publisher, isbn, thumbnail_url, total_units),
  update (title, total_units, archived) on public.voca_decks to authenticated;
drop policy if exists "voca_decks_select_own" on public.voca_decks;
drop policy if exists "voca_decks_insert_own" on public.voca_decks;
drop policy if exists "voca_decks_update_own" on public.voca_decks;
create policy "voca_decks_select_own" on public.voca_decks for select using (auth.uid() = user_id);
create policy "voca_decks_insert_own" on public.voca_decks for insert with check (auth.uid() = user_id);
create policy "voca_decks_update_own" on public.voca_decks for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 이미 시험 본 Day보다 전체 Day 수를 작게 줄일 수 없다.
create or replace function public.check_voca_deck_units() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.total_units < old.total_units and exists (
    select 1 from public.voca_battles where deck_id = new.id and unit_to > new.total_units)
  then raise exception '이미 시험 본 Day보다 작게 줄일 수 없습니다.'; end if;
  return new;
end;
$$;
drop trigger if exists voca_decks_units on public.voca_decks;
create trigger voca_decks_units before update on public.voca_decks
  for each row execute function public.check_voca_deck_units();

-- 제목을 직접 받던 이전 함수는 없애고, 단어장과 범위를 받는 함수로 바꾼다.
drop function if exists public.record_voca_battle(uuid,text,text,integer,uuid,uuid,integer,integer,date);

create or replace function public.record_voca_battle(
  p_request_id uuid, p_deck_id uuid, p_unit_from integer, p_unit_to integer,
  p_direction text, p_total integer,
  p_player_a uuid, p_player_b uuid, p_score_a integer, p_score_b integer, p_played_on date
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  battle_id uuid;
  winner_id uuid;
  deck public.voca_decks%rowtype;
begin
  if uid is null then raise exception '로그인이 필요합니다.'; end if;
  -- 재시도: 이미 저장된 요청이면 그대로 돌려준다.
  select id into battle_id from public.voca_battles where user_id = uid and request_id = p_request_id;
  if found then return battle_id; end if;

  -- 단어장 행을 잠가 저장 중에 전체 Day 수가 줄지 않게 한다.
  select * into deck from public.voca_decks
    where id = p_deck_id and user_id = uid and not archived for share;
  if not found then raise exception '단어장을 선택해 주세요.'; end if;
  if p_unit_from is null or p_unit_to is null or p_unit_from < 1
    or p_unit_to < p_unit_from or p_unit_to > deck.total_units
  then raise exception '시험 범위(Day)를 확인해 주세요.'; end if;
  if p_request_id is null or p_played_on is null
    or p_direction is null or p_direction not in ('en_ko','ko_en','mixed')
    or p_total is null or p_total not between 1 and 500
    or p_score_a is null or p_score_a not between 0 and p_total
    or p_score_b is null or p_score_b not between 0 and p_total
  then raise exception '문항 수·점수를 확인해 주세요.'; end if;
  if p_player_a is null or p_player_b is null or p_player_a = p_player_b
    or (select count(*) from public.voca_characters
        where id in (p_player_a, p_player_b) and user_id = uid and not hidden) <> 2
  then raise exception '서로 다른 내 캐릭터 두 명을 선택해 주세요.'; end if;

  winner_id := case when p_score_a > p_score_b then p_player_a
                    when p_score_b > p_score_a then p_player_b end;
  insert into public.voca_battles(user_id, deck_id, deck_title, unit_from, unit_to, direction, total,
    player_a, player_b, score_a, score_b, winner, played_on, request_id)
  values (uid, deck.id, deck.title, p_unit_from, p_unit_to, p_direction, p_total,
    p_player_a, p_player_b, p_score_a, p_score_b, winner_id, p_played_on, p_request_id)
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

revoke all on function public.record_voca_battle(uuid,uuid,integer,integer,text,integer,uuid,uuid,integer,integer,date) from public, anon;
grant execute on function public.record_voca_battle(uuid,uuid,integer,integer,text,integer,uuid,uuid,integer,integer,date) to authenticated;
revoke all on function public.check_voca_deck_units() from public, anon, authenticated;
notify pgrst, 'reload schema';
commit;
