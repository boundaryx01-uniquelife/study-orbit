// 단어장 탭 화면: 도서 검색·직접 등록, 캐릭터별 진행도와 정답률, 복습 추천.
import { deckStats, reviewDays, REVIEW_BELOW } from './core.js';

const cover = (url, esc) => url ? `<img class="cover-img" src="${esc(url)}" alt="">` : '<span class="cover-img blank" aria-hidden="true">📘</span>';
const bar = value => `<span class="bar" aria-hidden="true"><span style="width:${value || 0}%"></span></span>`;

export function searchResults(items, esc) {
  if (!items) return '';
  if (!items.length) return '<p class="muted">검색 결과가 없습니다. 아래에 직접 입력해 주세요.</p>';
  return `<ul class="list">${items.map((b, i) => `<li><span class="who">${cover(b.thumbnail, esc)}<span><strong>${esc(b.title)}</strong><br><span class="muted small">${esc(b.publisher)}</span></span></span>
    <button type="button" class="ghost small" data-pick="${i}">선택</button></li>`).join('')}</ul>`;
}

function deckCard(deck, data, ctx) {
  const { esc, byId, who } = ctx;
  const stats = deckStats(deck, data.battles);
  const players = data.characters.filter(c => !c.hidden && stats.has(c.id));
  const review = deck.archived ? [] : reviewDays(deck, data.battles, players.map(c => c.id));
  const rows = players.map(c => {
    const s = stats.get(c.id);
    return `<div class="stack tight">${who(c)}
      <div class="row small"><span>진행 ${s.done}/${deck.total_units} Day (${s.progress}%)</span><span>정답률 <strong>${s.accuracy}%</strong></span></div>${bar(s.progress)}
      <details><summary class="small">Day별 정답률</summary><table><tr><th>Day</th><th>누적</th><th>최근</th></tr>
      ${[...s.days].map(([day, d]) => `<tr><td>${day}</td><td>${d.accuracy}%</td><td>${d.latest}%</td></tr>`).join('')}</table></details></div>`;
  }).join('');
  return `<section class="panel light stack">
    <div class="who">${cover(deck.thumbnail_url, esc)}<span><strong>${esc(deck.title)}</strong><br><span class="muted small">${esc(deck.publisher)} 전체 ${deck.total_units} Day${deck.archived ? ' · 보관됨' : ''}</span></span></div>
    ${rows || '<p class="muted small">아직 이 단어장으로 본 시험이 없습니다.</p>'}
    ${review.length ? `<div class="stack tight"><strong class="small">다시 대결 추천 (최근 정답률 ${REVIEW_BELOW}% 미만)</strong>${review.map(r =>
      `<button type="button" class="ghost small" data-start="${esc(deck.id)}" data-day="${r.day}">Day ${r.day} · ${esc(byId(r.characterId)?.name)} ${r.latest}%</button>`).join('')}</div>` : ''}
    <div class="actions">${deck.archived ? '' : `<button type="button" class="primary small" data-start="${esc(deck.id)}">대결 기록</button><a class="ghost small" href="/voca/photo/?deck=${encodeURIComponent(deck.id)}">사진 단어장 · 종이 시험</a>`}
      <button type="button" class="ghost small" data-deck-edit="${esc(deck.id)}">수정</button>
      <button type="button" class="ghost small" data-archive="${esc(deck.id)}">${deck.archived ? '다시 사용' : '보관'}</button></div></section>`;
}

export function decksView(data, state, ctx) {
  const { esc } = ctx;
  const editing = data.decks.find(d => d.id === state.editingDeck);
  const v = editing || state.picked || {};
  const search = editing ? '' : `<form class="panel light stack" id="searchForm"><h2>단어장 찾기</h2>
    <label>책 제목<input name="q" required value="${esc(state.query)}" placeholder="예: 능률 보카"></label>
    <p class="form-msg" role="alert" hidden></p><button class="primary">검색</button><div id="searchResults">${searchResults(state.results, esc)}</div></form>`;
  const form = `<form class="panel light stack" id="deckForm"><h2>${editing ? '단어장 수정' : '단어장 등록'}</h2>
    <label>단어장 이름<input name="title" maxlength="80" required value="${esc(v.title)}"></label>
    <label>전체 Day 수<input name="total_units" type="number" inputmode="numeric" min="1" max="500" required value="${esc(v.total_units)}" placeholder="예: 40"></label>
    <p class="form-msg" role="alert" hidden></p>
    <button class="primary">${editing ? '수정 저장' : '등록'}</button>
    ${editing || state.picked ? '<button type="button" class="ghost" data-deck-edit="">취소</button>' : ''}</form>`;
  const sorted = [...data.decks].sort((a, b) => a.archived - b.archived);
  return search + form + (sorted.map(d => deckCard(d, data, ctx)).join('') || '<section class="panel light"><p class="muted">등록한 단어장이 없습니다.</p></section>');
}
