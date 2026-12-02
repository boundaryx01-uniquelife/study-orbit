-- 권한 규칙(RLS) 성능 개선 + 외래키 인덱스 추가.
-- 규칙의 의미는 그대로다: auth.uid()를 (select auth.uid())로 감싸 한 번만 계산하게 할 뿐이다.
-- 여러 번 실행해도 안전하다. 데이터는 건드리지 않는다.

do $rls$
declare
  r record;
  new_qual text;
  new_check text;
begin
  for r in
    select tablename, policyname, cmd, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'profiles','books','study_sessions','daily_goals','memorable_mistakes','academy_tasks','book_progress_logs',
        'voca_characters','voca_battles','voca_tickets','voca_ticket_uses','voca_decks',
        'bookleader_profiles','bookleader_logs','bookleader_spins','bookleader_coupons','bookleader_bonuses')
  loop
    -- 이미 감싼 규칙이나 예상과 다른 모양의 규칙은 건드리지 않는다.
    new_qual := case when r.qual in ('(auth.uid() = user_id)', '(auth.uid() = id)')
                     then replace(r.qual, 'auth.uid()', '(select auth.uid())') end;
    new_check := case when r.with_check in ('(auth.uid() = user_id)', '(auth.uid() = id)')
                      then replace(r.with_check, 'auth.uid()', '(select auth.uid())') end;

    if new_qual is not null and new_check is not null then
      execute format('alter policy %I on public.%I using %s with check %s', r.policyname, r.tablename, new_qual, new_check);
    elsif new_qual is not null then
      execute format('alter policy %I on public.%I using %s', r.policyname, r.tablename, new_qual);
    elsif new_check is not null then
      execute format('alter policy %I on public.%I with check %s', r.policyname, r.tablename, new_check);
    end if;
  end loop;
end
$rls$;

-- 외래키에 인덱스가 없으면 연결된 행을 찾거나 지울 때 표 전체를 훑는다.
create index if not exists book_progress_logs_book_id_idx          on public.book_progress_logs(book_id);
create index if not exists book_progress_logs_study_session_id_idx on public.book_progress_logs(study_session_id);
create index if not exists memorable_mistakes_book_id_idx          on public.memorable_mistakes(book_id);
create index if not exists memorable_mistakes_study_session_id_idx on public.memorable_mistakes(study_session_id);
create index if not exists study_sessions_book_id_idx              on public.study_sessions(book_id);
create index if not exists voca_battles_deck_id_idx                on public.voca_battles(deck_id);
create index if not exists voca_battles_player_a_idx               on public.voca_battles(player_a);
create index if not exists voca_battles_player_b_idx               on public.voca_battles(player_b);
create index if not exists voca_battles_winner_idx                 on public.voca_battles(winner);
create index if not exists voca_characters_user_id_idx             on public.voca_characters(user_id);
create index if not exists voca_tickets_user_id_idx                on public.voca_tickets(user_id);
