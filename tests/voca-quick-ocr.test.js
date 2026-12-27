import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePhotoText} from '../public/voca/photo/quick-ocr.js';
test('valid rows accept common Korean punctuation and malformed OCR numbering',()=>{
 const {found,unmatched}=parsePhotoText('DAY 01\n1. relationship 관계, 관련성\n2. classical 고전적인 (음악)\n3. complete 완성하다 / 완료하다\n122, develop 발전하다');
 assert.deepEqual(found,[{en:'relationship',ko:'관계, 관련성'},{en:'classical',ko:'고전적인 (음악)'},{en:'complete',ko:'완성하다 / 완료하다'},{en:'develop',ko:'발전하다'}]);assert.deepEqual(unmatched,[]);
});
test('garbled and missing meanings become correction rows, not silently lost or guessed',()=>{
 const {found,unmatched}=parsePhotoText('2. heavily 심하게, ZA\n14. element 24\n15. establish 릴 릭 이티!\n16. prepare\n한국어만 있는 행\nVOCABULARY');
 assert.deepEqual(found.map(({en,ko,hint})=>[en,ko,!!hint]),[['heavily','',true],['element','',true],['establish','',true],['prepare','',true]]);
 assert.deepEqual(unmatched,['한국어만 있는 행','VOCABULARY']);
});
test('numbered columns separate; unnumbered wrap and ambiguous lines stay visible',()=>{
 const {found,unmatched}=parsePhotoText('1. alpha 알파 2. beta 베타\n3. gamma\n감마 또는 세 번째 글자\n단어 표');
 assert.deepEqual(found.map(({en,ko})=>[en,ko]),[['alpha','알파'],['beta','베타'],['gamma','']]);assert.deepEqual(unmatched,['감마 또는 세 번째 글자','단어 표']);
});
