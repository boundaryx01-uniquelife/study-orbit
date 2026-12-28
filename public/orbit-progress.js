// v0.7.2: shared book inputs, page progress and atomic learning records.
function countInput(value, label, optional = false) {
  if (optional && String(value ?? '').trim() === '') return null;
  const n = Number(value || 0);
  if (!Number.isInteger(n) || n < 0 || n > 2147483647) throw Error(`${label}: 0 이상의 정수를 입력해 주세요.`);
  return n;
}
function bookMetrics(b) {
  const total = Number(b.total_pages || 0), pages = Number(b.completed_pages || 0);
  const solved = Number(b.solved_count || 0), wrong = Number(b.wrong_count || 0);
  const valid = Number(b.total_problems) > 0 && solved > 0 && wrong >= 0 && wrong <= solved;
  return { total, pages, percent: total ? Math.min(100, Math.round(pages / total * 100)) : null,
    correct: valid ? ((solved - wrong) / solved * 100).toFixed(1) : null,
    wrong: valid ? (wrong / solved * 100).toFixed(1) : null };
}
function bookStatistics(b) {
  const x = bookMetrics(b);
  return `<div class="muted small">${x.total ? `페이지 ${x.pages}/${x.total}쪽 · 진행률 ${x.percent}%` : `누적 ${x.pages}쪽 · 전체 페이지 미입력`}</div>
    ${x.percent === null ? '' : `<div class="progress" role="progressbar" aria-label="페이지 진행률" aria-valuenow="${x.percent}" aria-valuemin="0" aria-valuemax="100"><span style="width:${x.percent}%"></span></div>`}
    <div class="muted small">누적 풀이 ${Number(b.solved_count || 0)}${b.total_problems ? `/${Number(b.total_problems)}` : ''}문항 · 오답 ${Number(b.wrong_count || 0)}문항${b.total_problems ? ` · 문항 진행률 ${Math.min(100,Math.round(Number(b.solved_count||0)/Number(b.total_problems)*100))}%` : ''}</div>
    <div class="muted small">${x.correct === null ? (b.total_problems ? '정답률·오답률: 유효한 풀이 기록이 필요합니다.' : '문항수를 입력하면 정답률·오답률이 표시됩니다.') : `정답률 ${x.correct}% · 오답률 ${x.wrong}%`}</div>`;
}
function pageFields(b) {
  if (!b) return '';
  return `<div class="grid2"><div class="field"><label class="label" for="pageMode">페이지 기록 (선택)</label><select id="pageMode"><option value="add">학습한 페이지 수 누적</option><option value="current">현재 도달 페이지</option></select></div><div class="field"><label class="label" for="pageValue">페이지 수 / 위치</label><input id="pageValue" type="number" inputmode="numeric" min="0" step="1" placeholder="입력하지 않아도 됩니다"></div></div><p class="muted small">누적 ${Number(b.completed_pages || 0)}${b.total_pages ? `/${Number(b.total_pages)}` : ''}쪽. 현재 페이지는 앞으로 도달한 위치만 반영합니다. 복습은 페이지를 비워 두세요.</p>`;
}
function readPages(b) {
  if (!b) return { pages: 0, current: null };
  const value = countInput($('#pageValue').value, '페이지', true);
  const current = $('#pageMode').value === 'current' ? value : null;
  const pages = current === null ? (value || 0) : 0;
  const next = current === null ? Number(b.completed_pages || 0) + pages : Math.max(Number(b.completed_pages || 0), current);
  if (b.total_pages && next > Number(b.total_pages)) throw Error('전체 페이지 수를 초과합니다. 책 정보나 입력값을 확인해 주세요.');
  return { pages, current };
}
function problemFields(solvedId, wrongId) {
  return `<div class="grid2"><div class="field"><label class="label" for="${solvedId}">풀이 문항 (선택)</label><input id="${solvedId}" type="number" inputmode="numeric" min="0" step="1" value="0"></div><div class="field"><label class="label" for="${wrongId}">오답 문항 (선택)</label><input id="${wrongId}" type="number" inputmode="numeric" min="0" step="1" value="0"></div></div>`;
}
function readProblems(solvedId, wrongId) {
  const solved = countInput($(solvedId).value, '풀이'), wrong = countInput($(wrongId).value, '오답');
  if (wrong > solved) throw Error('오답 수는 풀이 수보다 클 수 없습니다.');
  return { solved, wrong };
}
// saveForm(form, action, opts) lives in orbit.js (pending state, in-form error, input kept on failure).
function bookCountFields(b) {
  return `<div class="grid2"><div class="field"><label class="label" for="rbp">전체 페이지 수 (선택)</label><input id="rbp" type="number" inputmode="numeric" min="1" step="1" value="${Number(b.total_pages) > 0 ? Number(b.total_pages) : ''}" placeholder="예: 240"></div><div class="field"><label class="label" for="rbt">전체 문항수 (선택)</label><input id="rbt" type="number" inputmode="numeric" min="1" step="1" value="${Number(b.total_problems) > 0 ? Number(b.total_problems) : ''}" placeholder="모르면 비워 두세요"></div></div><p class="muted small">도서 API가 제공한 수치는 자동 입력됩니다. 없는 수치는 직접 입력하고 나중에 수정할 수 있습니다.</p>`;
}
registerBook = function(b, m) {
  m.innerHTML = `<form class="modal-body" id="rb"><h3>책 등록</h3><p><b>${esc(b.title)}</b></p><div class="field"><label class="label" for="rbs">과목</label><select id="rbs">${subjectOptions(b.subject)}</select></div>${bookCountFields(b)}<div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">등록</button></div></form>`;
  $('#rb').onsubmit = e => { e.preventDefault(); saveForm(e.currentTarget, async () => {
    await sb('/rest/v1/books', { method:'POST', headers:{Prefer:'return=minimal'}, body:JSON.stringify({user_id:session.user.id,title:b.title,authors:b.authors||[],publisher:b.publisher||'',isbn:b.isbn||'',thumbnail_url:b.thumbnail||'',source_url:b.url||'',subject:$('#rbs').value,total_pages:countInput($('#rbp').value,'전체 페이지',true),total_problems:countInput($('#rbt').value,'전체 문항',true)||0,solved_count:0,wrong_count:0,total_minutes:0,status:'active'}) });
    m.close(); await loadData(); renderBooks();
  }); };
};
function editBookCounts(id) {
  const b = bookById(id), m = $('#modal');
  m.innerHTML = `<form class="modal-body" id="editCounts"><h3>책 정보 수정</h3><div class="grid2"><div class="field"><label class="label" for="ebt">제목</label><input id="ebt" required value="${esc(b.title)}"></div><div class="field"><label class="label" for="ebs">과목</label><select id="ebs">${subjectOptions(b.subject)}</select></div></div>${bookCountFields(b)}<button type="button" class="danger wide" id="deleteBook">문제집 삭제</button><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">저장</button></div></form>`;
  m.showModal();
  $('#editCounts').onsubmit = e => { e.preventDefault(); saveForm(e.currentTarget, async () => {
    const title = $('#ebt').value.trim();
    if (!title) throw Error('제목을 입력해 주세요.');
    const total = countInput($('#rbp').value,'전체 페이지',true);
    if (total !== null && total < Number(b.completed_pages || 0)) throw Error('전체 페이지는 누적 페이지보다 작을 수 없습니다.');
    await sb(`/rest/v1/books?id=eq.${id}`, {method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({title,subject:$('#ebs').value,total_pages:total,total_problems:countInput($('#rbt').value,'전체 문항',true)||0,updated_at:new Date().toISOString()})});
    m.close(); await loadData(); b.status === 'archived' ? renderArchiveDetail(id) : renderBooks();
  }); };
  $('#deleteBook').onclick = () => {
    if (!confirm('이 문제집을 삭제할까요?\n이 책으로 남긴 학습 기록·공부시간·기억문제가 모두 함께 지워지고 되돌릴 수 없습니다.')) return;
    saveForm($('#editCounts'), async () => {
      await sb(`/rest/v1/books?id=eq.${id}`, {method:'DELETE',headers:{Prefer:'return=minimal'}});
      m.close(); await loadData(); b.status === 'archived' ? renderArchive() : renderBooks();
    }, {busy:'삭제 중…',fail:'삭제 실패'});
  };
}
addBookProgress = async function(id, { date=today(), solved=0, wrong=0, minutes=0, memo='', pages=0, current=null, requestId, startedAt=null, endedAt=null, subject=null }) {
  return sb('/rest/v1/rpc/record_book_progress', {method:'POST',body:JSON.stringify({p_book_id:id,p_request_id:requestId,p_log_date:date,p_solved:solved,p_wrong:wrong,p_minutes:minutes,p_memo:memo,p_pages_added:pages,p_current_page:current,p_timer_started_at:startedAt,p_timer_ended_at:endedAt,p_subject:subject})});
};

const renderStudyWithManual = renderStudy;
renderStudy = function() {
  renderStudyWithManual();
  if (timer || !$('#startTimer')) return;
  $('#startTimer').insertAdjacentHTML('afterend', '<button id="manualStudy" class="secondary big wide" style="margin-top:10px">시간 직접 기록</button>');
  $('#manualStudy').onclick = openManualStudy;
  const linkageUnavailable=!!optionalErrors.book_progress_logs;
  const sessions = data.sessions.filter(x=>x.mode==='self').sort((a,b)=>String(b.started_at||b.created_at).localeCompare(String(a.started_at||a.created_at))).slice(0,10);
  const row = x => { const log = data.bookLogs.find(l=>l.study_session_id===x.id), book = bookById(x.book_id || log?.book_id);
    return `<div class="log-entry"><div class="log-row">${esc(localDateKey(x.started_at||x.created_at))} · ${esc(x.subject)} · ${fmtShort(x.minutes)}${book ? ` · ${esc(book.title)}` : ''}</div><div class="log-actions"><button class="ghost small" data-session-edit="${x.id}" ${linkageUnavailable?'disabled':''}>수정</button><button class="ghost small" data-session-delete="${x.id}" ${linkageUnavailable?'disabled':''}>삭제</button></div></div>`; };
  $('#startTimer').closest('section').insertAdjacentHTML('beforeend', `${linkageUnavailable?'<p class="muted small" role="alert" id="studyLinkageWarning">문제집 연결 기록 조회 실패 · 기존 공부 기록은 보호되었습니다. 다시 불러온 후 수정·삭제할 수 있습니다.</p>':''}<details class="log-details"><summary>최근 공부 기록 ${sessions.length}개 <span>수정·삭제</span></summary><div class="log-stack">${sessions.length ? sessions.map(row).join('') : '<div class="muted small">아직 공부 기록이 없습니다.</div>'}</div></details>`);
  document.querySelectorAll('[data-session-edit]').forEach(b=>b.onclick=()=>editStudySession(b.dataset.sessionEdit));
  document.querySelectorAll('[data-session-delete]').forEach(b=>b.onclick=()=>deleteStudySession(b.dataset.sessionDelete));
};
function hhmm(iso, date) { if (!iso) return ''; const d = new Date(iso); return localDateKey(d) === date ? new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Seoul',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(d) : ''; }
function editStudySession(id) {
  if(optionalErrors.book_progress_logs){toast('문제집 연결 기록을 확인할 수 없습니다. 다시 불러온 후 수정·삭제해 주세요.');return;}
  const s = data.sessions.find(x=>x.id===id); if (!s) return;
  const linked = data.bookLogs.find(l=>l.study_session_id===id);
  if (linked) return editBookProgress(linked.id, renderStudy);
  const m=$('#modal'),date0=localDateKey(s.started_at||s.created_at),originalStart=hhmm(s.started_at,date0),originalEnd=originalStart?hhmm(s.ended_at,date0):'',overnight=!!(originalStart&&!originalEnd),start0=overnight?'':originalStart,end0=overnight?'':originalEnd;
  m.innerHTML = `<form class="modal-body" id="studyEditForm"><h3>공부 기록 수정</h3><p class="muted small">시간대는 한국 시간 기준입니다.${overnight?' 자정을 넘긴 기록은 분 단위로 수정하며 시작 시각을 유지합니다.':''}</p><div class="field"><label class="label" for="msSubject">과목</label><select id="msSubject">${subjectOptions(s.subject)}</select></div><div class="field"><label class="label" for="msDate">학습 날짜</label><input id="msDate" type="date" required value="${esc(date0)}"></div><div class="grid2"><div class="field"><label class="label" for="msStart">시작 시간 (선택)</label><input id="msStart" type="time" value="${start0}"></div><div class="field"><label class="label" for="msEnd">종료 시간 (선택)</label><input id="msEnd" type="time" value="${end0}"></div></div><div class="field"><label class="label" for="msMinutes">학습 시간(분) <span class="muted">시간대를 바꾸면 자동 계산</span></label><input id="msMinutes" type="number" inputmode="numeric" min="1" step="1" value="${Number(s.minutes||0)}"></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">수정 저장</button></div></form>`;
  m.showModal();
  $('#msStart').onchange = updateManualMinutes;
  $('#msEnd').onchange = updateManualMinutes;
  $('#studyEditForm').onsubmit = e => { e.preventDefault(); saveForm(e.currentTarget, async () => {
    if(optionalErrors.book_progress_logs)throw Error('문제집 연결 기록을 확인할 수 없습니다. 다시 불러온 후 수정해 주세요.');
    const date = $('#msDate').value, start = $('#msStart').value, end = $('#msEnd').value;
    if ((start && !end) || (!start && end)) throw Error('시작 시간과 종료 시간을 함께 입력해 주세요.');
    let minutes = countInput($('#msMinutes').value, '학습 시간', true), startedAt, endedAt;
    if (start && end && (start !== start0 || end !== end0)) {
      startedAt = manualIso(date, start); endedAt = manualIso(date, end);
      minutes = Math.round((new Date(endedAt) - new Date(startedAt)) / 60000);
      if (minutes <= 0) throw Error('종료 시간은 시작 시간보다 늦어야 합니다.');
    } else {
      if (!minutes || minutes < 1) throw Error('시간대 또는 학습 시간(분)을 입력해 주세요.');
      startedAt = manualIso(date,start|| (overnight?originalStart:'12:00'));
      endedAt = new Date(new Date(startedAt).getTime() + minutes * 60000).toISOString();
    }
    await sb(`/rest/v1/study_sessions?id=eq.${id}`, {method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({subject:$('#msSubject').value,started_at:startedAt,ended_at:endedAt,minutes})});
    m.close(); await loadData(); renderStudy();
  }); };
}
function deleteStudySession(id) {
  if(optionalErrors.book_progress_logs){toast('문제집 연결 기록을 확인할 수 없습니다. 다시 불러온 후 수정·삭제해 주세요.');return;}
  const s = data.sessions.find(x=>x.id===id); if (!s) return;
  const linked = data.bookLogs.find(l=>l.study_session_id===id);
  if (linked) return deleteBookProgress(linked.id, renderStudy);
  if (!confirm('이 공부 기록을 삭제할까요? 오늘·리포트 시간에서 빠집니다.')) return;
  return act(async () => { if(optionalErrors.book_progress_logs)throw Error('문제집 연결 기록을 확인할 수 없습니다. 다시 불러온 후 삭제해 주세요.'); await sb(`/rest/v1/study_sessions?id=eq.${id}`, {method:'DELETE',headers:{Prefer:'return=minimal'}}); await loadData(); renderStudy(); });
}
function manualIso(date,time){return time?new Date(`${date}T${time}:00+09:00`).toISOString():null;}
async function saveDirectStudy(body){
 let writeError=null;
 try{await sb('/rest/v1/study_sessions',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(body)});}catch(e){writeError=e}
 let row;
 try{const rows=await sb('/rest/v1/study_sessions?id=eq.'+encodeURIComponent(body.id));row=rows?.[0]}catch(e){throw Error('저장 여부를 확인하지 못했습니다. 같은 요청을 다시 확인해 주세요. ('+(writeError?.message||e.message)+')')}
 if(!row)throw writeError||Error('저장 결과가 확인되지 않았습니다. 다시 확인해 주세요.');
 const same= ['id','user_id','book_id','subject','mode','minutes','solved_count','wrong_count'].every(k=>row[k]===body[k]) &&
  ['started_at','ended_at'].every(k=>Date.parse(row[k])===Date.parse(body[k]));
 if(!same)throw Error('이 요청의 다른 내용이 이미 저장됐습니다. 창을 닫고 최근 공부 기록에서 확인·수정해 주세요.');
}
function openManualStudy() {
  const m = $('#modal'), requestId = crypto.randomUUID();
  m.innerHTML = `<form class="modal-body" id="manualStudyForm"><h3>개인공부 직접 기록</h3><p class="muted small">타이머 없이 공부한 시간도 남길 수 있습니다. 시간대는 한국 시간 기준입니다.</p><div class="field"><label class="label" for="msSubject">과목</label><select id="msSubject">${subjectOptions()}</select></div><div class="field"><label class="label" for="msBook">문제집 연결 (선택)</label><select id="msBook"><option value="">연결 안 함</option>${data.books.filter(b=>b.status!=='archived').map(b=>`<option value="${b.id}">${esc(b.title)}</option>`).join('')}</select></div><div class="field"><label class="label" for="msDate">학습 날짜</label><input id="msDate" type="date" required value="${today()}"></div><div class="grid2"><div class="field"><label class="label" for="msStart">시작 시간 (선택)</label><input id="msStart" type="time"></div><div class="field"><label class="label" for="msEnd">종료 시간 (선택)</label><input id="msEnd" type="time"></div></div><div class="field"><label class="label" for="msMinutes">학습 시간(분) <span class="muted">시간대를 입력하면 자동 계산</span></label><input id="msMinutes" type="number" inputmode="numeric" min="1" step="1" placeholder="예: 45"></div><div id="manualBookFields"></div><div class="field" id="manualMemoField" hidden><label class="label" for="msMemo">문제집 메모 (선택)</label><textarea id="msMemo"></textarea></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">기록 저장</button></div></form>`;
  m.showModal();
  const refreshBookFields = () => { const b = bookById($('#msBook').value); $('#manualMemoField').hidden=!b; $('#manualBookFields').innerHTML = b ? `${pageFields(b)}${problemFields('mss','msw')}` : problemFields('mss','msw'); };
  $('#msBook').onchange = refreshBookFields;
  $('#msStart').onchange = updateManualMinutes;
  $('#msEnd').onchange = updateManualMinutes;
  refreshBookFields();
  $('#manualStudyForm').onsubmit = e => { e.preventDefault(); saveForm(e.currentTarget, async () => {
    const date = $('#msDate').value, start = $('#msStart').value, end = $('#msEnd').value;
    let minutes = countInput($('#msMinutes').value, '학습 시간', true);
    let startedAt = manualIso(date, start), endedAt = manualIso(date, end);
    if ((start && !end) || (!start && end)) throw Error('시작 시간과 종료 시간을 함께 입력해 주세요.');
    if (startedAt && endedAt) {
      const diff = Math.round((new Date(endedAt) - new Date(startedAt)) / 60000);
      if (diff <= 0) throw Error('종료 시간은 시작 시간보다 늦어야 합니다.');
      minutes = diff;
    } else {
      if (!minutes || minutes < 1) throw Error('시간대 또는 학습 시간(분)을 입력해 주세요.');
      startedAt = manualIso(date,'12:00');
      endedAt = new Date(new Date(startedAt).getTime() + minutes * 60000).toISOString();
    }
    const counts = readProblems('#mss','#msw'), b = bookById($('#msBook').value), pages = b ? readPages(b) : {pages:0,current:null};
    if (b) await addBookProgress(b.id,{date,...counts,...pages,minutes,memo:$('#msMemo').value.trim(),requestId,startedAt,endedAt,subject:$('#msSubject').value});
    else await saveDirectStudy({id:requestId,user_id:session.user.id,book_id:null,subject:$('#msSubject').value,mode:'self',started_at:startedAt,ended_at:endedAt,minutes,solved_count:counts.solved,wrong_count:counts.wrong});
    rememberSubject($('#msSubject').value);
    m.close(); await loadData(); renderStudy();
  }); };
}
function updateManualMinutes() {
  const date = $('#msDate')?.value, start = $('#msStart')?.value, end = $('#msEnd')?.value;
  if (!date || !start || !end) return;
  const diff = Math.round((new Date(manualIso(date,end)) - new Date(manualIso(date,start))) / 60000);
  if (diff > 0) $('#msMinutes').value = diff;
}
openBookLog = function(id) {
  const b = bookById(id), m = $('#modal'), requestId = crypto.randomUUID();
  m.innerHTML = `<form class="modal-body" id="bookLogForm"><h3>학습 기록</h3><p><b>${esc(b.title)}</b></p><div class="field"><label class="label" for="bld">날짜</label><input id="bld" type="date" required value="${today()}"></div>${pageFields(b)}${problemFields('bls','blw')}<div class="field"><label class="label" for="blm">시간(분) (선택)</label><input id="blm" type="number" inputmode="numeric" min="0" step="1" value="0"></div><div class="field"><label class="label" for="bln">메모 (선택)</label><textarea id="bln"></textarea></div><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">누적 저장</button></div></form>`;
  m.showModal();
  $('#bookLogForm').onsubmit = e => { e.preventDefault(); saveForm(e.currentTarget, async () => {
    await addBookProgress(id,{date:$('#bld').value,...readProblems('#bls','#blw'),...readPages(b),minutes:countInput($('#blm').value,'시간'),memo:$('#bln').value.trim(),requestId});
    m.close(); await loadData(); renderBooks();
  }); };
};
openTimerEnd = async function(expected=timer) {
  if(!expected)return;
  let current;
  try{
    current=await timerSnapshot();
    if(!current||current.requestId!==expected.requestId)throw timerConflict();
  }catch(e){reportTimerError(e);return}
  const ms=current.pending?.ms??timerElapsed(),minutes=Math.max(1,Math.round(ms/60000));
  const b=bookById(current.bookId),m=$('#modal'),endedAt=new Date().toISOString(),date=today();
  const pending=current.pending;
  // On refresh or another tab after an uncertain response, show the saved
  // immutable payload instead of accepting new inputs for an already-sent ID.
  m.innerHTML = `<form class="modal-body end-form" id="timerEndForm"><h3>${pending?'종료 저장 다시 확인':'학습 종료'}</h3><p><b>${clock(ms)}</b> 공부했습니다.</p>${pending?'<p class="muted small">이전과 동일한 요청만 다시 확인합니다. 중복 기록하지 않습니다.</p>':b ? `${pageFields(b)}${problemFields('tes','tew')}<div class="field"><label class="label" for="tem">문제집 메모 (선택)</label><textarea id="tem" rows="2"></textarea></div>` : ''}<div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">${pending?'닫기':'계속 공부'}</button><button class="primary">종료 저장</button></div></form>`;
  m.showModal();
  $('#timerEndForm').onsubmit = e => { e.preventDefault(); saveForm(e.currentTarget, async () => {
    const prepared=await prepareTimerCompletion(current,()=>{
      const counts=b?readProblems('#tes','#tew'):{solved:0,wrong:0};
      const payload=b?{kind:'book',ms,bookId:b.id,body:{date,...counts,...readPages(b),minutes,memo:$('#tem').value.trim(),requestId:current.requestId,startedAt:current.startedAt,endedAt,subject:current.subject}}:{kind:'direct',ms,body:{id:current.requestId,user_id:session.user.id,book_id:null,subject:current.subject,mode:'self',started_at:current.startedAt,ended_at:endedAt,minutes,solved_count:counts.solved,wrong_count:counts.wrong}};
      return payload;
    });
    // No mutable global timer inputs after the async boundary. A separate
    // per-record submission lock protects the definitive-rejection check from
    // a concurrent retry that may have already reached the server.
    const result=await submitTimerCompletion(prepared,async payload=>{
      if(payload.kind==='book')await addBookProgress(payload.bookId,payload.body);
      else if(payload.kind==='direct')await sb('/rest/v1/study_sessions',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify(payload.body)});
      else throw Error('저장 요청 형식을 확인해 주세요.');
    });
    if(result.rejected){
      m.close();renderStudy();toast('저장이 거절되었습니다. 측정한 시간은 그대로 보존했습니다. 내용을 확인하고 다시 종료 저장해 주세요.');
      return;
    }
    rememberSubject(result.subject);m.close();renderStudy();
    try{await loadData();renderStudy()}catch(error){toast('저장은 완료됐지만 목록을 새로 불러오지 못했습니다.')}
  }); };
};
bookCard = function(b) {
  const logs = data.bookLogs.filter(l=>l.book_id===b.id).slice(0,3);
  return `<section class="panel book-card">${cover(b)}<div><strong>${esc(b.title)}</strong><div class="muted small">${esc(b.publisher||'')} · ${esc(b.subject)}</div>${bookStatistics(b)}<div class="muted small">학습시간 ${fmtShort(b.total_minutes)}</div><div class="book-actions"><button class="primary" data-book-log="${b.id}">+ 학습 기록</button><button class="secondary" data-book-counts="${b.id}">책 정보 수정</button><button class="secondary" data-book-archive="${b.id}">완료 보관</button></div><details class="log-details"><summary>학습 기록 ${logs.length}개 <span>수정·삭제</span></summary><div class="log-stack">${logs.length ? logs.map(l=>`<div class="log-entry"><div class="log-row">${esc(l.log_date)} · +${Number(l.pages_added||0)}쪽${l.current_page == null ? '' : ` (도달 ${Number(l.current_page)}쪽)`} · ${Number(l.solved_count||0)}문항 · 오답 ${Number(l.wrong_count||0)} · ${fmtShort(l.minutes)} ${esc(l.memo||'')}</div><div class="log-actions"><button class="ghost small" data-log-edit="${l.id}">수정</button><button class="ghost small" data-log-delete="${l.id}">삭제</button></div></div>`).join('') : '<div class="muted small">아직 학습 기록이 없습니다.</div>'}</div></details></div></section>`;
};
const renderBooksBeforeProgress = renderBooks;
renderBooks = function() {
  renderBooksBeforeProgress();
  document.querySelectorAll('[data-book-counts]').forEach(b=>b.onclick=()=>editBookCounts(b.dataset.bookCounts));
  document.querySelectorAll('[data-log-edit]').forEach(x=>x.onclick=()=>editBookProgress(x.dataset.logEdit));
  document.querySelectorAll('[data-log-delete]').forEach(x=>x.onclick=()=>deleteBookProgress(x.dataset.logDelete));
};

function progressLogById(id) { return data.bookLogs.find(l=>l.id===id); }
function editBookProgress(id, after = renderBooks) {
  const l = progressLogById(id), b = bookById(l?.book_id), m = $('#modal');
  if (!l || !b) return;
  m.innerHTML = `<form class="modal-body" id="editLogForm"><h3>학습 기록 수정</h3><p><b>${esc(b.title)}</b></p><div class="field"><label class="label" for="elDate">날짜</label><input id="elDate" type="date" required value="${esc(l.log_date||today())}"></div><div class="grid2"><div class="field"><label class="label" for="elPages">학습한 페이지 수</label><input id="elPages" type="number" inputmode="numeric" min="0" step="1" value="${Number(l.pages_added||0)}"></div><div class="field"><label class="label" for="elCurrent">현재 도달 페이지 (선택)</label><input id="elCurrent" type="number" inputmode="numeric" min="0" step="1" value="${l.current_page == null ? '' : Number(l.current_page)}"></div></div>${problemFields('elSolved','elWrong')}<div class="field"><label class="label" for="elMinutes">시간(분)</label><input id="elMinutes" type="number" inputmode="numeric" min="0" step="1" value="${Number(l.minutes||0)}"></div><div class="field"><label class="label" for="elMemo">메모 (선택)</label><textarea id="elMemo">${esc(l.memo||'')}</textarea></div><p class="muted small">수정 후 문제집의 누적 통계도 이 로그들을 기준으로 다시 계산됩니다.</p><div class="modal-actions"><button type="button" class="secondary" onclick="this.closest('dialog').close()">취소</button><button class="primary">수정 저장</button></div></form>`;
  m.showModal();
  $('#editLogForm').onsubmit = e => { e.preventDefault(); saveForm(e.currentTarget, async () => {
    const current = countInput($('#elCurrent').value, '현재 페이지', true);
    const counts = readProblems('#elSolved','#elWrong');
    await sb('/rest/v1/rpc/update_book_progress', {method:'POST',body:JSON.stringify({p_log_id:id,p_log_date:$('#elDate').value,p_solved:counts.solved,p_wrong:counts.wrong,p_minutes:countInput($('#elMinutes').value,'시간'),p_memo:$('#elMemo').value.trim(),p_pages_added:countInput($('#elPages').value,'페이지'),p_current_page:current})});
    m.close(); await loadData(); after();
  }); };
}
async function deleteBookProgress(id, after = renderBooks) {
  const l = progressLogById(id); if (!l || !confirm('이 학습 기록을 삭제할까요? 책의 누적 통계에서도 함께 제외됩니다.')) return;
  try { await sb('/rest/v1/rpc/delete_book_progress',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({p_log_id:id})}); await loadData(); after(); }
  catch (error) { console.error('delete_book_progress failed', error); const hint=/function|schema cache|PGRST202|does not exist/i.test(error.message) ? '\nSupabase에서 20260917_orbit_v073_edit_logs.sql을 다시 실행한 뒤 새로고침해 주세요.' : ''; alert('삭제 실패: '+error.message+hint); }
}
