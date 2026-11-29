import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(__filename), "..");
const publicDir = path.join(root, "public");

await fs.access(path.join(publicDir, "index.html"));
await fs.access(path.join(publicDir, "orbit.css"));
await fs.access(path.join(publicDir, "orbit.js"));

for (const file of ["orbit-progress.js", "orbit-archive.js", "orbit-buttons.css", "manifest.webmanifest", "pwa.js", "service-worker.js", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png", "voca/index.html", "voca/voca.css", "voca/js/app.js", "voca/js/api.js", "voca/js/core.js", "voca/js/intro.js", "voca/js/decks.js", "img/logo.webp", "img/orbit-bg.webp", "img/intro-bg.webp", "img/result-win.webp", "img/tabs/battle.webp"]) await fs.access(path.join(publicDir, file));

console.log("Vercel build: STUDY ORBIT v0.9 public assets ready");
