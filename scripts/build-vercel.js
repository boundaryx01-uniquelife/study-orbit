import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), "..");
const publicDir = path.join(root, "public");

await fs.access(path.join(publicDir, "index.html"));
await fs.access(path.join(publicDir, "orbit.css"));
await fs.access(path.join(publicDir, "orbit.js"));

for (const file of ["orbit-progress.js", "orbit-archive.js", "orbit-buttons.css", "manifest.webmanifest", "pwa.js", "service-worker.js", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png", "voca/index.html", "voca/voca.css", "voca/js/app.js", "voca/js/api.js", "voca/js/core.js", "voca/js/intro.js", "voca/js/decks.js", "img/logo.webp", "img/orbit-bg.webp", "img/intro-bg.webp", "img/result-win.webp", "img/tabs/battle.webp", "img/tabs/books.webp", "bookleader/index.html", "master/index.html", "master/master.css", "master/data.js", "master/data-course1.js", "master/data-course2.js", "master/data-repeat.js", "master/core.js", "master/app.js", "master/icon.svg", "master/workbook.js", "master/workbook-data.js", "master/workbook-data-intro.js", "master/workbook-data-course1.js", "master/workbook-data-course2.js", "master/workbook.css", "ledger/core.js", "hub-preview/index.html", "hub-preview/core.js", "hub-preview/app.js"]) await fs.access(path.join(publicDir, file));

// 북리더는 apps/bookleader에서 미리 빌드해 커밋한다. index.html이 가리키는 자산이 모두 있어야 한다.
const blHtml = await fs.readFile(path.join(publicDir, "bookleader/index.html"), "utf8");
for (const [, ref] of blHtml.matchAll(/(?:src|href)="\/bookleader\/([^"]+)"/g)) await fs.access(path.join(publicDir, "bookleader", ref));

console.log("Vercel build: STUDY ORBIT v0.9.2 public assets ready");

// Production artifact must not ship loopback trial HTML, fake keys, data or
// mock ledger. The trial remains accessible only from the local source runner.
const dist=path.join(root,"dist");
await fs.rm(dist,{recursive:true,force:true});
await fs.cp(publicDir,dist,{recursive:true,filter:(src)=>{
  const rel=path.relative(publicDir,src).replaceAll(path.sep,"/");
  return rel!=="trial"&&!rel.startsWith("trial/")&&rel!=="ledger/local.js"&&rel!=="voca/photo/sample.png"&&rel!=="voca/photo/vendor"&&!rel.startsWith("voca/photo/vendor/");
}});
// Pinned OCR assets are packaged at build time, with no runtime CDN/network.
// The installed tesseract core and language data versions must agree with
// package-lock.json; paths intentionally use the tested LSTM int models.
const oc=path.join(dist,"voca/photo/vendor"),nm=path.join(root,"node_modules");
await fs.mkdir(path.join(oc,"core"),{recursive:true});
await fs.mkdir(path.join(oc,"lang"),{recursive:true});
for(const n of ["tesseract.min.js","worker.min.js"])await fs.copyFile(path.join(nm,"tesseract.js/dist",n),path.join(oc,n));
for(const core of ["lstm","simd-lstm","relaxedsimd-lstm"])for(const suffix of [".wasm",".wasm.js"]){
 const n="tesseract-core-"+core+suffix;await fs.copyFile(path.join(nm,"tesseract.js-core",n),path.join(oc,"core",n))
}
for(const lang of ["eng","kor"])await fs.copyFile(path.join(nm,"@tesseract.js-data",lang,"4.0.0_best_int",lang+".traineddata.gz"),path.join(oc,"lang",lang+".traineddata.gz"));
await fs.copyFile(path.join(nm,"tesseract.js/LICENSE.md"),path.join(oc,"tesseract.js-LICENSE.txt"));
await fs.copyFile(path.join(nm,"tesseract.js-core/LICENSE"),path.join(oc,"tesseract.js-core-LICENSE.txt"));
for(const file of ["shared/session.js","shared/master-sync.js","master/teach.js","master/assets/logo.webp","voca/photo/index.html","voca/photo/vendor/tesseract.min.js"])await fs.access(path.join(dist,file));

// The Vercel Node framework may bundle server.js with public/ as its static
// source instead of dist/. Keep an identical allowlisted build-time copy there.
await fs.cp(oc,path.join(publicDir,"voca/photo/vendor"),{recursive:true,force:true});
