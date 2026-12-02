// 도서관 정보나루(data4library) 프록시. 키는 서버 환경변수(LIBRARY_API_KEY)에만 둔다.
const ALLOWED = {
  srchBooks: ["keyword", "pageNo", "pageSize"],
  libSrchByBook: ["isbn", "region", "pageSize"],
  bookExist: ["libCode", "isbn13"]
};

export async function libraryProxy(params) {
  const key = process.env.LIBRARY_API_KEY;
  if (!key) return { status: 500, body: { error: "LIBRARY_API_KEY_MISSING" } };
  const endpoint = String(params.get("endpoint") || "");
  if (!ALLOWED[endpoint]) return { status: 400, body: { error: "UNKNOWN_ENDPOINT" } };
  const url = new URL(`https://www.data4library.kr/api/${endpoint}`);
  url.searchParams.set("authKey", key);
  url.searchParams.set("format", "json");
  for (const name of ALLOWED[endpoint]) {
    const v = params.get(name);
    if (v != null) url.searchParams.set(name, String(v).slice(0, 200));
  }
  const r = await fetch(url);
  if (!r.ok) return { status: 502, body: { error: "LIBRARY_API_ERROR", status: r.status } };
  return { status: 200, body: await r.json() };
}
