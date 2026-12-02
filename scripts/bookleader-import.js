// 북리더 Firestore 백업(JSON) → Supabase 이전 SQL.
// 사용: node scripts/bookleader-import.js <백업.json> <북리더 코드> <ORBIT 표시 이름> > out.sql
// 만든 SQL은 추가만 한다(on conflict do nothing). 이미 옮긴 행은 건드리지 않으므로 여러 번 실행해도 안전하다.
// ORBIT 계정이 정확히 한 명으로 찾아지지 않거나, 옮긴 뒤 건수가 백업보다 적으면 전체를 되돌린다.
import fs from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// Firestore Timestamp는 JSON으로 {seconds, nanoseconds}가 된다({__ts: ISO}도 받는다).
const ts = v => {
  if (!v || typeof v !== "object") return null;
  if (typeof v.__ts === "string") return v.__ts;
  if (Number.isFinite(v.seconds)) return new Date(v.seconds * 1000 + Math.floor((v.nanoseconds || 0) / 1e6)).toISOString();
  return null;
};

export function toRows(user) {
  if (!user) throw Error("백업에 해당 사용자 코드가 없습니다.");
  const profile = user.profile && {
    nickname: user.profile.nickname, target_books: user.profile.targetBooks ?? 210,
    reward_baseline: user.rewardMeta?.baseline?.score ?? null,
    prize_weights: user.rewardMeta?.prizeWeights?.weights ?? null,
    created_at: ts(user.profile.createdAt), updated_at: ts(user.profile.updatedAt)
  };
  const logs = (user.readingLogs || []).map(({ id, createdAt, updatedAt, ...data }) => ({
    id, data, created_at: ts(createdAt), updated_at: ts(updatedAt) ?? ts(createdAt)
  }));
  const spins = (user.spins || []).map(s => ({ id: s.id, label: s.label ?? "", result: s.result ?? null, created_at: ts(s.createdAt), spun_at: ts(s.spunAt) }));
  const coupons = (user.coupons || []).map(c => ({
    id: c.id, prize_id: c.prizeId ?? null, label: c.label ?? "", emoji: c.emoji ?? null, status: c.status ?? "issued",
    issued_at: ts(c.issuedAt), requested_at: ts(c.requestedAt), approved_at: ts(c.approvedAt), used_at: ts(c.usedAt)
  }));
  const bonuses = (user.bonuses || []).map(b => ({ id: b.id, points: b.points ?? 0, label: b.label ?? "", source: b.source ?? null, created_at: ts(b.createdAt) }));
  return { profile, logs, spins, coupons, bonuses };
}

export function buildImportSql(backup, code, displayName) {
  const rows = toRows(backup.users?.[code]);
  const payload = JSON.stringify({ code, ...rows });
  const name = JSON.stringify(displayName);
  // do 블록 구분자는 본문에 없는 것으로 고른다(본문은 '...' 문자열로 넣는다).
  let tag = "$bl$";
  for (let i = 1; payload.includes(tag) || String(displayName).includes(tag); i++) tag = `$bl${i}$`;
  const n = { logs: rows.logs.length, spins: rows.spins.length, coupons: rows.coupons.length, bonuses: rows.bonuses.length };
  return `-- 북리더 이전: 코드 ${JSON.stringify(code)} → ORBIT ${name}
-- 독서 기록 ${n.logs} · 룰렛 ${n.spins} · 쿠폰 ${n.coupons} · 보너스 ${n.bonuses}
begin;
do ${tag}
declare
  raw text := ${sqlText(payload)};
  p jsonb;
  uid uuid;
  cnt integer;
begin
  -- 복사·전달 중 한 글자라도 바뀌면 중단한다.
  if md5(raw) <> '${createHash("md5").update(payload, "utf8").digest("hex")}' then raise exception '이전 데이터 체크섬 불일치'; end if;
  p := raw::jsonb;
  select count(*) into cnt from public.profiles where display_name = ${sqlText(displayName)};
  if cnt <> 1 then raise exception 'ORBIT 계정을 정확히 하나 찾지 못했습니다(찾은 수: %).', cnt; end if;
  select id into uid from public.profiles where display_name = ${sqlText(displayName)};

  if p->'profile' <> 'null'::jsonb then
    insert into public.bookleader_profiles(user_id, nickname, target_books, reward_baseline, prize_weights, legacy_code, created_at, updated_at)
    select uid, x.nickname, coalesce(x.target_books, 210), x.reward_baseline, x.prize_weights, p->>'code',
      coalesce(x.created_at, now()), coalesce(x.updated_at, now())
    from jsonb_to_record(p->'profile') as x(nickname text, target_books integer, reward_baseline numeric, prize_weights jsonb, created_at timestamptz, updated_at timestamptz)
    on conflict (user_id) do nothing;
  end if;

  insert into public.bookleader_logs(user_id, id, data, created_at, updated_at)
  select uid, x.id, x.data, coalesce(x.created_at, now()), coalesce(x.updated_at, x.created_at, now())
  from jsonb_to_recordset(p->'logs') as x(id text, data jsonb, created_at timestamptz, updated_at timestamptz)
  on conflict (user_id, id) do nothing;

  insert into public.bookleader_spins(user_id, id, label, result, created_at, spun_at)
  select uid, x.id, x.label, x.result, coalesce(x.created_at, now()), x.spun_at
  from jsonb_to_recordset(p->'spins') as x(id text, label text, result jsonb, created_at timestamptz, spun_at timestamptz)
  on conflict (user_id, id) do nothing;

  insert into public.bookleader_coupons(user_id, id, prize_id, label, emoji, status, issued_at, requested_at, approved_at, used_at)
  select uid, x.id, x.prize_id, x.label, x.emoji, x.status, x.issued_at, x.requested_at, x.approved_at, x.used_at
  from jsonb_to_recordset(p->'coupons') as x(id text, prize_id text, label text, emoji text, status text, issued_at timestamptz, requested_at timestamptz, approved_at timestamptz, used_at timestamptz)
  on conflict (user_id, id) do nothing;

  insert into public.bookleader_bonuses(user_id, id, points, label, source, created_at)
  select uid, x.id, x.points, x.label, x.source, coalesce(x.created_at, now())
  from jsonb_to_recordset(p->'bonuses') as x(id text, points numeric, label text, source text, created_at timestamptz)
  on conflict (user_id, id) do nothing;

  -- 검증: 백업의 모든 ID가 들어갔는지 확인한다. 하나라도 빠지면 전체 취소.
  select count(*) into cnt from jsonb_to_recordset(p->'logs') as x(id text)
    where not exists (select 1 from public.bookleader_logs l where l.user_id = uid and l.id = x.id);
  if cnt > 0 then raise exception '독서 기록 %건이 옮겨지지 않았습니다.', cnt; end if;
  select count(*) into cnt from jsonb_to_recordset(p->'spins') as x(id text)
    where not exists (select 1 from public.bookleader_spins s where s.user_id = uid and s.id = x.id);
  if cnt > 0 then raise exception '룰렛 티켓 %건이 옮겨지지 않았습니다.', cnt; end if;
  select count(*) into cnt from jsonb_to_recordset(p->'coupons') as x(id text)
    where not exists (select 1 from public.bookleader_coupons c where c.user_id = uid and c.id = x.id);
  if cnt > 0 then raise exception '쿠폰 %건이 옮겨지지 않았습니다.', cnt; end if;
  select count(*) into cnt from jsonb_to_recordset(p->'bonuses') as x(id text)
    where not exists (select 1 from public.bookleader_bonuses b where b.user_id = uid and b.id = x.id);
  if cnt > 0 then raise exception '보너스 %건이 옮겨지지 않았습니다.', cnt; end if;
  raise notice '북리더 이전 완료: 기록 %, 룰렛 %, 쿠폰 %, 보너스 %', ${n.logs}, ${n.spins}, ${n.coupons}, ${n.bonuses};
end
${tag};
commit;
`;
}

function sqlText(s) { return `'${String(s).replace(/'/g, "''")}'`; }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [file, code, name] = process.argv.slice(2);
  if (!file || !code || !name) { console.error("사용: node scripts/bookleader-import.js <백업.json> <코드> <ORBIT 표시 이름>"); process.exit(1); }
  process.stdout.write(buildImportSql(JSON.parse(fs.readFileSync(file, "utf8")), code, name));
}
