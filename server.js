import { bookCounts } from "./lib/book-metadata.js";
import { libraryProxy } from "./lib/library-proxy.js";
import { requireUser, LOGIN_REQUIRED } from "./lib/require-user.js";
import http from "node:http";
import fs from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// serve the reviewed build output; source-only development remains supported.
const distRoot = path.join(__dirname, "dist");
const root = existsSync(path.join(distRoot, "index.html")) ? distRoot : path.join(__dirname, "public");
const ocrPrefix = "/voca/photo/vendor/";
// Literal dependency paths allow Node file tracing to bundle pinned OCR assets
// even when the static build directory is handled separately by the hosting provider.
const ocrDependencies = new Map([
  ["tesseract.min.js", () => fs.readFile(new URL("./node_modules/tesseract.js/dist/tesseract.min.js", import.meta.url))],
  ["worker.min.js", () => fs.readFile(new URL("./node_modules/tesseract.js/dist/worker.min.js", import.meta.url))],
  ["tesseract.js-LICENSE.txt", () => fs.readFile(new URL("./node_modules/tesseract.js/LICENSE.md", import.meta.url))],
  ["tesseract.js-core-LICENSE.txt", () => fs.readFile(new URL("./node_modules/tesseract.js-core/LICENSE", import.meta.url))],
  ["core/tesseract-core-lstm.wasm", () => fs.readFile(new URL("./node_modules/tesseract.js-core/tesseract-core-lstm.wasm", import.meta.url))],
  ["core/tesseract-core-lstm.wasm.js", () => fs.readFile(new URL("./node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js", import.meta.url))],
  ["core/tesseract-core-simd-lstm.wasm", () => fs.readFile(new URL("./node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm", import.meta.url))],
  ["core/tesseract-core-simd-lstm.wasm.js", () => fs.readFile(new URL("./node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js", import.meta.url))],
  ["core/tesseract-core-relaxedsimd-lstm.wasm", () => fs.readFile(new URL("./node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm", import.meta.url))],
  ["core/tesseract-core-relaxedsimd-lstm.wasm.js", () => fs.readFile(new URL("./node_modules/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", import.meta.url))],
  ["lang/eng.traineddata.gz", () => fs.readFile(new URL("./node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", import.meta.url))],
  ["lang/kor.traineddata.gz", () => fs.readFile(new URL("./node_modules/@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz", import.meta.url))],
]);

loadDotEnv();

const PORT = Number(process.env.PORT || 8000);
const KAKAO_REST_API_KEY = process.env.KAKAO_REST_API_KEY;
const SUPABASE_URL = process.env.SUPABASE_URL || "";
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
  ".gz": "application/gzip",
  ".txt": "text/plain; charset=utf-8"
};

const server = http.createServer(async (req, res) => {
  try {
    // Parse only origin-form request targets; preserve leading double slashes
    // as path, not an alternate host interpreted by the URL constructor.
    if (!req.url?.startsWith("/")) return sendText(res, 400, "Invalid path");
    const url = new URL("http://orbit.local" + req.url);

    if (url.pathname === "/api/config") {
      sendJson(res, 200, { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY });
      return;
    }

    if ((url.pathname === "/api/book-search" || url.pathname === "/api/library") && !(await requireUser(req.headers.authorization))) {
      sendJson(res, 401, LOGIN_REQUIRED);
      return;
    }

    if (url.pathname === "/api/book-search") {
      await handleBookSearch(url, res);
      return;
    }

    if (url.pathname === "/api/library") {
      const { status, body } = await libraryProxy(url.searchParams);
      sendJson(res, status, body);
      return;
    }

    await serveStatic(url, res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: "INTERNAL_SERVER_ERROR", message: error.message });
  }
});

server.listen(PORT, () => {
  console.log(`STUDY ORBIT v0.9.2 public running at http://localhost:${PORT}`);
  console.log(`Static root: ${root}`);
  console.log(KAKAO_REST_API_KEY ? "Kakao REST API key: loaded" : "Kakao REST API key: missing");
  console.log(SUPABASE_URL ? "Supabase URL: loaded" : "Supabase URL: missing");
  console.log(SUPABASE_ANON_KEY ? "Supabase anon key: loaded" : "Supabase anon key: missing");
});

async function handleBookSearch(url, res) {
  if (!KAKAO_REST_API_KEY) return sendJson(res, 500, { error: "KAKAO_REST_API_KEY_MISSING" });
  const rawQuery = (url.searchParams.get("q") || "").trim();
  if (!rawQuery) return sendJson(res, 400, { error: "QUERY_REQUIRED" });

  const apiUrl = new URL("https://dapi.kakao.com/v3/search/book");
  apiUrl.searchParams.set("query", rawQuery);
  apiUrl.searchParams.set("target", "title");
  apiUrl.searchParams.set("sort", "accuracy");
  apiUrl.searchParams.set("page", "1");
  apiUrl.searchParams.set("size", "10");

  const response = await fetch(apiUrl, { headers: { Authorization: `KakaoAK ${KAKAO_REST_API_KEY}` } });
  if (!response.ok) {
    const detail = await response.text();
    return sendJson(res, response.status, { error: "KAKAO_BOOK_API_ERROR", status: response.status, detail: detail.slice(0, 500) });
  }

  const data = await response.json();
  const items = (data.documents || []).map(book => ({
    ...bookCounts(book),
    title: cleanTitle(book.title),
    authors: book.authors || [],
    publisher: book.publisher || "",
    isbn: book.isbn || "",
    thumbnail: book.thumbnail || "",
    cover: book.thumbnail || "",
    url: book.url || "",
    subject: guessSubject(`${book.title} ${rawQuery}`),
    source: "Kakao Book Search"
  }));
  sendJson(res, 200, { query: rawQuery, totalCount: data.meta?.total_count || 0, items });
}

async function serveStatic(url, res) {
  let requestPath;
  try {
    // The URL parser has not decoded percent-encoded separators. Canonicalize
    // once here, before any policy check, and consistently use this same path.
    const decoded = decodeURIComponent(url.pathname);
    if (decoded.includes("\0") || !decoded.startsWith("/")) return sendText(res, 400, "Invalid path");
    requestPath = path.posix.normalize(decoded.replaceAll("\\", "/"));
  } catch { return sendText(res, 400, "Invalid path"); }
  // Reject trial artifacts and internal mock ledger regardless of source/build root.
  if (/^\/trial(?:\/|$)/.test(requestPath) ||
      requestPath === "/ledger/local.js" ||
      requestPath === "/voca/photo/sample.png") {
    return sendText(res, 404, "Not found");
  }
  // OCR paths are an explicit allowlist, independent of the static root.
  // Read the verified build asset first, then its pinned local package counterpart.
  if (requestPath.startsWith(ocrPrefix)) {
    const name = requestPath.slice(ocrPrefix.length);
    const readDependency = ocrDependencies.get(name);
    if (!readDependency) return sendText(res, 404, "Not found");
    try {
      let content;
      try { content = await fs.readFile(path.join(root, "voca/photo/vendor", name)); }
      catch { content = await readDependency(); }
      res.writeHead(200, { "Content-Type": mime[path.extname(name)] || "application/octet-stream",
                           "X-Content-Type-Options": "nosniff" });
      return res.end(content);
    } catch {
      return sendText(res, 404, "OCR asset not available");
    }
  }
  if (["/voca", "/bookleader", "/master", "/hub-preview", "/voca/photo"].includes(requestPath)) requestPath += "/";
  const relative = requestPath.replace(/^\/+/, "");
  const filePath = path.resolve(root, relative + (requestPath.endsWith("/") ? "index.html" : ""));
  if (filePath !== root && !filePath.startsWith(root + path.sep)) return sendText(res, 403, "Forbidden");

  try {
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, { "Content-Type": mime[ext] || "application/octet-stream" });
    res.end(content);
  } catch {
    // Never return HTML in place of missing file assets or an unknown API.
    if (path.extname(requestPath) || requestPath.startsWith("/api/")) return sendText(res, 404, "Not found");
    const index = await fs.readFile(path.join(root, "index.html"));
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(index);
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body, null, 2));
}
function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}
function cleanTitle(title) { return String(title || "").replace(/<[^>]*>/g, "").trim(); }
function guessSubject(query) {
  if (query.includes("수학")) return "수학";
  if (query.includes("과학") || query.includes("물리") || query.includes("화학") || query.includes("생명") || query.includes("지구")) return "과학";
  if (query.includes("영어")) return "영어";
  if (query.includes("국어")) return "국어";
  if (query.includes("사회")) return "사회";
  return "기타";
}
function loadDotEnv() {
  const envPath = path.join(process.cwd(), ".env");
  if (!existsSync(envPath)) return console.warn(`.env file not found at: ${envPath}`);
  const raw = readFileSync(envPath, "utf-8").replace(/^\uFEFF/, "");
  for (const line of raw.split(/\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}
