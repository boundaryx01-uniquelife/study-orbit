import { useState, useMemo, useEffect, useRef } from 'react';
import { RECOMMENDED_BOOKS, CURATED_PICKS } from '../data/books';
import { categoryEmoji } from '../utils/scoring';
import { searchBooks, searchLibsByBook, checkBookExist, isLibraryApiConfigured } from '../utils/libraryApi';

const GENRES = Object.keys(RECOMMENDED_BOOKS);

const PAGE_SIZE = 10;

// ── 도서관 인앱 검색 컴포넌트 ──────────────────────────────
function LibrarySearch({ initialQuery, searchTrigger }) {
  const [query, setQuery]       = useState('');
  const [bookList, setBookList] = useState([]);
  const [total, setTotal]       = useState(0);
  const [pageNo, setPageNo]     = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selected, setSelected] = useState(null);
  const [libList, setLibList]   = useState([]);
  const [step, setStep]         = useState('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const apiReady = isLibraryApiConfigured();

  const activeQuery = useRef('');
  const sequence = useRef(0);
  const moreRef = useRef(null);
  const [reachedEnd, setReachedEnd] = useState(false);
  useEffect(() => () => { sequence.current++; }, []);
  async function runSearch(keyword) {
    const term = keyword.trim();
    if (!term) return;
    const seq = ++sequence.current;
    activeQuery.current = term; moreRef.current = null;
    setLoadingMore(false); setReachedEnd(false); setErrorMsg(''); setPageNo(1); setTotal(0);
    setStep('searching'); setBookList([]); setSelected(null); setLibList([]);
    try {
      const { docs, total: t } = await searchBooks(term, 1, PAGE_SIZE);
      if (seq !== sequence.current) return;
      if (!docs.length) { setStep('error'); setErrorMsg('검색 결과가 없습니다.'); return; }
      setBookList(docs); setTotal(t); setStep('books');
    } catch (err) {
      if (seq === sequence.current) { setStep('error'); setErrorMsg('검색 중 오류가 발생했습니다. ' + (err?.message || '연결을 확인해 주세요.')); }
    }
  }
  useEffect(() => {
    if (!initialQuery || !searchTrigger) return;
    setQuery(initialQuery); runSearch(initialQuery);
  }, [searchTrigger, initialQuery]);
  function handleSearch(e) { e?.preventDefault(); return runSearch(query); }
  async function handleLoadMore() {
    const seq = sequence.current, term = activeQuery.current, next = pageNo + 1;
    if (!term || reachedEnd || moreRef.current === seq || bookList.length >= total) return;
    moreRef.current = seq; setLoadingMore(true); setErrorMsg('');
    try {
      const { docs } = await searchBooks(term, next, PAGE_SIZE);
      if (seq !== sequence.current) return;
      if (!docs.length) { setReachedEnd(true); return; }
      setBookList(prev => [...prev, ...docs]); setPageNo(next);
    } catch {
      if (seq === sequence.current) setErrorMsg('추가 검색에 실패했습니다. 이전 결과는 유지됩니다. 다시 시도해 주세요.');
    } finally {
      if (seq === sequence.current && moreRef.current === seq) { moreRef.current = null; setLoadingMore(false); }
    }
  }
  async function handleBookSelect(book) {
    const seq = ++sequence.current;
    moreRef.current = null; setLoadingMore(false); setErrorMsg(''); setSelected(book); setStep('libsLoading'); setLibList([]);
    try {
      const isbn = book.isbn13 || book.isbn;
      if (!isbn) { setStep('error'); setErrorMsg('이 도서는 ISBN 정보가 없어 도서관 조회가 어렵습니다.'); return; }
      const libs = await searchLibsByBook(isbn);
      if (seq !== sequence.current) return;
      const results = await Promise.all(libs.map(lib =>
        checkBookExist(lib.libCode, isbn).then(status => ({ ...lib, ...status }))
          .catch(() => ({ ...lib, hasBook: null, loanAvailable: null }))));
      if (seq !== sequence.current) return;
      results.sort((a,b) => Number(b.loanAvailable === true) - Number(a.loanAvailable === true));
      setLibList(results); setStep('libs');
    } catch {
      if (seq === sequence.current) { setStep('error'); setErrorMsg('도서관 조회 중 오류가 발생했습니다.'); }
    }
  }

  // API 키 미설정 안내
  if (!apiReady) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{
          background: 'var(--gold-soft)', border: '1px solid var(--gold-line)',
          borderRadius: 14, padding: '16px',
        }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--cream)', marginBottom: 8 }}>
            🔑 도서관 API 키 설정이 필요합니다
          </div>
          <div style={{ fontSize: 13, color: 'var(--cream)', lineHeight: 1.7 }}>
            1. <a href="https://www.data4library.kr/api/intro" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--gold)', fontWeight: 600 }}>data4library.kr</a>에서 무료 이용 신청<br />
            2. 발급받은 키를 프로젝트 <code style={{ background: 'var(--gold-soft)', padding: '1px 5px', borderRadius: 4 }}>.env.local</code>에 추가:<br />
            <code style={{ display: 'block', marginTop: 6, background: 'var(--gold-soft)', padding: '8px 10px', borderRadius: 8, fontSize: 12 }}>
              VITE_LIBRARY_API_KEY=여기에_키_입력
            </code>
            3. 개발 서버 재시작 (<code style={{ fontSize: 12 }}>npm run dev</code>)
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
          API 키 신청 승인까지 보통 1~2일 소요됩니다
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* 검색창 */}
      <form onSubmit={handleSearch} style={{ display: 'flex', gap: 8 }}>
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="책 제목 입력..."
          aria-label="책 제목 검색"
          style={{
            flex: 1, minWidth: 0, padding: '11px 14px', borderRadius: 12, fontSize: 14,
            border: '1.5px solid var(--gold-line)', outline: 'none', background: 'var(--glass-2)',
          }}
        />
        <button
          type="submit"
          disabled={step === 'searching' || step === 'libsLoading'}
          style={{
            padding: '11px 18px', borderRadius: 12, fontSize: 14, fontWeight: 700,
            background: 'var(--btn-grad)', color: 'var(--on-gold)', border: 'none', cursor: 'pointer',
            opacity: (step === 'searching' || step === 'libsLoading') ? 0.6 : 1,
          }}
        >{step === 'searching' ? '검색 중…' : '검색'}</button>
      </form>

      {/* 로딩 */}
      {(step === 'searching' || step === 'libsLoading') && (
        <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)', fontSize: 13 }}>
          {step === 'searching' ? '📚 도서 검색 중…' : '🏛️ 부산 도서관 조회 중…'}
        </div>
      )}

      {/* 오류 */}
      {errorMsg && (step === 'error' || step === 'books') && (
        <div role="alert" style={{ background: 'var(--red-soft)', border: '1px solid var(--red-line)', borderRadius: 12, padding: '12px 14px', fontSize: 13, color: 'var(--red)' }}>
          ⚠️ {errorMsg}
          {step === 'error' && bookList.length > 0 && <button className="btn btn-secondary btn-sm" type="button" onClick={() => {setStep('books');setSelected(null);setErrorMsg('');}}>검색 결과로 돌아가기</button>}
        </div>
      )}

      {/* 도서 목록 */}
      {step === 'books' && (
        <div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
            총 {total}건 · {bookList.length}건 표시 — 도서 선택 시 부산 도서관 소장 현황 확인
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {bookList.map((book, i) => (
              <button
                key={i}
                onClick={() => handleBookSelect(book)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left',
                  padding: '12px 14px', borderRadius: 12, border: '1.5px solid var(--line)',
                  background: 'var(--glass-2)', cursor: 'pointer',
                }}
              >
                <span style={{ fontSize: 24, flexShrink: 0 }}>📖</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)', wordBreak: 'keep-all' }}>{book.bookname}</span>
                    {book.vol && (
                      <span style={{
                        background: 'var(--btn-grad)', color: 'var(--on-gold)',
                        fontSize: 11, fontWeight: 700, padding: '1px 6px', borderRadius: 6,
                      }}>{book.vol}권</span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    {book.authors} · {book.publisher}
                    {book.publication_year && (
                      <span style={{
                        marginLeft: 6, background: 'var(--glass-2)', padding: '1px 5px',
                        borderRadius: 4, fontWeight: 600, color: 'var(--text-muted)',
                      }}>{book.publication_year}년</span>
                    )}
                  </div>
                </div>
                <span style={{ fontSize: 11, color: 'var(--violet)', flexShrink: 0 }}>선택 →</span>
              </button>
            ))}
          </div>
          {!reachedEnd && bookList.length < total && (
            <button
              onClick={handleLoadMore}
              disabled={loadingMore}
              style={{
                width: '100%', marginTop: 10, padding: '10px', borderRadius: 12,
                border: '1.5px solid var(--gold-line)', background: 'var(--gold-soft)',
                fontSize: 13, fontWeight: 700, color: 'var(--primary)',
                cursor: loadingMore ? 'default' : 'pointer',
                opacity: loadingMore ? 0.6 : 1,
              }}
            >{loadingMore ? '로딩 중…' : `더 보기 (${total - bookList.length}건 더)`}</button>
          )}
        </div>
      )}

      {/* 도서관 소장 목록 */}
      {step === 'libs' && selected && (
        <div>
          {/* 선택한 책 */}
          <div style={{
            background: 'var(--gold-soft)', borderRadius: 12, padding: '10px 14px',
            marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <span style={{ fontSize: 20 }}>📖</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)' }}>{selected.bookname}</div>
              <div style={{ fontSize: 11, color: 'var(--violet)' }}>{selected.authors}</div>
            </div>
            <button
              onClick={() => { setStep('books'); setSelected(null); setLibList([]); }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 13 }}
            >다시선택</button>
          </div>

          {libList.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)', fontSize: 13 }}>
              😅 부산 지역 도서관에 소장 정보가 없습니다
            </div>
          ) : (
            <>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                부산 내 {libList.length}개 도서관 소장
              </div>
              <div style={{
                fontSize: 12, color: 'var(--gold)', background: 'var(--gold-soft)',
                borderRadius: 10, padding: '8px 12px', marginBottom: 8, lineHeight: 1.5,
              }}>
                🕒 대출 가능 여부는 <b>어제 기준</b>이에요. 빌리러 가기 전에 도서관 포털에서 한 번 더 확인하세요.
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {libList.map((lib, i) => {
                  const canLoan = lib.hasBook === true && lib.loanAvailable === true;
                  const availability = lib.hasBook === false ? '소장 정보 없음' : lib.hasBook !== true || lib.loanAvailable == null ? '확인 불가' : canLoan ? '대출 가능' : '대출 불가';
                  return (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 14px', borderRadius: 10,
                      background: canLoan ? 'var(--green-soft)' : 'var(--glass-2)',
                      border: `1px solid ${canLoan ? 'var(--green-line)' : 'var(--line)'}`,
                    }}>
                      <span style={{ fontSize: 16, flexShrink: 0 }}>{canLoan ? '✅' : '⏳'}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)' }}>{lib.libName}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>{lib.address}</div>
                      </div>
                      <span style={{
                        flexShrink: 0, fontSize: 11, fontWeight: 700, padding: '2px 8px',
                        borderRadius: 99,
                        background: canLoan ? 'var(--green-soft)' : 'var(--glass-2)',
                        color: canLoan ? 'var(--green)' : 'var(--text-muted)',
                      }}>
                        {availability}
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}


export default function BookDiscovery({ logs }) {
  const [activeTab, setActiveTab] = useState('recommend');
  const [selectedGenre, setSelectedGenre] = useState(null);
  const [libInitQuery, setLibInitQuery] = useState('');
  const [libSearchTrigger, setLibSearchTrigger] = useState(0);

  function goLibrarySearch(title) {
    setLibInitQuery(title);
    setLibSearchTrigger(n => n + 1);
    setActiveTab('library');
  }

  const genreStats = useMemo(() => {
    const counts = {};
    for (const log of logs) {
      if (log.category) counts[log.category] = (counts[log.category] || 0) + 1;
    }
    return counts;
  }, [logs]);

  const sortedGenres = useMemo(() => {
    return GENRES.slice().sort((a, b) => (genreStats[b] || 0) - (genreStats[a] || 0));
  }, [genreStats]);

  const topGenre = sortedGenres[0];
  const displayGenre = selectedGenre || topGenre || GENRES[0];
  const recommendedBooks = RECOMMENDED_BOOKS[displayGenre] || [];
  const readTitles = useMemo(() => new Set(logs.map(l => l.title)), [logs]);

  const genreReadCount = genreStats[displayGenre] || 0;

  return (
    <div>
      {/* 서브탭 */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 20 }}>
        {[
          { id: 'recommend', label: '✨ 장르별 추천' },
          { id: 'curated',   label: '📋 추천 도서' },
          { id: 'library',   label: '🏛️ 도서관' },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            style={{
              flex: 1, padding: '10px 0', borderRadius: 12, border: 'none', cursor: 'pointer',
              fontWeight: 700, fontSize: 13,
              background: activeTab === tab.id ? 'var(--btn-grad)' : 'var(--glass-2)',
              color: activeTab === tab.id ? 'var(--on-gold)' : 'var(--text-muted)',
            }}
          >{tab.label}</button>
        ))}
      </div>

      {/* ── 장르별 추천 ── */}
      {activeTab === 'recommend' && (
        <div>
          {/* 추천 근거 안내 */}
          <div style={{ background: 'var(--gold-soft)', borderRadius: 12, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: 'var(--primary)' }}>
            {logs.length > 0 ? (
              <>
                📊 <strong>{displayGenre}</strong> 장르를{' '}
                <strong>{genreReadCount}번</strong> 읽으셨어요.
                {selectedGenre
                  ? ' 선택한 장르 기준 추천입니다.'
                  : ' 가장 많이 읽은 장르를 기준으로 추천합니다.'}
              </>
            ) : (
              '📚 독서 기록을 추가하면 가장 많이 읽은 장르를 기준으로 추천해드려요.'
            )}
          </div>

          {/* 장르 필터 */}
          <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 8, marginBottom: 16 }}>
            {sortedGenres.map(genre => (
              <button
                key={genre}
                onClick={() => setSelectedGenre(genre === selectedGenre ? null : genre)}
                style={{
                  flexShrink: 0, padding: '6px 14px', borderRadius: 99,
                  border: `1.5px solid ${displayGenre === genre ? 'var(--primary)' : 'var(--line)'}`,
                  background: displayGenre === genre ? 'var(--btn-grad)' : 'var(--glass-2)',
                  color: displayGenre === genre ? 'var(--on-gold)' : 'var(--text-muted)',
                  fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
                }}
              >
                {categoryEmoji(genre)} {genre}
                {genreStats[genre] ? <span style={{ opacity: 0.7, marginLeft: 4 }}>·{genreStats[genre]}</span> : ''}
              </button>
            ))}
          </div>

          {/* 도서 목록 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {recommendedBooks.map((book, i) => {
              const isRead = readTitles.has(book.title);
              return (
                <div key={i} style={{
                  background: isRead ? 'var(--glass-2)' : 'var(--glass-2)',
                  border: `1px solid ${isRead ? 'var(--line)' : 'var(--gold-line)'}`,
                  borderRadius: 14, padding: '14px 16px',
                  opacity: isRead ? 0.75 : 1,
                  position: 'relative',
                }}>
                  {isRead && (
                    <span style={{
                      position: 'absolute', top: 10, right: 12,
                      background: 'var(--green-soft)', color: 'var(--green)',
                      fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99,
                    }}>✅ 읽었어요</span>
                  )}
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{
                      width: 44, height: 44, borderRadius: 10, flexShrink: 0,
                      background: 'var(--btn-grad)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
                    }}>
                      {categoryEmoji(displayGenre)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text)', marginBottom: 2 }}>
                        {book.title}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                        {book.author} · {book.pages}쪽
                        <span style={{
                          marginLeft: 8, background: 'var(--gold-soft)', color: 'var(--primary)',
                          padding: '1px 7px', borderRadius: 99, fontSize: 11, fontWeight: 600,
                        }}>{book.tag}</span>
                      </div>
                      <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 6, lineHeight: 1.5 }}>
                        {book.desc}
                      </div>
                      {/* 추천 근거 + 도서관 확인 */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <div style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          background: 'var(--gold-soft)', border: '1px solid var(--gold-line)',
                          borderRadius: 8, padding: '3px 8px', fontSize: 11, color: 'var(--violet)',
                        }}>
                          📌 {book.source}
                        </div>
                        <button
                          onClick={() => goLibrarySearch(book.title)}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 3,
                            fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 8,
                            background: 'var(--green-soft)', border: '1px solid var(--green-line)',
                            color: 'var(--green)', cursor: 'pointer',
                          }}
                        >🏛️ 부산 도서관 확인</button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 추천 도서 ── */}
      {activeTab === 'curated' && (
        <div>
          {/* 실시간 베스트셀러 바로가기 */}
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>
              📊 실시간 베스트셀러 바로가기
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 10 }}>
              접속 후 어린이 카테고리를 직접 선택해 주세요
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {[
                { label: '교보문고', emoji: '📗', url: 'https://store.kyobobook.co.kr/bestseller/online/daily', sub: '일별 베스트' },
                { label: 'YES24',   emoji: '📘', url: 'https://www.yes24.com/Product/Category/BestSeller', sub: '주간 베스트' },
                { label: '알라딘',  emoji: '📙', url: 'https://www.aladin.co.kr/shop/common/wbest.aspx?BranchType=1', sub: '주간 베스트' },
              ].map(site => (
                <a
                  key={site.label}
                  href={site.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center',
                    gap: 4, padding: '10px 0', borderRadius: 12,
                    background: 'var(--glass-2)', border: '1px solid var(--line)',
                    textDecoration: 'none', color: 'var(--text)',
                  }}
                >
                  <span style={{ fontSize: 22 }}>{site.emoji}</span>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>{site.label}</span>
                  <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{site.sub}</span>
                </a>
              ))}
            </div>
          </div>

          {/* 구분선 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <div style={{ flex: 1, height: 1, background: 'var(--glass-2)' }} />
            <span style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>편집부 선정 추천 도서</span>
            <div style={{ flex: 1, height: 1, background: 'var(--glass-2)' }} />
          </div>

          {/* 안내문 */}
          <div style={{
            background: 'var(--gold-soft)', border: '1px solid var(--gold-line)',
            borderRadius: 12, padding: '10px 14px', marginBottom: 14, fontSize: 12, color: 'var(--cream)', lineHeight: 1.6,
          }}>
            ℹ️ 아래 목록은 실시간 순위가 아닙니다. 어린이도서연구회·한국과학창의재단·학교도서관저널 추천 및 교과 연계도 기준으로 편집부가 선정했습니다 (2024년 기준).
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {CURATED_PICKS.map((book, i) => {
              const isRead = readTitles.has(book.title);
              return (
                <div key={i} style={{
                  display: 'flex', alignItems: 'flex-start', gap: 12,
                  background: isRead ? 'var(--glass-2)' : 'var(--glass-2)',
                  border: '1px solid var(--line)', borderRadius: 14,
                  padding: '12px 14px', opacity: isRead ? 0.75 : 1,
                }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: 8, flexShrink: 0,
                    background: 'var(--gold-soft)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                  }}>
                    {categoryEmoji(book.genre)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>{book.title}</span>
                      {isRead && <span style={{ fontSize: 11, color: 'var(--green)', fontWeight: 700 }}>✅ 읽었어요</span>}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                      {book.author} · {categoryEmoji(book.genre)} {book.genre}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>{book.desc}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        background: 'var(--gold-soft)', border: '1px solid var(--gold-line)',
                        borderRadius: 8, padding: '3px 8px', fontSize: 11, color: 'var(--cream)',
                      }}>
                        📌 {book.basis}
                      </div>
                      <button
                        onClick={() => goLibrarySearch(book.title)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 3,
                          fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 8,
                          background: 'var(--green-soft)', border: '1px solid var(--green-line)',
                          color: 'var(--green)', cursor: 'pointer',
                        }}
                      >🏛️ 부산 도서관 확인</button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 도서관 ── */}
      {activeTab === 'library' && (
        <LibrarySearch initialQuery={libInitQuery} searchTrigger={libSearchTrigger} />
      )}
    </div>
  );
}
