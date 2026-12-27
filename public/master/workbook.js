import {worksheets} from './workbook-data.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const hasWorksheet=code=>Object.hasOwn(worksheets,code);
export function scopeFromQuery(query,active){
 const allowed=new Set(active.map(s=>s.code));
 return [...new Set(new URLSearchParams(query).getAll('scope'))].filter(c=>allowed.has(c)&&hasWorksheet(c));
}
export function lessonURL(code,explain=false){return './?lesson='+encodeURIComponent(code)+(explain?'#explain':'')}
export function teachingURL(code){return './teach.html?scope='+encodeURIComponent(code)}
export function workbookView(s,status,available){
 const w=worksheets[s.code];
 if(!w)return '<section class="card"><h2>아직 학습지가 없습니다.</h2><p>개념과 핵심 어휘는 개념지도에서 살펴볼 수 있습니다.</p></section>';
 const title=(k)=>'<p class="wb-kicker">'+esc(k)+'</p><h1>'+esc(s.topic)+'</h1>';
 const goals='<ul class="wb-list">'+w.goals.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>';
 const sections=w.sections.map(v=>'<article class="wb-block"><h2>'+esc(v.title)+'</h2>'+v.text.map(x=>'<p>'+esc(x)+'</p>').join('')+'</article>').join('');
 const terms='<dl class="wb-terms">'+s.words.map(([k,v])=>'<div><dt>'+esc(k)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>';
 const table='<figure class="wb-table"><figcaption>'+esc(w.table.caption)+'</figcaption><table><thead><tr>'+w.table.headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+w.table.rows.map(row=>'<tr>'+row.map((cell,i)=>(i===0?'<th scope="row">':'<td>')+esc(cell)+(i===0?'</th>':'</td>')).join('')+'</tr>').join('')+'</tbody></table></figure>';
 const diagram='<figure class="wb-diagram"><figcaption>'+esc(w.diagram.caption)+'</figcaption><ol>'+w.diagram.labels.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol></figure>';
 const examples=w.examples.map((v,i)=>'<article class="wb-example"><h3>대표 예제 '+(i+1)+'</h3><p><strong>'+esc(v.prompt)+'</strong></p><ol>'+v.steps.map(step=>'<li>'+esc(step)+'</li>').join('')+'</ol></article>').join('');
 const pitfalls='<ul class="wb-list">'+w.pitfalls.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>';
 const checkQuestions=w.checks.map((c,i)=>'<article class="wb-check"><h3>확인 '+(i+1)+'</h3><p>'+esc(c.q)+'</p></article>').join('');
 const interactiveChecks=w.checks.map((c,i)=>'<article class="wb-check"><h3>확인 '+(i+1)+'</h3><p>'+esc(c.q)+'</p><details><summary>내 답을 생각한 뒤 정답·해설 보기</summary><p class="answer">'+esc(c.a)+'</p></details></article>').join('');
 const explanation='<ol class="wb-list">'+w.explain.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ol>';
 const sources='<p class="wb-sources">참고 자료: '+(w.sources||[]).map(([name,url])=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(name)+'</a>').join(' · ')+'</p>';
 const key=w.checks.map((c,i)=>'<article><h3>확인 '+(i+1)+' · 해설</h3><p>'+esc(c.a)+'</p></article>').join('');
 const context=esc(s.course+' · '+s.unit+' · '+s.code);
 const printHeading=title('ORBIT MASTER · 자기주도 개념학습지 '+w.number)+'<p class="wb-print-context">'+context+'</p>';
 return '<div class="wb-toolbar wb-screen"><button id="backMap" class="ghost">‹ 개념지도</button><button id="printWorkbook">학습지 인쇄</button><button id="printWorkbookKey">해설 인쇄</button></div>'+
  '<section class="card wb-screen wb-intro">'+title('개념학습지 '+w.number+' · '+s.code)+'<p class="wb-hook">'+esc(w.hook)+'</p><div class="wb-sequence"><span>1. 개념학습</span><span>2. 확인 문제</span><span>3. 가르치기</span><span>4. 아빠 웹평가</span></div><h2>학습 목표</h2>'+goals+'<p class="hint">학습지 열람·인쇄, 자가 확인 해설 보기만으로 숙달이 판정되지 않습니다. 앱의 독립 문항 응답만 학습 근거에 포함됩니다.</p><p class="tag">'+esc(status.label)+'</p></section>'+
  '<section class="card wb-screen" id="wb-concepts"><p class="wb-kicker">01 / CONCEPT</p><h2>개념 이해하기</h2>'+sections+table+diagram+'<h2>핵심 용어</h2>'+terms+sources+'</section>'+
  '<section class="card wb-screen"><p class="wb-kicker">01 / EXAMPLES</p><h2>대표 예제로 적용하기</h2>'+examples+'<div class="wb-pitfalls"><h3>흔한 실수</h3>'+pitfalls+'</div></section>'+
  '<section class="card wb-screen" id="wb-checks"><p class="wb-kicker">02 / CHECK</p><h2>확인 문제 · 먼저 직접 풀어보세요</h2><p class="hint">종이 또는 머릿속으로 풀고 해설과 비교해 보세요. 이 자가 확인 문제는 학습 성적에 저장하지 않습니다.</p>'+interactiveChecks+'<button class="primary" id="workbookPractice" '+(available?'':'disabled')+'>이 범위 앱 확인 문제 '+(available?available+'문항 풀기':'· 오늘 새 문항 없음')+'</button><p class="hint">앱 확인 문제는 기존 학습용 문항의 실제 응답을 학습 기록에 저장합니다. 아빠 시험 및 미노출 모의고사 문항은 포함하지 않습니다.</p></section>'+
  '<section class="card wb-screen" id="explain"><p class="wb-kicker">03 / TEACH</p><h2>내가 선생님 · 이 학습지를 보며 설명해요</h2>'+explanation+'<p class="hint">아빠에게 설명을 끝낸 뒤 같은 범위의 웹평가로 이어가세요. 이 확인은 아빠의 성적이며 학습자의 숙달과 구분합니다.</p><div class="wb-eval"><p class="wb-kicker">04 / PARENT EXAM</p><a class="wb-action" id="workbookTeach" href="'+teachingURL(s.code)+'">설명 완료 · 같은 범위 아빠 웹평가 ↗</a><p class="hint">아빠 평가 10문항 · 서버가 소단원 범위를 검증합니다. 새 시험 문항이 부족하거나 진행 중인 시험이 있다면 안내에 따라 이어서 진행하세요.</p></div></section>'+
  '<section class="paper wb-print wb-student">'+printHeading+'<h2>학습 목표</h2>'+goals+sections+table+diagram+'<h2>핵심 용어</h2>'+terms+'<h2>대표 예제</h2>'+examples+'<h2>흔한 실수</h2>'+pitfalls+'<h2 class="wb-check-print-start">확인 문제 · 해설은 별도 인쇄</h2>'+checkQuestions.replace(/<\/article>/g,'<div class="wb-write-line"></div></article>')+'<h2>아빠에게 설명할 질문</h2>'+explanation+sources+'<p class="wb-print-note">자체 제작 보조 학습자료 · 교사 최종 검토 전 · 정식 평가 자료가 아닙니다.</p></section>'+
  '<section class="paper wb-print wb-key">'+title('ORBIT MASTER · 확인 문제 해설 '+w.number)+'<p class="wb-print-context">'+context+'</p>'+key+'<p class="wb-print-note">이 해설은 학습지 확인 문제 전용입니다. 아빠 웹평가의 정답·해설은 시험 종료 후에만 서버에서 제공합니다.</p></section>';
}
