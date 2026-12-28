// 화면 테스트용 가짜 Supabase. 메모리에 데이터를 두고 앱이 쓰는 만큼만 흉내 낸다.
// - /auth/v1/user, /auth/v1/token, /auth/v1/signup
// - /rest/v1/<table> : GET(select·order·limit·offset·eq/is/not.is 필터), POST(배열·중복 무시), PATCH, DELETE
// - /rest/v1/rpc/<함수> : 앱이 부르는 RPC만 단순하게 구현
// - /__test/... : 테스트가 상태를 넣고(seed) 읽고(db) 실패를 주입(fail-next)하는 제어용 주소
// 실제 DB 규칙(RLS·제약)은 tests/*-db.test.js가 PGlite로 검증한다. 여기서는 화면 흐름만 본다.
import http from 'node:http';
import { randomUUID } from 'node:crypto';

export const TEST_USER = { id: '10000000-0000-4000-8000-000000000001', email: 'student@example.test' };
export const TEST_TOKEN = 'fake-access-token';

export function startFakeSupabase({ port = 0 } = {}) {
  let db = {};
  let failNext = []; // { method, pathPrefix } — 처리는 하고 응답만 500으로 돌려준다(네트워크 끊김 흉내).
  const calls = [];

  const table = name => (db[name] ||= []);
  const now = () => new Date().toISOString();

  function withDefaults(name, row) {
    const r = { ...row };
    r.id ??= randomUUID();
    if (!name.startsWith('profiles')) r.user_id ??= TEST_USER.id;
    r.created_at ??= now();
    r.updated_at ??= r.created_at;
    if (name === 'books') Object.assign(r, { completed_pages: 0, solved_count: 0, wrong_count: 0, total_minutes: 0, status: 'active', ...r });
    if (name === 'bookleader_profiles') { delete r.id; r.user_id ??= TEST_USER.id; }
    if (name === 'bookleader_coupons') r.issued_at ??= r.created_at;
    return r;
  }

  function parseFilter(raw) {
    if (raw.startsWith('eq.')) return v => String(v) === raw.slice(3);
    if (raw === 'is.null') return v => v == null;
    if (raw === 'not.is.null') return v => v != null;
    throw Error(`지원하지 않는 필터: ${raw}`);
  }

  function query(name, params) {
    let rows = table(name);
    for (const [key, value] of params) {
      if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) continue;
      const test = parseFilter(value);
      rows = rows.filter(r => test(r[key]));
    }
    return rows;
  }

  function sortRows(rows, order) {
    if (!order) return rows;
    const keys = order.split(',').map(part => {
      const [col, dir = 'asc'] = part.split('.');
      return { col, desc: dir === 'desc' };
    });
    return [...rows].sort((a, b) => {
      for (const { col, desc } of keys) {
        const x = a[col] ?? '', y = b[col] ?? '';
        if (x < y) return desc ? 1 : -1;
        if (x > y) return desc ? -1 : 1;
      }
      return 0;
    });
  }

  function conflictKey(name, params) {
    return params.get('on_conflict')?.split(',') || (name === 'bookleader_profiles' ? ['user_id'] : ['id']);
  }

  // books 누적치 = 옛 기록분(orbit_legacy_*, 없으면 0) + 로그 합계. 페이지는 합계와 최대 도달 페이지 중 큰 값.
  function recalcBook(bookId) {
    const book = table('books').find(x => x.id === bookId);
    if (!book) return;
    const logs = table('book_progress_logs').filter(l => l.book_id === bookId);
    const sum = k => logs.reduce((n, l) => n + Number(l[k] || 0), 0);
    const maxCurrent = Math.max(0, ...logs.map(l => Number(l.current_page || 0)));
    Object.assign(book, {
      solved_count: Number(book.orbit_legacy_solved_count || 0) + sum('solved_count'),
      wrong_count: Number(book.orbit_legacy_wrong_count || 0) + sum('wrong_count'),
      total_minutes: Number(book.orbit_legacy_minutes || 0) + sum('minutes'),
      completed_pages: Math.max(Number(book.orbit_legacy_pages || 0) + sum('pages_added'), maxCurrent),
      updated_at: now(),
    });
  }

  const rpc = {
    record_book_progress(p) {
      const book = table('books').find(b => b.id === p.p_book_id && b.user_id === TEST_USER.id);
      if (!book) throw httpError(400, '책을 찾을 수 없습니다.');
      const found = table('book_progress_logs').find(l => l.request_id === p.p_request_id && l.book_id === book.id);
      if (found) return found.id;
      const pages = Number(p.p_pages_added || 0), current = p.p_current_page ?? null;
      const next = current == null ? Number(book.completed_pages || 0) + pages : Math.max(Number(book.completed_pages || 0), current);
      let sessionId = null;
      if (p.p_timer_started_at) {
        const s = withDefaults('study_sessions', { book_id: book.id, subject: p.p_subject || book.subject, mode: 'self', started_at: p.p_timer_started_at, ended_at: p.p_timer_ended_at, minutes: p.p_minutes, solved_count: p.p_solved, wrong_count: p.p_wrong });
        table('study_sessions').push(s);
        sessionId = s.id;
      }
      const log = withDefaults('book_progress_logs', { book_id: book.id, study_session_id: sessionId, log_date: p.p_log_date, solved_count: p.p_solved, wrong_count: p.p_wrong, minutes: p.p_minutes, memo: p.p_memo, pages_added: next - Number(book.completed_pages || 0), current_page: current, request_id: p.p_request_id });
      table('book_progress_logs').push(log);
      Object.assign(book, { solved_count: book.solved_count + p.p_solved, wrong_count: book.wrong_count + p.p_wrong, total_minutes: book.total_minutes + p.p_minutes, completed_pages: next, updated_at: now() });
      return log.id;
    },
    // 로그를 고친 뒤 책 누적치를 그 책의 로그 전체로 다시 계산한다(SQL recalculate_book_progress와 같은 규칙).
    update_book_progress(p) {
      const log = table('book_progress_logs').find(l => l.id === p.p_log_id && l.user_id === TEST_USER.id);
      if (!log) throw httpError(400, '학습 기록을 찾을 수 없습니다.');
      if (p.p_solved < 0 || p.p_wrong < 0 || p.p_wrong > p.p_solved || p.p_minutes < 0 || p.p_pages_added < 0) throw httpError(400, '페이지·풀이·오답·시간 입력을 확인해 주세요.');
      const oldDate = log.log_date, oldMinutes = log.minutes;
      Object.assign(log, { log_date: p.p_log_date, solved_count: p.p_solved, wrong_count: p.p_wrong, minutes: p.p_minutes, memo: p.p_memo ?? '', pages_added: p.p_pages_added, current_page: p.p_current_page ?? null });
      const session = log.study_session_id && table('study_sessions').find(s => s.id === log.study_session_id);
      if (session) {
        const shift = Math.round((Date.parse(p.p_log_date) - Date.parse(oldDate)) / 86400000) * 86400000;
        if (session.started_at) session.started_at = new Date(Date.parse(session.started_at) + shift).toISOString();
        if (p.p_minutes !== oldMinutes && session.started_at) session.ended_at = new Date(Date.parse(session.started_at) + p.p_minutes * 60000).toISOString();
        else if (session.ended_at) session.ended_at = new Date(Date.parse(session.ended_at) + shift).toISOString();
        Object.assign(session, { minutes: p.p_minutes, solved_count: p.p_solved, wrong_count: p.p_wrong });
      }
      recalcBook(log.book_id);
    },
    delete_book_progress(p) {
      const log = table('book_progress_logs').find(l => l.id === p.p_log_id && l.user_id === TEST_USER.id);
      if (!log) throw httpError(400, '학습 기록을 찾을 수 없습니다.');
      db.book_progress_logs = table('book_progress_logs').filter(l => l !== log);
      if (log.study_session_id) db.study_sessions = table('study_sessions').filter(s => s.id !== log.study_session_id);
      recalcBook(log.book_id);
    },
    bookleader_record_spin(p) {
      const spin = table('bookleader_spins').find(s => s.id === p.p_spin_id);
      if (!spin || spin.result) return false;
      spin.result = {prizeId:p.p_prize.id,label:p.p_prize.label,emoji:p.p_prize.emoji};
      spin.spun_at = now();
      return true;
    },
  };

  function httpError(status, message) {
    return Object.assign(Error(message), { status });
  }

  async function readBody(req) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    return raw ? JSON.parse(raw) : null;
  }

  function send(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  }

  const session = () => ({ access_token: TEST_TOKEN, refresh_token: 'fake-refresh-token', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { ...TEST_USER } });

  async function handle(req, res, url, body) {
    const { pathname } = url;
    const params = url.searchParams;

    // ── 테스트 제어 ──
    if (pathname === '/__test/reset') { db = body?.db ? structuredClone(body.db) : {}; failNext = []; calls.length = 0; return send(res, 200, { ok: true }); }
    if (pathname === '/__test/db') return send(res, 200, db);
    if (pathname === '/__test/calls') return send(res, 200, calls);
    if (pathname === '/__test/fail-next') { failNext.push(body); return send(res, 200, { ok: true }); }

    // ── 인증 ──
    if (pathname === '/auth/v1/token' || pathname === '/auth/v1/signup') return send(res, 200, session());
    const authorized = req.headers.authorization === `Bearer ${TEST_TOKEN}`;
    if (!authorized) return send(res, 401, { message: 'JWT expired' });
    if (pathname === '/auth/v1/user') return send(res, 200, { ...TEST_USER, user_metadata: {} });

    // ── RPC ──
    const rpcMatch = pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
    if (rpcMatch) {
      const fn = rpc[rpcMatch[1]];
      if (!fn) return send(res, 404, { code: 'PGRST202', message: `가짜 서버에 없는 함수: ${rpcMatch[1]}` });
      return send(res, 200, fn(body || {}));
    }

    // ── 테이블 ──
    const tableMatch = pathname.match(/^\/rest\/v1\/(\w+)$/);
    if (!tableMatch) return send(res, 404, { message: `알 수 없는 경로: ${pathname}` });
    const name = tableMatch[1];
    const prefer = String(req.headers.prefer || '');

    if (req.method === 'GET') {
      let rows = sortRows(query(name, params), params.get('order'));
      const offset = Number(params.get('offset') || 0), limit = params.has('limit') ? Number(params.get('limit')) : Infinity;
      rows = rows.slice(offset, offset + limit);
      const select = params.get('select');
      if (select && select !== '*') rows = rows.map(r => Object.fromEntries(select.split(',').map(c => [c, r[c] ?? null])));
      return send(res, 200, rows);
    }
    if (req.method === 'POST') {
      const keys = conflictKey(name, params);
      const inserted = [];
      for (const raw of [].concat(body || [])) {
        const row = withDefaults(name, raw);
        const dup = table(name).find(r => keys.every(k => r[k] === row[k]));
        if (dup) {
          if (prefer.includes('resolution=ignore-duplicates')) continue;
          return send(res, 409, { code: '23505', message: 'duplicate key value violates unique constraint' });
        }
        table(name).push(row);
        inserted.push(row);
      }
      return prefer.includes('return=representation') ? send(res, 201, inserted) : send(res, 201);
    }
    if (req.method === 'PATCH') {
      const rows = query(name, params);
      rows.forEach(r => Object.assign(r, body));
      return prefer.includes('return=representation') ? send(res, 200, rows) : send(res, 204);
    }
    if (req.method === 'DELETE') {
      const rows = new Set(query(name, params));
      db[name] = table(name).filter(r => !rows.has(r));
      if (name === 'books') { // FK cascade 흉내: 책을 지우면 그 책의 로그·세션·기억문제도 함께 지운다.
        const ids = new Set([...rows].map(r => r.id));
        for (const t of ['book_progress_logs', 'study_sessions', 'memorable_mistakes']) db[t] = table(t).filter(r => !ids.has(r.book_id));
      }
      return send(res, 204);
    }
    return send(res, 405, { message: 'method not allowed' });
  }

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': req.headers['access-control-request-headers'] || '*',
      });
      return res.end();
    }
    try {
      const url = new URL(req.url, 'http://fake');
      const body = await readBody(req);
      if (!url.pathname.startsWith('/__test/')) calls.push({ method: req.method, path: url.pathname + url.search, body });
      const fail = failNext.findIndex(f => f.method === req.method && url.pathname.startsWith(f.pathPrefix));
      if (fail >= 0) {
        failNext.splice(fail, 1);
        // 저장은 끝냈지만 응답이 사라진 상황: 앱은 실패로 보고 사용자가 다시 누를 수 있다.
        await handle(req, { writeHead() {}, end() {} }, url, body);
        return send(res, 500, { message: '테스트용 네트워크 오류' });
      }
      await handle(req, res, url, body);
    } catch (error) {
      send(res, error.status || 500, { message: error.message });
    }
  });

  return new Promise(resolve => {
    server.listen(port, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}`;
      resolve({ url, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); }) });
    });
  });
}

// 단독 실행: PORT=54321 node tests/ui/fake-supabase.js
if (import.meta.url === `file:///${process.argv[1]?.replace(/\\/g, '/').replace(/^\//, '')}`) {
  const { url } = await startFakeSupabase({ port: Number(process.env.PORT || 54321) });
  console.log(`가짜 Supabase: ${url}`);
}
