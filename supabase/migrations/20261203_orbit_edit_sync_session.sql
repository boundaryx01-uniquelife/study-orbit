-- 기록 수정 시 연결된 공부시간 기록(study_sessions)도 함께 고친다.
-- 문제: update_book_progress는 book_progress_logs만 고쳐서, 기록의 시간·날짜를 수정해도
--       오늘·리포트(study_sessions.minutes / started_at 날짜 기준)의 공부시간이 그대로였다.
-- 변경: 수정 전 log_date·minutes·study_session_id를 읽어 두고, 연결 세션이 있으면
--       minutes·solved_count·wrong_count를 새 값으로 맞추고, 날짜가 바뀐 만큼(일 단위)
--       started_at을 옮긴다. 분이 바뀌면 ended_at = started_at + 분, 아니면 ended_at도 같은 만큼 옮긴다.
-- 시그니처·검증·권한은 20260917_orbit_v073_edit_logs.sql과 같다. 여러 번 실행해도 안전하다.
begin;

create or replace function public.update_book_progress(
  p_log_id uuid, p_log_date date, p_solved integer, p_wrong integer,
  p_minutes integer, p_memo text, p_pages_added integer, p_current_page integer
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  b public.books%rowtype;
  old_date date; old_minutes integer; old_session_id uuid;
  shift integer;
begin
  if auth.uid() is null then raise exception '로그인이 필요합니다.'; end if;
  if p_log_date is null or p_solved < 0 or p_wrong < 0 or p_wrong > p_solved
     or p_minutes < 0 or p_pages_added < 0 or p_current_page < 0
  then raise exception '페이지·풀이·오답·시간 입력을 확인해 주세요.'; end if;
  select bk.* into b from public.books bk
  join public.book_progress_logs l on l.book_id = bk.id
  where l.id = p_log_id and l.user_id = auth.uid() and bk.user_id = auth.uid() for update;
  if not found then raise exception '학습 기록을 찾을 수 없습니다.'; end if;
  if b.total_pages is not null and p_current_page is not null and p_current_page > b.total_pages
    then raise exception '현재 페이지가 전체 페이지 수를 초과합니다.'; end if;

  -- 고치기 전 값을 먼저 읽어 둔다.
  select l.log_date, l.minutes, l.study_session_id
    into old_date, old_minutes, old_session_id
    from public.book_progress_logs l
   where l.id = p_log_id and l.user_id = auth.uid();

  update public.book_progress_logs set log_date = p_log_date, solved_count = p_solved,
    wrong_count = p_wrong, minutes = p_minutes, memo = coalesce(p_memo,''),
    pages_added = p_pages_added, current_page = p_current_page
  where id = p_log_id and user_id = auth.uid();

  if old_session_id is not null then
    shift := p_log_date - old_date;
    update public.study_sessions s set
      minutes = p_minutes,
      solved_count = p_solved,
      wrong_count = p_wrong,
      started_at = s.started_at + shift * interval '1 day',
      ended_at = case
        when p_minutes <> old_minutes and s.started_at is not null
          then s.started_at + shift * interval '1 day' + p_minutes * interval '1 minute'
        else s.ended_at + shift * interval '1 day'
      end
    where s.id = old_session_id and s.user_id = auth.uid();
  end if;

  perform public.recalculate_book_progress(b.id);
end;
$$;

revoke all on function public.update_book_progress(uuid,date,integer,integer,integer,text,integer,integer) from public, anon;
grant execute on function public.update_book_progress(uuid,date,integer,integer,integer,text,integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
