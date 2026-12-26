// Node framework entrypoint smoke test. No remote service, database or photo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:net';
import {cp,mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const repo=fileURLToPath(new URL('../',import.meta.url));
const hash=b=>createHash('sha256').update(b).digest('hex');
const assets = {
 'tesseract.min.js':'tesseract.js/dist/tesseract.min.js',
 'worker.min.js':'tesseract.js/dist/worker.min.js',
 'tesseract.js-LICENSE.txt':'tesseract.js/LICENSE.md',
 'tesseract.js-core-LICENSE.txt':'tesseract.js-core/LICENSE',
 'lang/eng.traineddata.gz':'@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz',
 'lang/kor.traineddata.gz':'@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz'
};
for(const core of ['lstm','simd-lstm','relaxedsimd-lstm']) {
 for(const ext of ['.wasm','.wasm.js']) {
  const name='tesseract-core-'+core+ext;assets['core/'+name]='tesseract.js-core/'+name;
 }
}
async function getPort(){
 const srv=createServer();srv.listen(0,'127.0.0.1');await once(srv,'listening');const port=srv.address().port;await new Promise(r=>srv.close(r));return port;
}
async function startServer(dir){
 const port=await getPort(),base='http://127.0.0.1:'+port;
 const child=spawn(process.execPath,['server.js'],{cwd:dir,env:{PATH:process.env.PATH,PORT:String(port),SUPABASE_URL:'https://example.invalid',SUPABASE_ANON_KEY:'test-key'},stdio:['ignore','pipe','pipe']});
 try {
  for(let i=0;i<50;i++){try{await fetch(base+'/api/config');return {base,child}}catch{await new Promise(r=>setTimeout(r,30))}}
  throw new Error('Node server did not start');
 }catch(e){child.kill();throw e}
}
async function stopServer(child){
 if(child.exitCode===null){child.kill();await once(child,'exit')}
}
const mime={js:'application/javascript',wasm:'application/wasm',gz:'application/gzip',txt:'text/plain'};
test('Node static server selects reviewed dist and serves exact pinned OCR bytes even from dependency fallback',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'orbit-ocr-node-'));
 let srv;
 try {
  await cp(path.join(repo,'server.js'),path.join(dir,'server.js'));
  await cp(path.join(repo,'lib'),path.join(dir,'lib'),{recursive:true});
  await writeFile(path.join(dir,'package.json'),'{"type":"module"}');
  await symlink(path.join(repo,'node_modules'),path.join(dir,'node_modules'),'junction');
  await mkdir(path.join(dir,'public/trial'),{recursive:true});
  await mkdir(path.join(dir,'public/ledger'),{recursive:true});
  await writeFile(path.join(dir,'public/index.html'),'source root');
  await writeFile(path.join(dir,'public/trial/index.html'),'must never be served');
  await writeFile(path.join(dir,'public/ledger/local.js'),'must never be served');
  await mkdir(path.join(dir,'public/voca/photo'),{recursive:true});
  await writeFile(path.join(dir,'public/voca/photo/sample.png'),'must never be served');
  await mkdir(path.join(dir,'dist/voca/photo/vendor'),{recursive:true});
  await writeFile(path.join(dir,'dist/index.html'),'compiled root');
  await cp(path.join(repo,'node_modules',assets['tesseract.min.js']),path.join(dir,'dist/voca/photo/vendor/tesseract.min.js'));
  srv=await startServer(dir);
  assert.equal(await (await fetch(srv.base+'/')).text(),'compiled root');
  for(const [name,asset] of Object.entries(assets)){
   const response=await fetch(srv.base+'/voca/photo/vendor/'+name);
   assert.equal(response.status,200,name);
   assert(response.headers.get('content-type').startsWith(mime[name.split('.').at(-1)]),name);
   assert.equal(hash(Buffer.from(await response.arrayBuffer())),hash(await readFile(path.join(repo,'node_modules',asset))),name);
  }
  const denied=['/trial','/trial/','/trial/index.html','/ledger/local.js','/voca/photo/sample.png','/voca/photo/vendor/not-real.js','/some-missing.js','/api/unknown',
   '/%74rial/index.html','/x%2f..%2ftrial/index.html','/x%5c..%5ctrial/index.html','//trial/index.html','/ledger%2flocal.js','/x%2f..%2fledger/local.js',
   '/voca/photo/vendor/..%2f..%2f..%2ftrial/index.html','/voca/photo%2fsample.png'];
  for(const href of denied){
   const r=await fetch(srv.base+href);assert.equal(r.status,404,href);
  }
  assert.equal(await (await fetch(srv.base+'/study')).text(),'compiled root');
  assert.equal((await fetch(srv.base+'/api/book-search?q=example')).status,401);
  assert.equal((await fetch(srv.base+'/api/library')).status,401);
  assert.equal((await (await fetch(srv.base+'/api/config')).json()).supabaseUrl,'https://example.invalid');
  await stopServer(srv.child);srv=null;
  // Simulate a Vercel Node function that has package traces, but no dist tree.
  await rm(path.join(dir,'dist'),{recursive:true,force:true});
  srv=await startServer(dir);
  assert.equal(await (await fetch(srv.base+'/')).text(),'source root');
  for(const href of denied){assert.equal((await fetch(srv.base+href)).status,404,href)}
  const asset=await fetch(srv.base+'/voca/photo/vendor/lang/kor.traineddata.gz');
  assert.equal(asset.status,200);
  assert.equal(hash(Buffer.from(await asset.arrayBuffer())),hash(await readFile(path.join(repo,'node_modules',assets['lang/kor.traineddata.gz']))));
 } finally {if(srv)await stopServer(srv.child);await rm(dir,{recursive:true,force:true})}
});
