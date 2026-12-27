-- Parent-only: archived prior assessment items/results remain unchanged; newly started exams use basic teaching-comprehension items.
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
 if p_scope is null or cardinality(p_scope) not between 1 and 10 or exists(select 1 from unnest(p_scope) s where s is null or not exists(select 1 from orbit_private.teaching_bank b where b.standard=s and b.item_id like 'PARENT-EASY-%')) then raise exception '지원하는 소단원을 선택하세요.'; end if;
 select array_agg(distinct s order by s) into scopes from unnest(p_scope) s;
 select coalesce(array_agg(distinct q->>'family'),'{}') into prior_families
 from orbit_private.teaching_attempts t cross join lateral jsonb_array_elements(t.questions) q where t.user_id=uid;
 foreach cat in array array['concept','application','reasoning'] loop
  quota := case cat when 'concept' then 6 when 'application' then 3 else 1 end;
  for k in 1..quota loop
   select * into bank_item from orbit_private.teaching_bank b
    where b.standard=any(scopes) and b.item_id like 'PARENT-EASY-%' and b.category=cat and not (b.family=any(prior_families)) and not (b.family=any(selected_families))
    order by (select count(*) from jsonb_array_elements(qs) q where q->>'standard'=b.standard),random() limit 1;
   if not found then raise exception '기초 확인 평가의 미노출 문항이 부족합니다. 범위를 넓히거나 새 문항 추가 후 진행해 주세요.'; end if;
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

