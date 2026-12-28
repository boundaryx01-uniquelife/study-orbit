// 단어장 탭 화면: 도서 검색·직접 등록, 캐릭터별 진행도와 정답률, 복습 추천.
import { deckStats, reviewDays, REVIEW_BELOW } from './core.js?v=0.5.2';

const cover = (url, esc) => url ? `<img class="cover-img" src="${esc(url)}" alt="">` : '<span class="cover-img blank" aria-hidden="true">📘</span>';
const bar = value => `<span class="bar" aria-hidden="true"><span style="width:${value || 0}%"></span></span>`;

export function searchResults(items, esc) {
  if (!items) return '';
  if (!items.length) return '<p class="muted">검색 결과가 없습니다. 직접 등록을 선택해 주세요.</p>';
  return `<ul class="list">${items.map((b, i) => `<li><span class="who">${cover(b.thumbnail, esc)}<span><strong>${esc(b.title)}</strong><br><span class="muted small">${esc(b.publisher)}</span></span></span>
    <button type="button" class="ghost small" data-pick="${i}">이 단어장 등록</button></li>`).join('')}</ul>`;
}

function deckCard(deck, data, ctx) {
  const { esc, byId, who } = ctx;
  const auto=deck.publisher==='ORBIT 사진 대결 자동 단어장';
  const stats = deckStats(deck, data.battles);
  const players = data.characters.filter(c => !c.hidden && stats.has(c.id));
  const review = deck.archived ? [] : reviewDays(deck, data.battles, players.map(c => c.id));
  const rows = players.map(c => {
    const s = stats.get(c.id);
    return `<div class="stack tight">${who(c)}
      <div class="row small"><span>응시 범위 ${s.done}/${deck.total_units} Day (${s.progress}%)</span><span>전체 정답률 <strong>${s.accuracy}%</strong></span></div>${bar(s.progress)}
      <details><summary class="small">Day별 실측 · 복합 범위</summary>
      <p class="muted small">단일 Day 시험만 Day별 정답률로 표시합니다. 여러 Day 시험은 범위 전체 점수로 따로 표시합니다.</p>
      ${s.days.size ? `<table><tr><th>Day (실측)</th><th>누적</th><th>최근</th></tr>
      ${[...s.days].map(([day, d]) => `<tr><td>${day}</td><td>${d.accuracy}%</td><td>${d.latest}%</td></tr>`).join('')}</table>` : '<p class="muted small">단일 Day 실측 기록 없음</p>'}
      ${s.ranges.size ? `<table><tr><th>복합 범위</th><th>범위 누적</th><th>최근</th></tr>
      ${[...s.ranges].map(([range,d]) => `<tr><td>Day ${range}</td><td>${d.accuracy}%</td><td>${d.latest}%</td></tr>`).join('')}</table>` : ''}
      </details></div>`;
  }).join('');
  return `<section class="panel light stack">
    <div class="who">${cover(deck.thumbnail_url, esc)}<span><strong>${esc(deck.title)}</strong><br><span class="muted small">${auto?'사진 시험으로 자동 누적':esc(deck.publisher)+' 전체 '+deck.total_units+' Day'}${deck.archived ? ' · 보관됨' : ''}</span></span></div>
    ${auto?'<p class="muted small">사진으로 만든 시험의 단어가 자동 저장됩니다. 대결 '+data.battles.filter(b=>b.deck_id===deck.id).length+'회</p>':rows || '<p class="muted small">아직 이 단어장으로 본 시험이 없습니다.</p>'}
    ${!auto&&review.length ? `<div class="stack tight"><strong class="small">단일 Day 복습 추천 (최근 실측 정답률 ${REVIEW_BELOW}% 미만)</strong>${review.map(r =>
      `<button type="button" class="ghost small" data-start="${esc(deck.id)}" data-day="${r.day}">Day ${r.day} · ${esc(byId(r.characterId)?.name)} ${r.latest}%</button>`).join('')}</div>` : ''}
    <div class="actions deck-actions">${deck.archived ? '' : auto?'<a class="ghost small" href="/voca/photo/quick.html#saved">저장된 사진 시험 다시 열기</a>':`<details class="deck-review"><summary>저장 단어 복습</summary><a class="ghost small" href="/voca/photo/?deck=${encodeURIComponent(deck.id)}#exam">범위·셔플 시험지 만들기</a></details><button type="button" class="ghost small" data-start="${esc(deck.id)}">대결 결과 기록</button><a class="ghost small" href="/voca/photo/?deck=${encodeURIComponent(deck.id)}">사진 단어 추가</a>`}
      ${auto?'':`<button type="button" class="ghost small" data-deck-edit="${esc(deck.id)}">수정</button>`}
      <button type="button" class="ghost small" data-archive="${esc(deck.id)}">${deck.archived ? '다시 사용' : '보관'}</button></div></section>`;
}

export function decksView(data, state, ctx) {
  const { esc } = ctx;
  const editing = data.decks.find(d => d.id === state.editingDeck);
  const v = editing || state.picked || {};
  const mode=editing?'manual':state.addMode;
  const search = `<form class="stack" id="searchForm">
    <label>책 제목<input name="q" required value="${esc(state.query)}" placeholder="예: 능률 보카"></label>
    <p class="form-msg" role="alert" hidden></p><button class="primary">검색</button><div id="searchResults">${searchResults(state.results, esc)}</div></form>`;
  const form = `<form class="stack" id="deckForm">
    ${state.picked&&!editing?`<p class="muted small">선택한 도서 · ${esc(state.picked.publisher||'')} · Day 수를 확인해 주세요.</p>`:''}
    <label>단어장 이름<input name="title" maxlength="80" required value="${esc(v.title)}"></label>
    <label>전체 Day 수<input name="total_units" type="number" inputmode="numeric" min="1" max="500" required value="${esc(v.total_units)}" placeholder="예: 40"></label>
    <p class="form-msg" role="alert" hidden></p>
    <button class="primary">${editing ? '수정 저장' : '등록'}</button></form>`;
  const lastUsed=new Map();
  for(const b of data.battles){const k=(b.played_on||'')+' '+(b.created_at||'');if(k>(lastUsed.get(b.deck_id)||''))lastUsed.set(b.deck_id,k);}
  const sorted=[...data.decks].sort((a,b)=>Number(!!a.archived)-Number(!!b.archived)
    || (lastUsed.get(b.id)||'').localeCompare(lastUsed.get(a.id)||'')
    || String(b.created_at||'').localeCompare(String(a.created_at||'')));
  const existing=sorted.map(d=>deckCard(d,data,ctx)).join('');
  const toggle=`<button type="button" class="ghost small deck-add-toggle" data-add-deck="${mode?'close':'search'}" aria-expanded="${!!mode}" aria-controls="deckAddPanel">${mode?'닫기':'＋ 새 단어장 추가'}</button>`;
  return `<h2 class="deck-heading">내 단어장</h2><a class="ghost small" href="/voca/review.html">전체 단어 복습</a>${toggle}
    <section class="panel light stack" id="deckAddPanel" ${mode?'':'hidden'}>
      ${mode?`<h3>${editing?'단어장 수정':'새 단어장 추가'}</h3>
        ${editing?'':`<div class="grid2" role="group" aria-label="단어장 추가 방식"><button type="button" class="ghost small" data-add-deck="search" aria-pressed="${mode==='search'}">책 검색</button><button type="button" class="ghost small" data-add-deck="manual" aria-pressed="${mode==='manual'}">직접 등록</button></div>`}
        ${mode==='search'?search:form}`:''}
    </section>
    ${existing||'<section class="panel light"><p class="muted">등록한 단어장이 없습니다. 새 단어장을 추가해 주세요.</p></section>'}`;
}
