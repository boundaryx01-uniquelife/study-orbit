-- 북리더(독서 리그)를 STUDY ORBIT로 옮긴다. Firebase(Firestore) 문서 하나 = 행 하나.
-- 추가만 한다. 기존 테이블과 학습 기록은 건드리지 않는다. 여러 번 실행해도 안전하다.
-- id는 Firestore 문서 ID를 그대로 쓴다(티켓·보너스는 고정 ID로 중복 발급을 막기 때문).
begin;

create table if not exists public.bookleader_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 1 and 40),
  target_books integer not null default 210,
  reward_baseline numeric,          -- null = 보상 기능 시작 전
  prize_weights jsonb,              -- null = 기본 룰렛 비율
  legacy_code text,                 -- Firebase 사용자 코드(이전 출처)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 독서 기록: 필드가 계속 늘어 왔으므로(memoLines, readTime 등) 원본 그대로 data에 둔다.
create table if not exists public.bookleader_logs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null default gen_random_uuid()::text,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.bookleader_spins (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  label text not null default '',
  result jsonb,                     -- null = 아직 안 돌린 티켓
  created_at timestamptz not null default now(),
  spun_at timestamptz,
  primary key (user_id, id)
);

create table if not exists public.bookleader_coupons (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  prize_id text,
  label text not null default '',
  emoji text,
  status text not null default 'issued' check (status in ('issued','requested','approved','used')),
  issued_at timestamptz,
  requested_at timestamptz,
  approved_at timestamptz,
  used_at timestamptz,
  primary key (user_id, id)
);

create table if not exists public.bookleader_bonuses (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null,
  points numeric not null default 0,
  label text not null default '',
  source text,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['bookleader_profiles','bookleader_logs','bookleader_spins','bookleader_coupons','bookleader_bonuses'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format('create policy %I on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)', t || '_own', t);
  end loop;
end $$;

-- 룰렛 결과: 티켓 소진과 상품 지급을 한 번에. 이미 돌린 티켓이면 아무것도 주지 않는다.
create or replace function public.bookleader_record_spin(p_spin_id text, p_prize jsonb)
returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  kind text := p_prize->>'kind';
begin
  if uid is null then raise exception '로그인이 필요합니다.'; end if;
  if kind is null or kind not in ('none','points','coupon') then raise exception '알 수 없는 상품입니다.'; end if;
  update public.bookleader_spins
     set result = jsonb_build_object('prizeId', p_prize->>'id', 'label', p_prize->>'label', 'emoji', p_prize->>'emoji'), spun_at = now()
   where user_id = uid and id = p_spin_id and result is null;
  if not found then return false; end if;
  if kind = 'points' then
    insert into public.bookleader_bonuses(user_id, id, points, label, source)
    values (uid, 'roulette_' || p_spin_id, (p_prize->>'points')::numeric, '룰렛 ' || (p_prize->>'label'), 'roulette')
    on conflict (user_id, id) do nothing;
  elsif kind = 'coupon' then
    insert into public.bookleader_coupons(user_id, id, prize_id, label, emoji, status, issued_at)
    values (uid, 'coupon_' || p_spin_id, p_prize->>'id', p_prize->>'label', p_prize->>'emoji', 'issued', now())
    on conflict (user_id, id) do nothing;
  end if;
  return true;
end $$;
revoke all on function public.bookleader_record_spin(text, jsonb) from public, anon;
grant execute on function public.bookleader_record_spin(text, jsonb) to authenticated;

commit;
