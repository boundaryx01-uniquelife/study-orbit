import * as api from './api.js?v=0.5.1';
import { AVATARS, DIRECTIONS, parseScore, summarize, monthly, unitLabel, deckStats, reviewDays } from './core.js';
import { decksView, searchResults } from './decks.js';
import { showIntro } from './intro.js';

// 인트로는 데이터 불러오기를 기다리지 않고 바로 띄운다.
showIntro();

const AVATAR_NAMES = { rocket: '로켓', cat: '고양이', fox: '여우', panda: '판다', alien: '외계인', owl: '부엉이' };
const avatarSrc = key => `/img/avatars/${Object.hasOwn(AVATARS, key) ? key : 'cat'}.webp`;

const view = document.querySelector('#view');
const toastEl = document.querySelector('#toast');
const tabs = document.querySelector('.vtabs');
const notice = document.querySelector('#notice');
const dialog = document.querySelector('#result');
let data = { decks: [], characters: [], battles: [], tickets: [], uses: [] };
let editing = null;
const deckState = { editingDeck: null, picked: null, query: '', results: null };
// 복습 추천이나 단어장에서 "대결"을 눌렀을 때 입력 칸에 미리 채운다.
let battleDraft = {};
const activeDecks = () => data.decks.filter(d => !d.archived);
// 저장에 성공하기 전까지 같은 요청 번호를 써서 재시도가 중복 저장되지 않게 한다.
const requestIds = {};
const requestId = key => requestIds[key] ||= crypto.randomUUID();
const PAGE = 20;
let historyLimit = PAGE;

// 입력 칸을 지목해 보여 줄 수 있는 검증 오류.
class FieldError extends Error {
  constructor(message, field) { super(message); this.field = field; }
}
const formMsg = '<p class="form-msg" role="alert" hidden></p>';

// 단어장별로 마지막에 쓴 문항 수를 기억한다. 저장소를 못 쓰면 서버 기록으로 대신한다.
const TOTALS_KEY = 'voca-last-totals';
const readTotals = () => { try { return JSON.parse(localStorage.getItem(TOTALS_KEY) || '{}') || {}; } catch { return {}; } };
const saveTotal = (deckId, total) => { try { localStorage.setItem(TOTALS_KEY, JSON.stringify({ ...readTotals(), [deckId]: total })); } catch { /* 무시 */ } };

const esc = v => String(v ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const byId = id => data.characters.find(c => c.id === id);
const active = () => data.characters.filter(c => !c.hidden);
const stats = () => summarize(data.characters, data.battles, data.tickets, data.uses);
const avatar = (c, size = '') => `<span class="avatar ${size}" style="background:${esc(c?.color)}" aria-hidden="true"><img src="${avatarSrc(c?.avatar_key)}" alt="" loading="lazy"></span>`;
const who = c => `<span class="who">${avatar(c)}<strong>${esc(c?.name)}</strong></span>`;
const latestBattle = deckId => data.battles.filter(b => b.deck_id === deckId && b.unit_to)
  .sort((a, b) => `${b.played_on} ${b.created_at}`.localeCompare(`${a.played_on} ${a.created_at}`))[0];
const nextDay = deck => { const last = latestBattle(deck.id); return last ? Math.min(last.unit_to + 1, deck.total_units) : ''; };
const totalFor = deck => readTotals()[deck.id] || latestBattle(deck.id)?.total || 20;
const panel = body => `<section class="panel light stack">${body}</section>`;
const empty = text => `<p class="muted">${text}</p>`;
const needPlayers = () => panel(`<h2>캐릭터가 두 명 필요해요</h2>${empty('함께 시험 볼 사람의 캐릭터를 만들어 주세요.')}<a class="primary" href="#characters">캐릭터 만들기</a>`);


function battleList(battles, { removable = false, limit = battles.length } = {}) {
  if (!battles.length) return empty('아직 대결 기록이 없습니다.');
  const shown = battles.slice(0, limit);
  return `<ul class="list">${shown.map(b => {
    const a = byId(b.player_a), c = byId(b.player_b);
    const result = b.winner ? `🏆 ${esc(byId(b.winner)?.name)}` : '🤝 무승부';
    return `<li class="battle-item"><div><strong class="score-line">${esc(a?.name)} ${b.score_a} : ${b.score_b} ${esc(c?.name)}</strong>
      <div class="muted small">${esc(b.played_on)} · ${esc(b.deck_title)} ${unitLabel(b)} · ${b.total}문항 · ${result}</div></div>
      ${removable ? `<button type="button" class="ghost danger small" data-delete="${esc(b.id)}">삭제</button>` : ''}</li>`;
  }).join('')}</ul>${battles.length > limit ? `<button type="button" class="ghost more" data-more>더 보기 (${battles.length - limit}개 남음)</button>` : ''}`;
}

const sideHtml = (key, c, scoreName, hint, total) => `<div class="side side-${key}">${avatar(c, 'big')}<strong class="side-name">${esc(c.name)}</strong>
  <label class="score"><span class="score-text">${esc(c.name)} 맞은 개수</span>
  <input class="score-input" name="${scoreName}" type="number" inputmode="numeric" enterkeyhint="${hint}" min="0" max="${total}" required></label></div>`;

// 선택한 캐릭터에 맞춰 스코어보드의 이름·그림·라벨을 바꾼다.
function syncSides(form) {
  for (const key of ['a', 'b']) {
    const c = byId(form.elements[key].value), side = form.querySelector(`.side-${key}`);
    if (!c || !side) continue;
    side.querySelector('.avatar').style.background = c.color;
    side.querySelector('.avatar img').src = avatarSrc(c.avatar_key);
    side.querySelector('.side-name').textContent = c.name;
    side.querySelector('.score-text').textContent = `${c.name} 맞은 개수`;
  }
}

const MAX_USE = 600;
const pouch = { who: 'all', useFor: null, limit: PAGE };

// 받은 시간(대결 승리 티켓)과 쓴 시간(사용)을 하나의 시간순 목록으로 합친다.
function pouchEntries() {
  const key = e => `${e.date} ${e.at}`;
  const win = data.tickets.map(t => {
    const b = data.battles.find(x => x.id === t.battle_id);
    const other = b && byId(b.player_a === t.character_id ? b.player_b : b.player_a);
    return { type: 'win', id: t.id, character_id: t.character_id, minutes: t.minutes, date: b?.played_on || String(t.created_at).slice(0, 10), at: t.created_at, other: other?.name };
  });
  const used = data.uses.map(u => ({ type: 'use', id: u.id, character_id: u.character_id, minutes: u.minutes, date: u.used_on, at: u.created_at, memo: u.memo, canceled: !!u.canceled_at }));
  return [...win, ...used].filter(e => pouch.who === 'all' || e.character_id === pouch.who)
    .sort((a, b) => key(b).localeCompare(key(a)));
}

function pouchLog() {
  const all = pouchEntries();
  if (!all.length) return empty('아직 기록이 없습니다.');
  const showName = pouch.who === 'all';
  return `<ul class="list">${all.slice(0, pouch.limit).map(e => {
    const name = showName ? `${esc(byId(e.character_id)?.name)} · ` : '';
    if (e.type === 'win') return `<li class="log-item"><div><strong class="plus">${name}+${e.minutes}분</strong>
      <div class="muted small">대결 승리 · ${esc(e.date)}${e.other ? ` · vs ${esc(e.other)}` : ''}</div></div></li>`;
    return `<li class="log-item ${e.canceled ? 'canceled' : ''}"><div><strong class="minus">${name}−${e.minutes}분</strong>${e.canceled ? ' <span class="chip off">취소됨</span>' : ''}
      <div class="muted small">사용 · ${esc(e.date)}${e.memo ? ` · ${esc(e.memo)}` : ''}</div></div>
      ${e.canceled ? '' : `<button type="button" class="ghost small" data-cancel="${esc(e.id)}">사용 취소</button>`}</li>`;
  }).join('')}</ul>${all.length > pouch.limit ? `<button type="button" class="ghost more" data-pouch-more>더 보기 (${all.length - pouch.limit}개 남음)</button>` : ''}`;
}

const views = {
  dashboard() {
    const players = active(), s = stats(), decks = activeDecks();
    const shown = data.characters.filter(c => !c.hidden || s.get(c.id).win + s.get(c.id).draw + s.get(c.id).loss);
    const owners = data.characters.filter(c => !c.hidden || s.get(c.id).left > 0);
    const months = monthly(data.battles, data.tickets, data.uses, today());
    const sum = key => data.characters.reduce((n, c) => n + s.get(c.id)[key], 0);
    const cta = players.length < 2 ? '<a class="primary big-cta" href="#characters">캐릭터 만들기</a>'
      : !decks.length ? '<a class="primary big-cta" href="#decks">단어장 등록하기</a>'
      : '<a class="primary big-cta" href="#battle">⚔️ 대결 시작</a>';
    const intro = players.length < 2 || !decks.length ? panel(`<h2>같이 외우고, 겨뤄 보자</h2>
      <ol class="rules"><li>같은 시험지를 풀고 맞은 개수를 입력해요.</li><li>이긴 사람은 자유시간 10분 티켓!</li><li>무승부와 진 사람은 티켓이 없어요.</li></ol>${cta}`)
      : `<section class="panel stack">${cta}</section>`;
    const left = owners.length ? panel(`<h2>남은 자유시간</h2><ul class="list">${owners.map(c =>
      `<li>${who(c)}<span class="chip">⏱ ${s.get(c.id).left}분</span></li>`).join('')}</ul>`) : '';
    const ids = players.map(c => c.id);
    const review = decks.flatMap(d => reviewDays(d, data.battles, ids).map(r => ({ ...r, deck: d })))
      .sort((a, b) => a.latest - b.latest || a.day - b.day).slice(0, 3);
    const reviewPanel = review.length ? panel(`<h2>복습 추천</h2><div class="actions col">${review.map(r =>
      `<button type="button" class="ghost review" data-start="${esc(r.deck.id)}" data-day="${r.day}">Day ${r.day} · ${esc(r.deck.title)} · ${esc(byId(r.characterId)?.name)} ${r.latest}%</button>`).join('')}</div>`) : '';
    const cards = shown.length ? `<div class="chars">${shown.map(c => {
      const x = s.get(c.id);
      return `<div class="char-card">${avatar(c, 'big')}<strong>${esc(c.name)}</strong>
        <span class="wdl">${x.win}승 ${x.draw}무 ${x.loss}패</span><span class="chip">⏱ 남은 ${x.left}분</span></div>`;
    }).join('')}</div>` : empty('캐릭터를 만들면 통계가 보입니다.');
    const totals = `<div class="totals"><div><b>${data.battles.length}</b><small>대결</small></div><div><b>${sum('issued')}분</b><small>발급</small></div>
      <div><b>${sum('used')}분</b><small>사용</small></div><div><b>${sum('left')}분</b><small>남음</small></div></div>`;
    const progress = decks.length ? `<div class="stack"><h3>단어장 진행도</h3>${decks.map(d => {
      const ds = deckStats(d, data.battles);
      return `<div class="deck-prog"><strong>${esc(d.title)}</strong>${players.map(c => {
        const x = ds.get(c.id);
        return `<div class="prog-row"><div class="row">${who(c)}<span>${x ? `진행 ${x.progress}% · 정답률 ${x.accuracy}%` : '기록 없음'}</span></div>
          <span class="bar" aria-hidden="true"><span style="width:${x ? x.progress : 0}%"></span></span></div>`;
      }).join('')}</div>`;
    }).join('')}</div>` : '';
    const more = `<details class="panel more-stats"><summary>자세한 통계</summary><div class="stack">
      <div class="stack"><h3>전적과 자유시간</h3>${cards}${totals}</div>${progress}
      <div class="stack"><h3>최근 6개월</h3><table><tr><th>월</th><th>대결</th><th>발급</th><th>사용</th></tr>
        ${months.map(m => `<tr><td>${m.month}</td><td>${m.battles}</td><td>${m.issued}분</td><td>${m.used}분</td></tr>`).join('')}</table></div></div></details>`;
    return intro + left + reviewPanel + panel(`<h2>최근 대결</h2>${battleList(data.battles, { limit: 3 })}`) + more;
  },

  decks() {
    return decksView(data, deckState, { esc, byId, who });
  },

  battle() {
    const players = active();
    const decks = activeDecks();
    const needDeck = panel(`<h2>단어장이 필요해요</h2>${empty('시험 볼 단어장을 먼저 등록해 주세요.')}<a class="primary" href="#decks">단어장 등록하기</a>`);
    let form;
    if (players.length < 2) form = needPlayers();
    else if (!decks.length) form = needDeck;
    else {
      const deck = decks.find(d => d.id === battleDraft.deck) || decks[0];
      const day = battleDraft.day ?? nextDay(deck);
      const total = totalFor(deck);
      // 마지막으로 겨룬 두 사람을 다시 고른다. 처음이면 앞의 두 명.
      const last = latestBattle(deck.id);
      let [a, b] = players;
      const pa = players.find(c => c.id === last?.player_a), pb = players.find(c => c.id === last?.player_b);
      if (pa && pb) [a, b] = [pa, pb];
      const two = players.length === 2;
      const options = selected => players.map(c => `<option value="${esc(c.id)}" ${c.id === selected.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
      form = `<form class="panel stack battle-form" id="battleForm" novalidate>
      <h2>대결 결과 기록</h2>
      <label>단어장<select name="deck">${decks.map(d => `<option value="${esc(d.id)}" ${d.id === deck.id ? 'selected' : ''}>${esc(d.title)} (${d.total_units} Day)</option>`).join('')}</select></label>
      <div class="grid2"><label>시작 Day<input name="from" type="number" inputmode="numeric" enterkeyhint="next" min="1" required value="${esc(day)}"></label>
      <label>끝 Day<input name="to" type="number" inputmode="numeric" enterkeyhint="next" min="1" placeholder="하루면 비움"></label></div>
      <div class="grid2"><label>시험 방식<select name="direction">${Object.entries(DIRECTIONS).map(([k, v]) => `<option value="${k}" ${k === 'mixed' ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>문항 수<input name="total" type="number" inputmode="numeric" enterkeyhint="next" min="1" max="500" value="${esc(total)}" required></label></div>
      <div class="scoreboard">${sideHtml('a', a, 'scoreA', 'next', total)}<span class="vs-badge" aria-hidden="true">VS</span>${sideHtml('b', b, 'scoreB', 'done', total)}</div>
      <div class="pickers" id="pickers" ${two ? 'hidden' : ''}><div class="grid2"><label>참가자 1<select name="a">${options(a)}</select></label><label>참가자 2<select name="b">${options(b)}</select></label></div></div>
      ${two ? '<div class="swap-row"><button type="button" class="ghost small" data-swap aria-expanded="false" aria-controls="pickers">참가자 바꾸기</button></div>' : ''}
      ${formMsg}
      <button class="primary">결과 저장</button></form>`;
    }
    return form + panel(`<h2>대결 기록</h2><div id="historyBox">${battleList(data.battles, { removable: true, limit: historyLimit })}</div>`);
  },

  tickets() {
    const s = stats();
    const owners = data.characters.filter(c => !c.hidden || s.get(c.id).left > 0);
    if (pouch.who !== 'all' && !owners.some(c => c.id === pouch.who)) pouch.who = 'all';
    const cards = owners.map(c => {
      const x = s.get(c.id), open = pouch.useFor === c.id;
      const max = Math.min(x.left, MAX_USE);
      return `<li class="pouch-card ${open ? 'open' : ''}">
        <div class="pouch-top">${avatar(c, 'big')}<div class="pouch-main"><strong class="pouch-name">${esc(c.name)}</strong>
          <span class="pouch-left"><b>${x.left}</b>분</span>
          <span class="muted small">받은 ${x.issued}분 / 쓴 ${x.used}분</span></div></div>
        <button type="button" class="primary pouch-use" data-use="${esc(c.id)}" aria-expanded="${open}" ${x.left > 0 ? '' : 'disabled'}>${x.left > 0 ? (open ? '닫기' : '사용하기') : '남은 시간 없음'}</button>
        ${open && x.left > 0 ? `<form class="use-form stack" id="useForm" data-character="${esc(c.id)}" novalidate>
          <label>사용 시간 (분)<input name="minutes" type="number" inputmode="numeric" enterkeyhint="next" min="1" max="${max}" required placeholder="1~${max}"></label>
          <div class="chips" role="group" aria-label="빠른 선택">${[5, 10, 15, 30].map(m =>
            `<button type="button" class="chip-btn" data-minutes="${m}" ${m > max ? 'disabled' : ''}>${m}분</button>`).join('')}</div>
          <label>메모 (선택)<input name="memo" maxlength="80" enterkeyhint="done" placeholder="예: 게임, 영상"></label>
          ${formMsg}
          <button class="primary">사용 확인</button></form>` : ''}</li>`;
    }).join('');
    return panel(`<h2>시간 주머니</h2><p class="muted small">대결에서 이기면 10분이 쌓이고, 쓰면 줄어요.</p>
      ${owners.length ? `<ul class="pouch-list">${cards}</ul>` : empty('캐릭터가 없습니다.')}`)
      + panel(`<h2>주머니 기록</h2>${owners.length > 1 ? `<div class="chips" role="group" aria-label="캐릭터 필터">
        <button type="button" class="chip-btn" data-who="all" aria-pressed="${pouch.who === 'all'}">전체</button>${owners.map(c =>
        `<button type="button" class="chip-btn" data-who="${esc(c.id)}" aria-pressed="${pouch.who === c.id}">${esc(c.name)}</button>`).join('')}</div>` : ''}
        <div id="pouchLog">${pouchLog()}</div>`);
  },

  characters() {
    const c = byId(editing);
    return `<form class="panel stack" id="characterForm">
      <h2>${c ? '캐릭터 수정' : '새 캐릭터'}</h2>
      <label>이름<input name="name" maxlength="20" required value="${esc(c?.name)}"></label>
      <fieldset class="picker"><legend>모습</legend><div class="tiles">${Object.entries(AVATAR_NAMES).map(([k, name]) => `<label class="tile"><input type="radio" name="avatar_key" value="${k}" ${k === (Object.hasOwn(AVATARS, c?.avatar_key) ? c.avatar_key : c ? 'cat' : 'rocket') ? 'checked' : ''}><img src="${avatarSrc(k)}" alt=""><span>${name}</span></label>`).join('')}</div></fieldset>
      <label>색<input name="color" type="color" value="${esc(c?.color || '#56ccf2')}"></label>
      ${formMsg}
      <button class="primary">${c ? '수정 저장' : '만들기'}</button>
      ${c ? '<button type="button" class="ghost" data-edit="">수정 취소</button>' : ''}</form>`
      + panel(`<h2>캐릭터 목록</h2>${data.characters.length ? `<ul class="list">${data.characters.map(x => `<li>${who(x)}<span class="actions">
        <button type="button" class="ghost small" data-edit="${esc(x.id)}">수정</button> <button type="button" class="ghost small" data-hide="${esc(x.id)}">${x.hidden ? '다시 보이기' : '숨기기'}</button></span></li>`).join('')}</ul>` : empty('아직 캐릭터가 없습니다.')}`);
  }
};

const currentName = () => Object.hasOwn(views, location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';

function focusScore() {
  const form = view.querySelector('#battleForm');
  if (form?.elements.from.value) form.elements.scoreA.focus();
}

function render(focus = false) {
  const name = currentName();
  document.querySelectorAll('.vtabs a').forEach(a => a.toggleAttribute('aria-current', false));
  document.querySelector(`.vtabs a[href="#${name}"]`).setAttribute('aria-current', 'page');
  view.innerHTML = views[name]();
  if (focus && name === 'battle') focusScore();
}

function showResult(battle) {
  const players = [battle.player_a, battle.player_b].map(byId);
  const winner = battle.winner && byId(battle.winner);
  const figures = players.map((c, i) => {
    const mine = winner && winner.id === c.id, lost = winner && !mine;
    return `<figure class="${mine ? 'win' : lost ? 'lose' : ''}">${avatar(c, 'big')}${lost ? '<img class="badge" src="/img/result-lose.webp" alt="">' : ''}
      <figcaption>${esc(c.name)}<strong class="num">${i ? battle.score_b : battle.score_a}</strong><span class="chip">${!winner ? '비김' : mine ? '승' : '패'}</span></figcaption></figure>`;
  });
  dialog.innerHTML = `<img class="result-art" src="/img/result-${winner ? 'win' : 'draw'}.webp" alt="">
    <h2 id="resultTitle">${winner ? `${esc(winner.name)} 승리!` : '무승부!'}</h2>
    <div class="versus">${figures[0]}<span class="vs-badge" aria-hidden="true">VS</span>${figures[1]}</div>
    <p><strong>${winner ? '🎟️ 자유시간 10분 티켓 발급!' : '티켓은 발급되지 않아요. 다음에 다시!'}</strong></p>
    ${winner ? '<p class="consol">다음엔 이길 수 있어!</p>' : ''}
    <form method="dialog"><button class="primary">확인</button></form>`;
  dialog.showModal();
}
// 결과를 닫으면 바로 다음 점수를 넣을 수 있게 한다.
dialog.addEventListener('close', () => { if (currentName() === 'battle') focusScore(); });

let toastTimer;
function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 3500);
}

// 오류는 폼에서 시작한 일이면 그 폼의 저장 버튼 근처에, 아니면 위쪽 배너에 한 번만 보여 준다.
function fail(error, form) {
  if (error instanceof api.LoginRequired) {
    tabs.hidden = true;
    view.innerHTML = panel('<h2>로그인이 필요해요</h2><p class="muted">STUDY ORBIT에서 로그인한 뒤 다시 들어와 주세요.</p><a class="primary" href="/">로그인하러 가기</a>');
    return;
  }
  const slot = form?.isConnected && form.querySelector('.form-msg');
  if (slot) {
    slot.textContent = error.message;
    slot.hidden = false;
    const field = error.field && form.elements[error.field];
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      const hidden = field.closest('[hidden]');
      if (hidden) { hidden.hidden = false; form.querySelector('[data-swap]')?.setAttribute('aria-expanded', 'true'); }
      field.focus();
    } else slot.scrollIntoView({ block: 'nearest' });
    return;
  }
  notice.textContent = error.message;
  notice.hidden = false;
  notice.scrollIntoView({ block: 'nearest' });
}

function setBusy(el, on, text) {
  if (!el) return;
  if (on) { el.dataset.label = el.textContent; el.textContent = text; el.disabled = true; }
  else if (el.isConnected) { el.textContent = el.dataset.label ?? el.textContent; el.disabled = false; }
}

let busy = false;
// button: 처리 중 잠글 버튼, form: 오류를 보여 줄 폼.
async function run(task, { button, form, text = '저장 중…' } = {}) {
  if (busy) return;
  busy = true;
  notice.hidden = true;
  form?.querySelector('.form-msg')?.setAttribute('hidden', '');
  view.setAttribute('aria-busy', 'true');
  setBusy(button, true, text);
  try { await task(); } catch (error) { fail(error, form); } finally { setBusy(button, false); busy = false; view.removeAttribute('aria-busy'); }
}
const reload = async () => { data = await api.loadAll(); render(); };

view.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const value = Object.fromEntries(new FormData(form));
  const button = event.submitter || form.querySelector('button.primary');
  run(async () => {
    if (form.id === 'searchForm') {
      deckState.query = value.q.trim();
      if (!deckState.query) throw new FieldError('책 제목을 입력해 주세요.', 'q');
      deckState.results = await api.searchBooks(deckState.query);
      const box = view.querySelector('#searchResults');
      if (box) box.innerHTML = searchResults(deckState.results, esc);
      return;
    }
    if (form.id === 'deckForm') {
      const body = { title: value.title.trim(), total_units: Number(value.total_units) };
      if (!body.title) throw new FieldError('단어장 이름을 입력해 주세요.', 'title');
      if (!Number.isInteger(body.total_units) || body.total_units < 1 || body.total_units > 500) throw new FieldError('전체 Day 수는 1~500 사이로 입력해 주세요.', 'total_units');
      if (deckState.editingDeck) await api.updateDeck(deckState.editingDeck, body);
      else {
        const p = deckState.picked;
        await api.createDeck({ ...body, publisher: (p?.publisher || '').slice(0, 80), isbn: (p?.isbn || '').slice(0, 40),
          thumbnail_url: p?.thumbnail?.startsWith('https://') ? p.thumbnail : null });
      }
      Object.assign(deckState, { editingDeck: null, picked: null, query: '', results: null });
      return reload();
    }
    if (form.id === 'characterForm') {
      const body = { name: value.name.trim(), avatar_key: value.avatar_key, color: value.color.toLowerCase() };
      if (!body.name) throw new FieldError('이름을 입력해 주세요.', 'name');
      if (editing) await api.updateCharacter(editing, body); else await api.createCharacter(body);
      editing = null;
      return reload();
    }
    if (form.id === 'useForm') {
      const cid = form.dataset.character, c = byId(cid), left = stats().get(cid)?.left ?? 0;
      const text = String(value.minutes ?? '').trim();
      const minutes = Number(text);
      if (!/^\d+$/.test(text) || minutes < 1 || minutes > MAX_USE) throw new FieldError(`사용 시간은 1~${MAX_USE}분의 정수로 입력해 주세요.`, 'minutes');
      if (minutes > left) throw new FieldError(`남은 시간(${left}분)보다 많이 쓸 수 없어요.`, 'minutes');
      const memo = String(value.memo ?? '').trim();
      if (memo.length > 80) throw new FieldError('메모는 80자 이내로 입력해 주세요.', 'memo');
      if (!confirm(`${c.name} ${minutes}분을 사용할까요?\n남은 ${left}분 → ${left - minutes}분`)) return;
      const key = `use:${cid}`;
      await api.rpc('use_voca_ticket', { p_request_id: requestId(key), p_character_id: cid, p_minutes: minutes, p_memo: memo, p_used_on: today() });
      delete requestIds[key];
      pouch.useFor = null;
      await reload();
      toast(`${c.name} ${minutes}분 사용 · 남은 ${stats().get(cid).left}분`);
      return;
    }
    const total = Number(value.total);
    if (!Number.isInteger(total) || total < 1 || total > 500) throw new FieldError('문항 수는 1~500 사이로 입력해 주세요.', 'total');
    const deck = data.decks.find(d => d.id === value.deck);
    if (!deck) throw new FieldError('단어장을 선택해 주세요.', 'deck');
    const from = Number(value.from), to = value.to ? Number(value.to) : from;
    if (!Number.isInteger(from) || from < 1 || from > deck.total_units) throw new FieldError(`시작 Day는 1~${deck.total_units} 안에서 입력해 주세요.`, 'from');
    if (!Number.isInteger(to) || to < from || to > deck.total_units) throw new FieldError(`끝 Day는 ${from}~${deck.total_units} 안에서 입력해 주세요.`, 'to');
    if (value.a === value.b) throw new FieldError('서로 다른 참가자를 선택해 주세요.', 'b');
    const score = (key, id) => {
      try { return parseScore(value[key], total); } catch (error) { throw new FieldError(`${byId(id)?.name}: ${error.message}`, key); }
    };
    const scoreA = score('scoreA', value.a), scoreB = score('scoreB', value.b);
    const id = await api.rpc('record_voca_battle', {
      p_request_id: requestId('battle'), p_deck_id: deck.id, p_unit_from: from, p_unit_to: to, p_direction: value.direction, p_total: total,
      p_player_a: value.a, p_player_b: value.b, p_score_a: scoreA, p_score_b: scoreB, p_played_on: today()
    });
    delete requestIds.battle;
    saveTotal(deck.id, total);
    // 다음 대결은 이어지는 Day부터 시작하도록 단어장만 기억한다.
    battleDraft = { deck: deck.id };
    await reload();
    // 입력값이 아니라 서버에 저장된 결과를 보여 준다.
    const saved = data.battles.find(b => b.id === id);
    if (saved) showResult(saved);
  }, { button, form, text: form.id === 'searchForm' ? '검색 중…' : '저장 중…' });
});

view.addEventListener('input', event => {
  const el = event.target, form = el.form;
  if (!form) return;
  el.removeAttribute('aria-invalid');
  form.querySelector('.form-msg')?.setAttribute('hidden', '');
  if (form.id === 'useForm') { delete requestIds[`use:${form.dataset.character}`]; return; }
  if (form.id !== 'battleForm') return;
  // 입력이 바뀌었으니 재시도는 새 요청이다.
  delete requestIds.battle;
  if (el.name === 'total') {
    const n = Number(el.value);
    form.elements.scoreA.max = form.elements.scoreB.max = Number.isInteger(n) && n >= 1 ? Math.min(n, 500) : 500;
  } else if (el.name === 'deck') {
    const deck = data.decks.find(d => d.id === el.value);
    if (!deck) return;
    form.elements.from.value = nextDay(deck);
    form.elements.to.value = '';
    form.elements.total.value = form.elements.scoreA.max = form.elements.scoreB.max = totalFor(deck);
  } else if (el.name === 'a' || el.name === 'b') syncSides(form);
});

view.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { edit, hide, use, cancel, delete: remove } = button.dataset;
  const { pick, start, day, deckEdit, archive } = button.dataset;
  const act = (task, text = '처리 중…') => run(task, { button, text });
  if (button.dataset.reload !== undefined) location.reload();
  else if (button.dataset.swap !== undefined) {
    const box = view.querySelector('#pickers');
    box.hidden = !box.hidden;
    button.setAttribute('aria-expanded', String(!box.hidden));
  }
  else if (button.dataset.more !== undefined) {
    const box = view.querySelector('#historyBox'), before = historyLimit;
    historyLimit += PAGE;
    box.innerHTML = battleList(data.battles, { removable: true, limit: historyLimit });
    box.querySelectorAll('li')[before]?.querySelector('button')?.focus();
  }
  else if (pick !== undefined) {
    deckState.picked = deckState.results[Number(pick)];
    render();
    view.querySelector('#deckForm [name=total_units]').focus();
  }
  else if (start) { battleDraft = { deck: start, day }; location.hash = 'battle'; }
  else if (deckEdit !== undefined) {
    Object.assign(deckState, { editingDeck: deckEdit || null, picked: null });
    render();
    view.querySelector('#deckForm').scrollIntoView();
  }
  else if (archive) act(async () => { await api.updateDeck(archive, { archived: !data.decks.find(d => d.id === archive).archived }); await reload(); });
  else if (edit !== undefined) { editing = edit || null; render(); scrollTo(0, 0); }
  else if (hide) act(async () => { await api.updateCharacter(hide, { hidden: !byId(hide).hidden }); await reload(); });
  else if (use) {
    pouch.useFor = pouch.useFor === use ? null : use;
    render();
    view.querySelector('#useForm [name=minutes]')?.focus();
  }
  else if (button.dataset.minutes) {
    const input = view.querySelector('#useForm [name=minutes]');
    input.value = button.dataset.minutes;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }
  else if (button.dataset.who) { pouch.who = button.dataset.who; pouch.limit = PAGE; render(); }
  else if (button.dataset.pouchMore !== undefined) {
    const before = pouch.limit;
    pouch.limit += PAGE;
    const box = view.querySelector('#pouchLog');
    box.innerHTML = pouchLog();
    box.querySelectorAll('li')[before]?.querySelector('button')?.focus();
  }
  else if (cancel) {
    const u = data.uses.find(x => x.id === cancel);
    if (u && confirm(`${byId(u.character_id)?.name} ${u.minutes}분 사용(${u.used_on})을 취소하고 시간을 돌려놓을까요?\n기록은 '취소됨'으로 남아요.`)) act(async () => { await api.rpc('cancel_voca_ticket_use', { p_use_id: cancel }); await reload(); });
  }
  else if (remove) {
    const b = data.battles.find(x => x.id === remove);
    if (confirm(`${b?.played_on} ${byId(b?.player_a)?.name} ${b?.score_a} : ${b?.score_b} ${byId(b?.player_b)?.name} 대결 기록과 발급된 티켓을 삭제할까요?`)) act(async () => { await api.rpc('delete_voca_battle', { p_battle_id: remove }); await reload(); });
  }
});

addEventListener('hashchange', () => {
  editing = null; deckState.editingDeck = null; historyLimit = PAGE; pouch.useFor = null; pouch.limit = PAGE; notice.hidden = true;
  window.scrollTo(0, 0);
  if (!tabs.hidden) render(true);
});

run(async () => {
  try {
    await api.init();
    data = await api.loadAll();
  } catch (error) {
    if (error instanceof api.LoginRequired) throw error;
    // 같은 문구를 배너에 또 띄우지 않도록 화면에만 보여 준다.
    view.innerHTML = panel(`<h2>불러오지 못했습니다</h2><p class="muted">${esc(error.message)}</p><button type="button" class="primary" data-reload>다시 시도</button>`);
    return;
  }
  tabs.hidden = false;
  render(true);
});
