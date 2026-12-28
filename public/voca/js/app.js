import * as api from './api.js?v=121';
import { AVATARS, DIRECTIONS, parseScore, summarize, monthly, unitLabel, deckStats, reviewDays, ticketSource, ticketDate, kstDate, learnerRecord } from './core.js?v=0.5.2';
import { decksView, searchResults } from './decks.js?v=121';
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
const deckState = { editingDeck: null, picked: null, query: '', results: null, addMode: null };
// 복습 추천이나 단어장에서 "대결"을 눌렀을 때 입력 칸에 미리 채운다.
let battleDraft = {};
let rewardRecipient = null, recipientUnavailable = false, examNotice = "";
const linkedExamIds=new Set();
const activeDecks = () => data.decks.filter(d => !d.archived);
const isPhotoDeck = d => d?.publisher === 'ORBIT 사진 대결 자동 단어장';
const manualDecks = () => activeDecks().filter(d => !isPhotoDeck(d));
const photoLink = '/voca/photo/quick.html#saved';
// Preserve an immutable, owner-scoped pending write across a lost response or
// reload. Confirm the canonical record before letting a second battle start.
let pendingBattle=null;
const pendingKey=()=> 'voca-pending-battle-v1:'+api.ownerId();
function keepPending(value){
 pendingBattle=value;
 try{if(value)sessionStorage.setItem(pendingKey(),JSON.stringify(value));else sessionStorage.removeItem(pendingKey())}catch{}
}
function readPending(){
 try{const v=JSON.parse(sessionStorage.getItem(pendingKey())||'null');if(v?.owner===api.ownerId()&&typeof v?.payload?.p_request_id==='string')pendingBattle=v}catch{}
}
const savedPending=()=>pendingBattle&&data.battles.find(b=>b.id===pendingBattle.savedId||b.request_id===pendingBattle.payload.p_request_id);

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
const today = () => kstDate(Date.now());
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
      <div class="muted small">${esc(b.played_on)} · ${esc(b.deck_title)} ${data.decks.find(d=>d.id===b.deck_id)?.publisher==='ORBIT 사진 대결 자동 단어장'?'':unitLabel(b)} · ${b.total}문항 · ${result}${b.request_id&&linkedExamIds.has(b.request_id)?' · 시험 세트 '+esc(b.request_id.slice(0,8)):''}</div></div>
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

/** The URL is only a hint. Resolve the actual owned set through the existing bank RPC. */
async function restoreExamDraft() {
  const q=new URLSearchParams(location.search), eid=q.get('exam'), did=q.get('deck');
  if(!eid || location.hash!=='#battle')return;
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if(!uuid.test(eid)||!activeDecks().some(d=>d.id===did)){examNotice='등록된 시험 세트를 찾을 수 없습니다. 종이 시험에서 다시 열어 주세요.';return}
  try {
    const bank=await api.rpc('voca_photo_bank',{p_deck:did});
    const e=bank?.exams?.find(x=>x.id===eid&&x.deck===did);
    const deck=activeDecks().find(d=>d.id===did);
    if(!e||!deck||!Number.isInteger(e.from)||!Number.isInteger(e.to)||e.from<1||e.to<e.from||e.to>deck.total_units
       ||!Object.hasOwn(DIRECTIONS,e.kind)||!Array.isArray(e.qs)||e.qs.length<1||e.qs.length>40)
      throw Error('시험 세트 없음');
    linkedExamIds.add(e.id);
    const saved=data.battles.find(b=>b.request_id===e.id);
    if(saved){examNotice='이미 결과를 저장한 시험 세트입니다. 아래 대결 기록에서 확인하세요. 새 대결은 새 시험 세트를 생성하세요.';return}
    battleDraft={deck:did,day:e.from,exam:{id:e.id,deck:did,from:e.from,to:e.to,direction:e.kind,total:e.qs.length}};
  } catch(e) {if(e instanceof api.LoginRequired)throw e;examNotice='시험 세트를 확인하지 못했습니다. 종이 시험에서 다시 열어 주세요.'}
}
function recentDeck() {
  return manualDecks().sort((a,b)=>{
    let date=x=>latestBattle(x.id)?.played_on||'';
    return date(b).localeCompare(date(a)) || String(b.created_at||'').localeCompare(String(a.created_at||''));
  })[0];
}
async function loadRecipient(){
  try{const status=await api.rpc('orbit_reward_status',{});rewardRecipient=status?.recipient_id||null;recipientUnavailable=false}
  catch(e){if(e instanceof api.LoginRequired)throw e;rewardRecipient=null;recipientUnavailable=true}
}

const REWARD_LINK = '/hub-preview/#reward';
const pouch = { who: 'all', limit: PAGE };

// 대결 승리·MASTER 만점 적립과 사용 기록을 하나의 시간순 목록으로 합친다.
function pouchEntries() {
  const key = e => `${e.date} ${e.at}`;
  const win = data.tickets.map(t => {
    const source = ticketSource(t);
    const b = source === 'voca' && data.battles.find(x => x.id === t.battle_id);
    const other = b && byId(b.player_a === t.character_id ? b.player_b : b.player_a);
    return { type: 'earn', source, id: t.id, character_id: t.character_id, minutes: t.minutes, date: ticketDate(t, b?.played_on), at: t.created_at, other: other?.name };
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
    if (e.type === 'earn') return `<li class="log-item"><div><strong class="plus">${name}+${e.minutes}분</strong>
      <div class="muted small">${e.source === 'master' ? 'MASTER · 아빠 만점' : 'VOCA · 대결 승리'} · ${esc(e.date)}${e.other ? ` · vs ${esc(e.other)}` : ''}</div></div></li>`;
    return `<li class="log-item ${e.canceled ? 'canceled' : ''}"><div><strong class="minus">${name}−${e.minutes}분</strong>${e.canceled ? ' <span class="chip off">취소됨</span>' : ''}
      <div class="muted small">사용 · ${esc(e.date)}${e.memo ? ` · ${esc(e.memo)}` : ''}</div></div>
      </li>`;
  }).join('')}</ul>${all.length > pouch.limit ? `<button type="button" class="ghost more" data-pouch-more>더 보기 (${all.length - pouch.limit}개 남음)</button>` : ''}`;
}

const views = {
  dashboard() {
    const players = active(), s = stats(), decks = manualDecks();
    const shown = data.characters.filter(c => !c.hidden || s.get(c.id).win + s.get(c.id).draw + s.get(c.id).loss);
    const owners = data.characters.filter(c => !c.hidden || s.get(c.id).left > 0);
    const months = monthly(data.battles, data.tickets, data.uses, today());
    const sum = key => data.characters.reduce((n, c) => n + s.get(c.id)[key], 0);
    const recent=recentDeck(), selected=byId(rewardRecipient);
    const personal=selected&&!selected.hidden?learnerRecord(data.battles,selected.id):null;
    const recordPanel=panel(`<h2>기준 학습자 전적</h2>${personal?`<div class="who">${who(selected)}</div><div class="learner-stats"><div><strong>${personal.win}승 ${personal.draw}무 ${personal.loss}패</strong><small>전체 대결</small></div><div><strong>${personal.current}회</strong><small>현재 연승</small></div><div><strong>${personal.best}회</strong><small>최고 연승</small></div></div><p class="muted small">무승부·패배 시 연승이 끊깁니다.</p>`:`<p class="muted">${recipientUnavailable?'기준 학습자 조회 불가':'아직 기준 학습자를 지정하지 않았어요.'}</p>`}<a class="ghost" href="${REWARD_LINK}">통합 보상함에서 학습자 지정 ↗</a>`);
    const cta = '<a class="primary big-cta" href="#battle">대결 시작</a>';
    const intro = players.length < 2 || !recent ? panel(`<h2>같이 외우고, 겨뤄 보자</h2>
      <ol class="rules"><li>같은 시험지를 풀고 맞은 개수를 입력해요.</li><li>이긴 사람은 통합 보상함에 자유시간 10분 적립!</li><li>무승부와 진 사람은 티켓이 없어요.</li></ol>${cta}`)
      : panel(`<h2>오늘의 단어 대결</h2><p class="muted small">최근 단어장 · ${esc(recent?.title)}</p><a class="primary big-cta" href="#battle">대결 시작</a>
      <p class="muted small">사진 찍기 → 시험지 만들기 → 출력 → 대결</p><button type="button" class="ghost" data-start="${esc(recent.id)}">결과 직접 입력</button><a class="ghost" href="#decks">저장 단어 복습 · 단어장</a>`);
    const left = owners.length ? panel(`<h2>남은 통합 자유시간</h2><p class="muted small">VOCA·MASTER 적립을 합산해요.</p><ul class="list">${owners.map(c =>
      `<li>${who(c)}<span class="chip">⏱ ${s.get(c.id).left}분</span></li>`).join('')}</ul><a class="ghost" href="${REWARD_LINK}">통합 보상함 · 시간 사용 ↗</a>`) : '';
    const ids = personal ? [selected.id] : players.map(c => c.id);
    const review = decks.flatMap(d => reviewDays(d, data.battles, ids).map(r => ({ ...r, deck: d })))
      .sort((a, b) => a.latest - b.latest || a.day - b.day).slice(0, 3);
    const reviewPanel = review.length ? panel(`<h2>단일 Day 복습 추천</h2><div class="actions col">${review.map(r =>
      `<button type="button" class="ghost review" data-start="${esc(r.deck.id)}" data-day="${r.day}">Day ${r.day} · ${esc(r.deck.title)} · ${esc(byId(r.characterId)?.name)} ${r.latest}%</button>`).join('')}</div>`) : '';
    const cards = shown.length ? `<div class="chars">${shown.map(c => {
      const x = s.get(c.id);
      return `<div class="char-card">${avatar(c, 'big')}<strong>${esc(c.name)}</strong>
        <span class="wdl">${x.win}승 ${x.draw}무 ${x.loss}패</span><span class="chip">⏱ 남은 ${x.left}분</span></div>`;
    }).join('')}</div>` : empty('캐릭터를 만들면 통계가 보입니다.');
    const totals = `<div class="totals"><div><b>${data.battles.length}</b><small>대결</small></div><div><b>${sum('issued')}분</b><small>통합 적립</small></div>
      <div><b>${sum('used')}분</b><small>사용</small></div><div><b>${sum('left')}분</b><small>남음</small></div></div>`;
    const photoCount=data.battles.filter(b=>isPhotoDeck(data.decks.find(d=>d.id===b.deck_id))).length;
    const progress = decks.length ? `<div class="stack"><h3>단어장 진행도</h3>${decks.map(d => {
      const ds = deckStats(d, data.battles);
      return `<div class="deck-prog"><strong>${esc(d.title)}</strong>${players.map(c => {
        const x = ds.get(c.id);
        return `<div class="prog-row"><div class="row">${who(c)}<span>${x ? `응시 범위 ${x.progress}% · 전체 정답률 ${x.accuracy}%` : '기록 없음'}</span></div>
          <span class="bar" aria-hidden="true"><span style="width:${x ? x.progress : 0}%"></span></span></div>`;
      }).join('')}</div>`;
    }).join('')}</div>` : '';
    const more = `<details class="panel more-stats"><summary>자세한 통계</summary><div class="stack">
      <div class="stack"><h3>대결 전적·통합 자유시간</h3>${cards}${totals}</div>${photoCount?'<p class="muted small">사진 시험 대결 '+photoCount+'회 · 자동 저장 단어장에서 복습합니다.</p>':''}${progress}
      <div class="stack"><h3>최근 6개월</h3><table><tr><th>월</th><th>대결</th><th>통합 적립</th><th>사용</th></tr>
        ${months.map(m => `<tr><td>${m.month}</td><td>${m.battles}</td><td>${m.issued}분</td><td>${m.used}분</td></tr>`).join('')}</table></div></div></details>`;
    return (pendingBattle?panel('<h2>저장 확인이 필요한 결과</h2><a class="primary" href="#battle">저장 결과 확인</a>'):'') + intro + recordPanel + left + reviewPanel + panel(`<h2>최근 대결</h2>${battleList(data.battles, { limit: 3 })}`) + more;
  },

  decks() {
    return decksView(data, deckState, { esc, byId, who });
  },

  battle() {
    const players = active();
    const decks = battleDraft.exam ? activeDecks() : manualDecks();
    if(pendingBattle)return pendingBattleView()+panel(`<h2>대결 기록</h2><div id="historyBox">${battleList(data.battles,{removable:false,limit:historyLimit})}</div>`);
    const needDeck = panel(`<h2>단어장이 필요해요</h2>${empty('일반 결과 입력은 등록한 단어장이 필요해요. 사진 시험은 저장된 시험에서 결과를 기록하세요.')}<a class="ghost" href="${photoLink}">저장된 사진 시험 ↗</a><a class="primary" href="#decks">단어장 등록하기</a>`);
    let form;
    if(!battleDraft.exam&&!battleDraft.manual&&!examNotice){
      form=panel(`<h2>대결 시작</h2><p class="muted">사진을 찍고, 단어를 확인한 뒤 같은 시험지 두 장을 출력하세요.</p>
        <a id="photoPrepare" class="primary big-cta" href="/voca/photo/quick.html">📷 사진 찍고 시험지 만들기</a>
        <button type="button" class="ghost small" data-manual>결과 직접 입력</button>${activeDecks().some(isPhotoDeck)?'<a class="ghost" href="'+photoLink+'">저장된 사진 시험 다시 열기</a>':''}<a class="ghost" href="/voca/review.html">저장 단어 복습 ↗</a>${players.length<2?'<a href="#characters">대결 참가자 등록 ↗</a>':''}`);
    }
    else if (players.length < 2) form = needPlayers();
    else if (!decks.length) form = needDeck;
    else {
      const deck = decks.find(d => d.id === battleDraft.deck) || decks[0];
      const exam = battleDraft.exam;
      const day = battleDraft.day ?? nextDay(deck);
      const total = exam?.total ?? totalFor(deck);
      // 마지막으로 겨룬 두 사람을 다시 고른다. 처음이면 앞의 두 명.
      const last = latestBattle(deck.id);
      let [a, b] = players;
      const pa = players.find(c => c.id === last?.player_a), pb = players.find(c => c.id === last?.player_b);
      if (pa && pb) [a, b] = [pa, pb];
      const two = players.length === 2;
      const options = selected => players.map(c => `<option value="${esc(c.id)}" ${c.id === selected.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
      form = `<form class="panel stack battle-form" id="battleForm" novalidate>
      <h2>대결 결과 기록</h2>
      ${exam?`<div class="panel light"><strong>저장된 시험 세트</strong><p class="small">${deck.publisher==='ORBIT 사진 대결 자동 단어장'?'사진 시험':`Day ${exam.from}–${exam.to}`} · ${esc(DIRECTIONS[exam.direction])} · ${exam.total}문항</p><p class="muted small">세트 ${esc(exam.id.slice(0,8))} · 동일 세트 결과는 한 번만 기록됩니다.</p>${isPhotoDeck(deck)?'':'<button type="button" class="ghost small" data-manual>결과 직접 입력으로 전환</button>'}</div>`:''}
      <div class="stack" ${exam?'hidden':''}><label>단어장<select name="deck" ${exam?'disabled':''}>${decks.map(d => `<option value="${esc(d.id)}" ${d.id === deck.id ? 'selected' : ''}>${esc(d.title)} (${d.total_units} Day)</option>`).join('')}</select></label>
      <div class="grid2"><label>시작 Day<input name="from" type="number" inputmode="numeric" enterkeyhint="next" min="1" required ${exam?'readonly':''} value="${esc(day)}"></label>
      <label>끝 Day<input name="to" type="number" inputmode="numeric" enterkeyhint="next" min="1" placeholder="하루면 비움" ${exam?`readonly value="${exam.to}"`:''}></label></div>
      <div class="grid2"><label>시험 방식<select name="direction" ${exam?'disabled':''}>${Object.entries(DIRECTIONS).map(([k, v]) => `<option value="${k}" ${k === (exam?.direction||'mixed') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>문항 수<input name="total" type="number" inputmode="numeric" enterkeyhint="next" min="1" max="500" value="${esc(total)}" ${exam?'readonly':''} required></label></div></div>
      <div class="scoreboard">${sideHtml('a', a, 'scoreA', 'next', total)}<span class="vs-badge" aria-hidden="true">VS</span>${sideHtml('b', b, 'scoreB', 'done', total)}</div>
      <div class="pickers" id="pickers" ${two ? 'hidden' : ''}><div class="grid2"><label>참가자 1<select name="a">${options(a)}</select></label><label>참가자 2<select name="b">${options(b)}</select></label></div></div>
      ${two ? '<div class="swap-row"><button type="button" class="ghost small" data-swap aria-expanded="false" aria-controls="pickers">참가자 바꾸기</button></div>' : ''}
      ${formMsg}
      <button class="primary">결과 저장</button></form>`;
    }
    return (examNotice?panel(`<p role="status">${esc(examNotice)}</p><button type="button" class="ghost" data-manual>일반 결과 기록</button>`):'') + (examNotice?'':form) + panel(`<h2>대결 기록</h2><div id="historyBox">${battleList(data.battles, { removable: true, limit: historyLimit })}</div>`);
  },

  tickets() {
    const s = stats();
    const owners = data.characters.filter(c => !c.hidden || s.get(c.id).left > 0);
    if (pouch.who !== 'all' && !owners.some(c => c.id === pouch.who)) pouch.who = 'all';
    const cards = owners.map(c => {
      const x = s.get(c.id);
      return `<li class="pouch-card">
        <div class="pouch-top">${avatar(c, 'big')}<div class="pouch-main"><strong class="pouch-name">${esc(c.name)}</strong>
          <span class="pouch-left"><b>${x.left}</b>분</span>
          <span class="muted small">받은 ${x.issued}분 / 쓴 ${x.used}분</span></div></div>
        </li>`;
    }).join('');
    return panel(`<h2>통합 시간 주머니</h2><p class="muted small">VOCA 대결 승리와 MASTER 아빠 만점 보상은 같은 자유시간으로 합산됩니다. 시간 사용과 취소는 통합 보상함에서만 할 수 있어요.</p>
      ${owners.length ? `<ul class="pouch-list">${cards}</ul>` : empty('캐릭터가 없습니다.')}
      <a class="primary pouch-use" href="${REWARD_LINK}">통합 보상함 · 시간 사용 ↗</a>`)
      + panel(`<h2>시간 적립·사용 기록</h2>${owners.length > 1 ? `<div class="chips" role="group" aria-label="캐릭터 필터">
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
    <p><strong>${winner ? '🎟️ 통합 보상함에 자유시간 10분 적립!' : '자유시간은 적립되지 않아요. 다음에 다시!'}</strong></p>
    ${winner ? '<p class="consol">다음엔 이길 수 있어!</p>' : ''}
    <form method="dialog"><button class="primary">확인</button></form>`;
  dialog.showModal();
}
// 결과를 닫으면 바로 다음 점수를 넣을 수 있게 한다.
dialog.addEventListener('close', () => { if(currentName() === 'battle'){if(view.querySelector('#battleForm'))focusScore();else view.querySelector('#photoPrepare,[data-retry-pending], [data-manual]')?.focus();} });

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
const reload = async () => { data = await api.loadAll(); await loadRecipient(); render(); };
function pendingBattleView(){
 const p=pendingBattle.payload;
 return panel(`<h2>대결 결과 저장 확인</h2><p><strong>${esc(byId(p.p_player_a)?.name)} ${p.p_score_a} : ${p.p_score_b} ${esc(byId(p.p_player_b)?.name)}</strong> · ${p.p_total}문항</p>
 <p class="muted">${pendingBattle.savedId?'저장 요청은 완료됐습니다. 기록을 다시 불러와 확인해 주세요.':'통신이 끊겨 저장 여부를 확인하지 못했어요. 같은 결과를 안전하게 다시 확인하세요.'} 새 대결을 기록하기 전에 확인을 마쳐 주세요.</p><button type="button" class="primary" data-retry-pending>같은 결과 확인</button>`);
}
function finishSavedBattle(saved){
 const p=pendingBattle.payload;
 keepPending(null);
 if(p.p_request_id===battleDraft.exam?.id||new URLSearchParams(location.search).has('exam'))history.replaceState(null,'',location.pathname+'#battle');
 saveTotal(p.p_deck_id,p.p_total);
 battleDraft={deck:p.p_deck_id};examNotice='';render();
 if(saved&&saved.score_a===p.p_score_a&&saved.score_b===p.p_score_b&&saved.player_a===p.p_player_a&&saved.player_b===p.p_player_b&&saved.total===p.p_total&&saved.deck_id===p.p_deck_id&&saved.unit_from===p.p_unit_from&&saved.unit_to===p.p_unit_to)showResult(saved);
 else toast('이미 저장된 결과가 있습니다. 대결 기록을 확인하세요.');
}
async function settlePending(){
 if(!pendingBattle)return;
 if(!pendingBattle.savedId){
  try{
   const id=await api.rpc('record_voca_battle',pendingBattle.payload);
   if(typeof id!=='string'||!id)throw Error('저장 응답 확인 실패');
   keepPending({...pendingBattle,savedId:id});
  }catch(error){
   if(error instanceof api.LoginRequired)throw error;
   // Definitive client/DB validation rejection can be edited. Lost response,
   // 5xx, conflicts, timeouts and rate limits stay immutable for safe retry.
   if(error.status>=400&&error.status<500&&![408,409,429].includes(error.status)){
    const p=pendingBattle.payload;keepPending(null);
    if(!view.querySelector('#battleForm')){battleDraft={deck:p.p_deck_id,day:p.p_unit_from,manual:true};if(isPhotoDeck(data.decks.find(d=>d.id===p.p_deck_id))){battleDraft={};examNotice='저장 요청이 거부됐어요. 사진 시험에서 결과를 다시 확인해 주세요.';}render();}
    throw error;
   }
   render();view.querySelector('[data-retry-pending]')?.focus();toast('저장 여부를 확인하지 못했습니다. 같은 결과를 확인해 주세요.');return;
  }
 }
 try{
  data=await api.loadAll();await loadRecipient();
 }catch(error){
  if(error instanceof api.LoginRequired)throw error;
  render();view.querySelector('[data-retry-pending]')?.focus();toast('저장은 완료됐지만 기록을 불러오지 못했습니다. 다시 확인해 주세요.');return;
 }
 const saved=savedPending();
 if(saved)finishSavedBattle(saved);
 else{render();view.querySelector('[data-retry-pending]')?.focus();toast('기록이 아직 보이지 않아요. 같은 결과 확인을 눌러 주세요.');}
}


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
      Object.assign(deckState, { editingDeck: null, picked: null, query: '', results: null, addMode:null });
      return reload();
    }
    if (form.id === 'characterForm') {
      const body = { name: value.name.trim(), avatar_key: value.avatar_key, color: value.color.toLowerCase() };
      if (!body.name) throw new FieldError('이름을 입력해 주세요.', 'name');
      if (editing) await api.updateCharacter(editing, body); else await api.createCharacter(body);
      editing = null;
      return reload();
    }
    const exam = battleDraft.exam;
    const total = exam?.total ?? Number(value.total);
    if (!Number.isInteger(total) || total < 1 || total > 500) throw new FieldError('문항 수는 1~500 사이로 입력해 주세요.', 'total');
    const deck = data.decks.find(d => d.id === (exam?.deck ?? value.deck));
    if (!deck) throw new FieldError('단어장을 선택해 주세요.', 'deck');
    const from = exam?.from ?? Number(value.from), to = exam?.to ?? (value.to ? Number(value.to) : from);
    if (!Number.isInteger(from) || from < 1 || from > deck.total_units) throw new FieldError(`시작 Day는 1~${deck.total_units} 안에서 입력해 주세요.`, 'from');
    if (!Number.isInteger(to) || to < from || to > deck.total_units) throw new FieldError(`끝 Day는 ${from}~${deck.total_units} 안에서 입력해 주세요.`, 'to');
    if (value.a === value.b) throw new FieldError('서로 다른 참가자를 선택해 주세요.', 'b');
    const score = (key, id) => {
      try { return parseScore(value[key], total); } catch (error) { throw new FieldError(`${byId(id)?.name}: ${error.message}`, key); }
    };
    const scoreA = score('scoreA', value.a), scoreB = score('scoreB', value.b);
    if(pendingBattle)throw Error('먼저 이전 결과의 저장 여부를 확인해 주세요.');
    if(!exam&&isPhotoDeck(deck))throw new FieldError('사진 시험은 저장된 시험 세트에서 결과를 기록해 주세요.', 'deck');
    if(!active().some(c=>c.id===value.a)||!active().some(c=>c.id===value.b))throw Error('서로 다른 참가자를 선택해 주세요.');
    const payload={
      p_request_id: exam?.id ?? crypto.randomUUID(), p_deck_id: deck.id, p_unit_from: from, p_unit_to: to, p_direction: exam?.direction ?? value.direction, p_total: total,
      p_player_a: value.a, p_player_b: value.b, p_score_a: scoreA, p_score_b: scoreB, p_played_on: today()
    };
    keepPending({owner:api.ownerId(),payload,savedId:null});
    await settlePending();
  }, { button, form, text: form.id === 'searchForm' ? '검색 중…' : '저장 중…' });
});

view.addEventListener('input', event => {
  const el = event.target, form = el.form;

  if (!form) return;
  el.removeAttribute('aria-invalid');
  form.querySelector('.form-msg')?.setAttribute('hidden', '');
  if (form.id !== 'battleForm') return;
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
  const { edit, hide, delete: remove } = button.dataset;
  const { pick, start, day, deckEdit, archive } = button.dataset;
  const act = (task, text = '처리 중…') => run(task, { button, text });
  if(button.dataset.retryPending!==undefined){act(settlePending,'확인 중…');}
  else if(button.dataset.manual!==undefined){battleDraft={deck:battleDraft.deck,manual:true};examNotice='';history.replaceState(null,'',location.pathname+'#battle');render();}
  else if (button.dataset.reload !== undefined) location.reload();
  else if (button.dataset.swap !== undefined) {
    const box = view.querySelector('#pickers');
    box.hidden = !box.hidden;
    button.setAttribute('aria-expanded', String(!box.hidden));
  }
  else if (button.dataset.more !== undefined) {
    const box = view.querySelector('#historyBox'), before = historyLimit;
    historyLimit += PAGE;
    box.innerHTML = battleList(data.battles, { removable: !pendingBattle, limit: historyLimit });
    box.querySelectorAll('li')[before]?.querySelector('button')?.focus();
  }
  else if(button.dataset.addDeck!==undefined){
    const mode=button.dataset.addDeck;
    if(mode!=='close'&&mode===deckState.addMode)return;
    if(mode==='close'){
      Object.assign(deckState,{editingDeck:null,picked:null,addMode:null,query:'',results:null});render();view.querySelector('.deck-add-toggle')?.focus();
    }else{
      Object.assign(deckState,{editingDeck:null,picked:null,addMode:mode});render();
      view.querySelector(mode==='search'?'#searchForm [name=q]':'#deckForm [name=title]')?.focus();
    }
  }
  else if (pick !== undefined) {
    deckState.picked = deckState.results[Number(pick)];
    deckState.addMode='manual';
    render();
    view.querySelector('#deckForm [name=total_units]').focus();
  }
  else if (start&&!pendingBattle&&!isPhotoDeck(data.decks.find(d=>d.id===start))) { battleDraft = { deck: start, day, manual:true }; examNotice=''; history.replaceState(null,'',location.pathname+location.hash); location.hash = 'battle'; }
  else if (deckEdit !== undefined) {
    Object.assign(deckState, { editingDeck: deckEdit || null, picked: null, addMode:deckEdit?'manual':null });
    render();
    view.querySelector('#deckForm')?.scrollIntoView();
  }
  else if (archive) act(async () => { await api.updateDeck(archive, { archived: !data.decks.find(d => d.id === archive).archived }); await reload(); });
  else if (edit !== undefined) { editing = edit || null; render(); scrollTo(0, 0); }
  else if (hide) act(async () => { await api.updateCharacter(hide, { hidden: !byId(hide).hidden }); await reload(); });
  else if (button.dataset.who) { pouch.who = button.dataset.who; pouch.limit = PAGE; render(); }
  else if (button.dataset.pouchMore !== undefined) {
    const before = pouch.limit;
    pouch.limit += PAGE;
    const box = view.querySelector('#pouchLog');
    box.innerHTML = pouchLog();
    const next=box.querySelectorAll('li')[before];
    if(next){next.tabIndex=-1;next.focus();}
  }
  else if (remove) {
    const b = data.battles.find(x => x.id === remove);
    if (confirm(`${b?.played_on} ${byId(b?.player_a)?.name} ${b?.score_a} : ${b?.score_b} ${byId(b?.player_b)?.name} 대결 기록과 해당 대결로 적립된 시간만 삭제할까요?`)) act(async () => { await api.rpc('delete_voca_battle', { p_battle_id: remove }); await reload(); });
  }
});

// 보상함에서 시간을 쓴 뒤 브라우저 뒤로 가기로 돌아오면 서버의 최신 잔액을 다시 읽는다.
addEventListener('pageshow', e => { if (e.persisted && !tabs.hidden) run(reload); });

addEventListener('hashchange', () => {
  editing = null; Object.assign(deckState,{editingDeck:null,picked:null,addMode:null,query:'',results:null}); if(currentName()!=='battle'){battleDraft={};examNotice='';history.replaceState(null,'',location.pathname+location.hash);} historyLimit = PAGE; pouch.limit = PAGE; notice.hidden = true;
  window.scrollTo(0, 0);
  if (!tabs.hidden) render(true);
});

run(async () => {
  try {
    await api.init();
    readPending();data = await api.loadAll();
    if(savedPending()){keepPending(null);toast('이전 대결 결과가 저장되었습니다. 기록에서 확인하세요.');}
    await Promise.all([loadRecipient(),restoreExamDraft()]);
  } catch (error) {
    if (error instanceof api.LoginRequired) throw error;
    // 같은 문구를 배너에 또 띄우지 않도록 화면에만 보여 준다.
    view.innerHTML = panel(`<h2>불러오지 못했습니다</h2><p class="muted">${esc(error.message)}</p><button type="button" class="primary" data-reload>다시 시도</button>`);
    return;
  }
  tabs.hidden = false;
  render(true);
});
