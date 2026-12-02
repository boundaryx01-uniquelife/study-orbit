import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), "..");
const publicDir = path.join(root, "public");

await fs.access(path.join(publicDir, "index.html"));
await fs.access(path.join(publicDir, "orbit.css"));
await fs.access(path.join(publicDir, "orbit.js"));

for (const file of ["orbit-progress.js", "orbit-archive.js", "orbit-buttons.css", "manifest.webmanifest", "pwa.js", "service-worker.js", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png", "voca/index.html", "voca/voca.css", "voca/js/app.js", "voca/js/api.js", "voca/js/core.js", "voca/js/intro.js", "voca/js/decks.js", "img/logo.webp", "img/orbit-bg.webp", "img/intro-bg.webp", "img/result-win.webp", "img/tabs/battle.webp", "img/tabs/books.webp", "bookleader/index.html"]) await fs.access(path.join(publicDir, file));

// 북리더는 apps/bookleader에서 미리 빌드해 커밋한다. index.html이 가리키는 자산이 모두 있어야 한다.
const blHtml = await fs.readFile(path.join(publicDir, "bookleader/index.html"), "utf8");
for (const [, ref] of blHtml.matchAll(/(?:src|href)="\/bookleader\/([^"]+)"/g)) await fs.access(path.join(publicDir, "bookleader", ref));

console.log("Vercel build: STUDY ORBIT v0.9.2 public assets ready");
