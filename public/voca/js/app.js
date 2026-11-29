import * as api from './api.js';
import { AVATARS, DIRECTIONS, parseScore, summarize, monthly, unitLabel, deckStats } from './core.js';
import { decksView, searchResults } from './decks.js';
import { showIntro } from './intro.js';

// 인트로는 데이터 불러오기를 기다리지 않고 바로 띄운다.
showIntro();

const AVATAR_NAMES = { rocket: '로켓', cat: '고양이', fox: '여우', panda: '판다', alien: '외계인', owl: '부엉이' };
const avatarSrc = key => `/img/avatars/${Object.hasOwn(AVATARS, key) ? key : 'cat'}.webp`;

const view = document.querySelector('#view');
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

const esc = v => String(v ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const byId = id => data.characters.find(c => c.id === id);
const active = () => data.characters.filter(c => !c.hidden);
const stats = () => summarize(data.characters, data.battles, data.tickets, data.uses);
const avatar = (c, size = '') => `<span class="avatar ${size}" style="background:${esc(c?.color)}" aria-hidden="true"><img src="${avatarSrc(c?.avatar_key)}" alt="" loading="lazy"></span>`;
const who = c => `<span class="who">${avatar(c)}<strong>${esc(c?.name)}</strong></span>`;
const panel = body => `<section class="panel light stack">${body}</section>`;
const empty = text => `<p class="muted">${text}</p>`;
const needPlayers = () => panel(`<h2>캐릭터가 두 명 필요해요</h2>${empty('함께 시험 볼 사람의 캐릭터를 만들어 주세요.')}<a class="primary" href="#characters">캐릭터 만들기</a>`);

function battleList(battles, removable) {
  if (!battles.length) return empty('아직 대결 기록이 없습니다.');
  return `<ul class="list">${battles.map(b => {
    const a = byId(b.player_a), c = byId(b.player_b);
    const result = b.winner ? `🏆 ${esc(byId(b.winner)?.name)}` : '🤝 무승부';
    return `<li><div><strong>${esc(a?.name)} ${b.score_a} : ${b.score_b} ${esc(c?.name)}</strong>
      <div class="muted small">${esc(b.played_on)} · ${esc(b.deck_title)} ${unitLabel(b)} · ${b.total}문항 · ${result}</div></div>
      ${removable ? `<button class="ghost small" data-delete="${esc(b.id)}">삭제</button>` : ''}</li>`;
  }).join('')}</ul>`;
}

const views = {
  dashboard() {
    const players = active(), s = stats(), decks = activeDecks();
    const shown = data.characters.filter(c => !c.hidden || s.get(c.id).win + s.get(c.id).draw + s.get(c.id).loss);
    const months = monthly(data.battles, data.tickets, data.uses, today());
    const sum = key => data.characters.reduce((n, c) => n + s.get(c.id)[key], 0);
    const cta = players.length < 2 ? '<a class="primary big-cta" href="#characters">캐릭터 만들기</a>'
      : !decks.length ? '<a class="primary big-cta" href="#decks">단어장 등록하기</a>'
      : '<a class="primary big-cta" href="#battle">⚔️ 대결 시작</a>';
    const intro = players.length < 2 || !decks.length ? panel(`<h2>같이 외우고, 겨뤄 보자</h2>
      <ol class="rules"><li>같은 시험지를 풀고 맞은 개수를 입력해요.</li><li>이긴 사람은 자유시간 10분 티켓!</li><li>무승부와 진 사람은 티켓이 없어요.</li></ol>${cta}`)
      : `<section class="panel stack">${cta}</section>`;
    const cards = shown.length ? `<div class="chars">${shown.map(c => {
      const x = s.get(c.id);
      return `<div class="char-card">${avatar(c, 'big')}<strong>${esc(c.name)}</strong>
        <span class="wdl">${x.win}승 ${x.draw}무 ${x.loss}패</span><span class="left">⏱ 남은 ${x.left}분</span></div>`;
    }).join('')}</div>` : empty('캐릭터를 만들면 통계가 보입니다.');
    const totals = `<div class="totals"><div><b>${data.battles.length}</b><small>대결</small></div><div><b>${sum('issued')}분</b><small>발급</small></div>
      <div><b>${sum('used')}분</b><small>사용</small></div><div><b>${sum('left')}분</b><small>남음</small></div></div>`;
    const progress = decks.length ? panel(`<h2>단어장 진행도</h2>${decks.map(d => {
      const ds = deckStats(d, data.battles);
      return `<div class="deck-prog"><strong>${esc(d.title)}</strong>${players.map(c => {
        const x = ds.get(c.id);
        return `<div class="prog-row"><div class="row">${who(c)}<span>${x ? `진행 ${x.progress}% · 정답률 ${x.accuracy}%` : '기록 없음'}</span></div>
          <span class="bar" aria-hidden="true"><span style="width:${x ? x.progress : 0}%"></span></span></div>`;
      }).join('')}</div>`;
    }).join('')}`) : '';
    return intro + panel(`<h2>전적과 자유시간</h2>${cards}${totals}`) + progress
      + panel(`<h2>최근 6개월</h2><table><tr><th>월</th><th>대결</th><th>발급</th><th>사용</th></tr>
        ${months.map(m => `<tr><td>${m.month}</td><td>${m.battles}</td><td>${m.issued}분</td><td>${m.used}분</td></tr>`).join('')}</table>`)
      + panel(`<h2>최근 대결</h2>${battleList(data.battles.slice(0, 5), false)}`);
  },

  decks() {
    return decksView(data, deckState, { esc, byId, who });
  },

  battle() {
    const players = active();
    const options = selected => players.map((c, i) => `<option value="${esc(c.id)}" ${i === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    const decks = activeDecks();
    const needDeck = panel(`<h2>단어장이 필요해요</h2>${empty('시험 볼 단어장을 먼저 등록해 주세요.')}<a class="primary" href="#decks">단어장 등록하기</a>`);
    const form = players.length < 2 ? needPlayers() : !decks.length ? needDeck : `<form class="panel light stack" id="battleForm">
      <h2>대결 결과 기록</h2>
      <label>단어장<select name="deck">${decks.map(d => `<option value="${esc(d.id)}" ${d.id === battleDraft.deck ? 'selected' : ''}>${esc(d.title)} (${d.total_units} Day)</option>`).join('')}</select></label>
      <div class="grid2"><label>시작 Day<input name="from" type="number" inputmode="numeric" min="1" required value="${esc(battleDraft.day)}"></label>
      <label>끝 Day<input name="to" type="number" inputmode="numeric" min="1" value="${esc(battleDraft.day)}" placeholder="하루면 비움"></label></div>
      <div class="grid2"><label>시험 방식<select name="direction">${Object.entries(DIRECTIONS).map(([k, v]) => `<option value="${k}" ${k === 'mixed' ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>문항 수<input name="total" type="number" inputmode="numeric" min="1" max="500" value="20" required></label></div>
      <div class="grid2"><label>참가자 1<select name="a">${options(0)}</select></label><label>참가자 2<select name="b">${options(1)}</select></label></div>
      <div class="grid2"><label>참가자 1 맞은 개수<input name="scoreA" type="number" inputmode="numeric" min="0" required></label>
      <label>참가자 2 맞은 개수<input name="scoreB" type="number" inputmode="numeric" min="0" required></label></div>
      <button class="primary">결과 저장</button></form>`;
    return form + panel(`<h2>대결 기록</h2>${battleList(data.battles, true)}`);
  },

  tickets() {
    const s = stats();
    const owners = data.characters.filter(c => !c.hidden || s.get(c.id).left > 0);
    return panel(`<h2>남은 자유시간</h2>${owners.length ? `<ul class="list">${owners.map(c => `<li>${who(c)}
        <span><strong>${s.get(c.id).left}분</strong> <button class="primary small" data-use="${esc(c.id)}" ${s.get(c.id).left < 10 ? 'disabled' : ''}>10분 사용</button></span></li>`).join('')}</ul>` : empty('캐릭터가 없습니다.')}`)
      + panel(`<h2>사용 내역</h2>${data.uses.length ? `<ul class="list">${data.uses.map(u => `<li><div><strong>${esc(byId(u.character_id)?.name)} · ${u.minutes}분</strong><div class="muted small">${esc(u.used_on)}</div></div>
        <button class="ghost small" data-cancel="${esc(u.id)}">사용 취소</button></li>`).join('')}</ul>` : empty('아직 사용한 티켓이 없습니다.')}`);
  },

  characters() {
    const c = byId(editing);
    return `<form class="panel light stack" id="characterForm">
      <h2>${c ? '캐릭터 수정' : '새 캐릭터'}</h2>
      <label>이름<input name="name" maxlength="20" required value="${esc(c?.name)}"></label>
      <fieldset class="picker"><legend>모습</legend><div class="tiles">${Object.entries(AVATAR_NAMES).map(([k, name]) => `<label class="tile"><input type="radio" name="avatar_key" value="${k}" ${k === (Object.hasOwn(AVATARS, c?.avatar_key) ? c.avatar_key : c ? 'cat' : 'rocket') ? 'checked' : ''}><img src="${avatarSrc(k)}" alt=""><span>${name}</span></label>`).join('')}</div></fieldset>
      <label>색<input name="color" type="color" value="${esc(c?.color || '#56ccf2')}"></label>
      <button class="primary">${c ? '수정 저장' : '만들기'}</button>
      ${c ? '<button type="button" class="ghost" data-edit="">수정 취소</button>' : ''}</form>`
      + panel(`<h2>캐릭터 목록</h2>${data.characters.length ? `<ul class="list">${data.characters.map(x => `<li>${who(x)}<span>
        <button class="ghost small" data-edit="${esc(x.id)}">수정</button> <button class="ghost small" data-hide="${esc(x.id)}">${x.hidden ? '다시 보이기' : '숨기기'}</button></span></li>`).join('')}</ul>` : empty('아직 캐릭터가 없습니다.')}`);
  }
};

function render() {
  const name = Object.hasOwn(views, location.hash.slice(1)) ? location.hash.slice(1) : 'dashboard';
  document.querySelectorAll('.vtabs a').forEach(a => a.toggleAttribute('aria-current', false));
  document.querySelector(`.vtabs a[href="#${name}"]`).setAttribute('aria-current', 'page');
  view.innerHTML = views[name]();
}

function showResult(battle) {
  const players = [battle.player_a, battle.player_b].map(byId);
  const winner = battle.winner && byId(battle.winner);
  const figures = players.map((c, i) => {
    const mine = winner && winner.id === c.id, lost = winner && !mine;
    return `<figure class="${mine ? 'win' : lost ? 'lose' : ''}">${avatar(c, 'big')}${lost ? '<img class="badge" src="/img/result-lose.webp" alt="">' : ''}
      <figcaption>${esc(c.name)}<br><strong>${i ? battle.score_b : battle.score_a}점</strong><br>${!winner ? '비김' : mine ? '승' : '패'}</figcaption></figure>`;
  }).join('');
  dialog.innerHTML = `<img class="result-art" src="/img/result-${winner ? 'win' : 'draw'}.webp" alt="">
    <h2 id="resultTitle">${winner ? `${esc(winner.name)} 승리!` : '무승부!'}</h2>
    <div class="versus">${figures}</div>
    <p><strong>${winner ? '🎟️ 자유시간 10분 티켓 발급!' : '티켓은 발급되지 않아요. 다음에 다시!'}</strong></p>
    ${winner ? '<p class="consol">다음엔 이길 수 있어!</p>' : ''}
    <form method="dialog"><button class="primary">확인</button></form>`;
  dialog.showModal();
}

function fail(error) {
  if (error instanceof api.LoginRequired) {
    document.querySelector('.vtabs').hidden = true;
    view.innerHTML = panel('<h2>로그인이 필요해요</h2><p class="muted">STUDY ORBIT에서 로그인한 뒤 다시 들어와 주세요.</p><a class="primary" href="/">로그인하러 가기</a>');
    return;
  }
  notice.textContent = error.message;
  notice.hidden = false;
  notice.scrollIntoView({ block: 'nearest' });
}

let busy = false;
async function run(task) {
  if (busy) return;
  busy = true;
  notice.hidden = true;
  view.setAttribute('aria-busy', 'true');
  try { await task(); } catch (error) { fail(error); } finally { busy = false; view.removeAttribute('aria-busy'); }
}
const reload = async () => { data = await api.loadAll(); render(); };

view.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const value = Object.fromEntries(new FormData(form));
  run(async () => {
    if (form.id === 'searchForm') {
      deckState.query = value.q.trim();
      deckState.results = await api.searchBooks(deckState.query);
      const box = view.querySelector('#searchResults');
      if (box) box.innerHTML = searchResults(deckState.results, esc);
      return;
    }
    if (form.id === 'deckForm') {
      const body = { title: value.title.trim(), total_units: Number(value.total_units) };
      if (!body.title) throw Error('단어장 이름을 입력해 주세요.');
      if (!Number.isInteger(body.total_units) || body.total_units < 1 || body.total_units > 500) throw Error('전체 Day 수는 1~500 사이로 입력해 주세요.');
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
      if (!body.name) throw Error('이름을 입력해 주세요.');
      if (editing) await api.updateCharacter(editing, body); else await api.createCharacter(body);
      editing = null;
      return reload();
    }
    const total = Number(value.total);
    if (!Number.isInteger(total) || total < 1 || total > 500) throw Error('문항 수는 1~500 사이로 입력해 주세요.');
    const deck = data.decks.find(d => d.id === value.deck);
    const from = Number(value.from), to = value.to ? Number(value.to) : from;
    if (!deck || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > deck.total_units) {
      throw Error(`시험 범위는 Day 1~${deck?.total_units} 안에서 입력해 주세요.`);
    }
    if (value.a === value.b) throw Error('서로 다른 참가자를 선택해 주세요.');
    const id = await api.rpc('record_voca_battle', {
      p_request_id: requestId('battle'), p_deck_id: deck.id, p_unit_from: from, p_unit_to: to, p_direction: value.direction, p_total: total,
      p_player_a: value.a, p_player_b: value.b, p_score_a: parseScore(value.scoreA, total), p_score_b: parseScore(value.scoreB, total), p_played_on: today()
    });
    delete requestIds.battle;
    battleDraft = { deck: deck.id };
    await reload();
    // 입력값이 아니라 서버에 저장된 결과를 보여 준다.
    const saved = data.battles.find(b => b.id === id);
    if (saved) showResult(saved);
  });
});

view.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { edit, hide, use, cancel, delete: remove } = button.dataset;
  const { pick, start, day, deckEdit, archive } = button.dataset;
  if (pick !== undefined) {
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
  else if (archive) run(async () => { await api.updateDeck(archive, { archived: !data.decks.find(d => d.id === archive).archived }); await reload(); });
  else if (edit !== undefined) { editing = edit || null; render(); scrollTo(0, 0); }
  else if (hide) run(async () => { await api.updateCharacter(hide, { hidden: !byId(hide).hidden }); await reload(); });
  else if (use && confirm(`${byId(use).name}의 자유시간 10분을 지금 사용할까요?`)) run(async () => {
    const key = `use:${use}`;
    await api.rpc('use_voca_ticket', { p_request_id: requestId(key), p_character_id: use, p_minutes: 10, p_memo: '', p_used_on: today() });
    delete requestIds[key];
    await reload();
  });
  else if (cancel && confirm('이 사용 내역을 취소하고 시간을 돌려놓을까요?')) run(async () => { await api.rpc('cancel_voca_ticket_use', { p_use_id: cancel }); await reload(); });
  else if (remove && confirm('이 대결 기록과 발급된 티켓을 삭제할까요?')) run(async () => { await api.rpc('delete_voca_battle', { p_battle_id: remove }); await reload(); });
});

addEventListener('hashchange', () => { editing = null; deckState.editingDeck = null; notice.hidden = true; if (!document.querySelector('.vtabs').hidden) render(); });

run(async () => {
  try {
    await api.init();
    data = await api.loadAll();
  } catch (error) {
    if (!(error instanceof api.LoginRequired)) view.innerHTML = panel('<h2>불러오지 못했습니다</h2><button class="primary" onclick="location.reload()">다시 시도</button>');
    throw error;
  }
  document.querySelector('.vtabs').hidden = false;
  render();
});
