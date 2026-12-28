// 도서관 정보나루 API — 키는 STUDY ORBIT 서버(/api/library)가 붙인다.
import { orbitApi } from "../data/orbitStore";
async function apiGet(endpoint, params) {
  const qs = new URLSearchParams({ endpoint, ...params });
  return orbitApi(`/api/library?${qs}`);
}

// 책 제목으로 도서 검색 → isbn13 포함 결과 반환
export async function searchBooks(keyword, pageNo = 1, pageSize = 10) {
  const data = await apiGet('srchBooks', { keyword, pageNo, pageSize });
  const docs  = (data.response?.docs ?? []).map(d => d.doc);
  const total = Number(data.response?.numFound ?? 0);
  return { docs, total };
}

// ISBN으로 부산(region=21) 내 소장 도서관 목록 조회 (상위 10개)
export async function searchLibsByBook(isbn13) {
  const data = await apiGet('libSrchByBook', { isbn: isbn13, region: 21, pageSize: 10 });
  return (data.response?.libs ?? []).map(l => l.lib);
}

// 특정 도서관의 대출가능 여부 조회
export async function checkBookExist(libCode, isbn13) {
  const data = await apiGet('bookExist', { libCode, isbn13 });
  const result = data.response?.result;
  return { hasBook: result?.hasBook === 'Y' ? true : result?.hasBook === 'N' ? false : null, loanAvailable: result?.loanAvailable === 'Y' ? true : result?.loanAvailable === 'N' ? false : null };
}

// 서버 프록시가 키를 가지고 있으므로 화면에서는 항상 사용 가능으로 둔다.
export function isLibraryApiConfigured() {
  return true;
}
