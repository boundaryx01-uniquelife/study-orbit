import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateLogs, continuationDefaults } from '../apps/bookleader/src/utils/scoring.js';

test('같은 제목의 여러 세션은 횟수로, 완료 제목은 중복 없이 집계한다', () => {
  const logs = [{title:'책',category:'과학',pagesRead:10,completed:false},{title:'책',category:'과학',pagesRead:15,completed:true},{title:'책',category:'과학',pagesRead:20,completed:true}];
  const a=aggregateLogs(logs);
  assert.equal(a.completedCount,1);
  assert.equal(a.byCategory.과학,3);
  assert.equal(a.totalPages,45);
});
test('이어 읽기: 최신 세션의 명확한 총 페이지와 끝 쪽만 채운다', () => {
  const first={title:'책',category:'과학',totalPages:100,endPage:25,readDate:'2026-12-25'};
  const last={...first,endPage:45,readDate:'2026-12-26'};
  assert.deepEqual(continuationDefaults([first,last],'책'),{title:'책',category:'과학',totalPages:100,startPage:46});
  assert.deepEqual(continuationDefaults([first,{...last,totalPages:120}],'책'),{title:'책',category:'과학',totalPages:'',startPage:''});
  assert.equal(continuationDefaults([first,{...last,completed:true}],'책'),null);
  assert.equal(continuationDefaults([{title:'책',category:'과학',pages:30,readDate:'2026-12-27'}],'책').startPage,'');
});
