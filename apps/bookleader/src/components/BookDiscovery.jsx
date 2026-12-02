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

  // 추천 카드에서 제목이 전달되면 자동 검색
  useEffect(() => {
    if (!initialQuery || !searchTrigger) return;
    setQuery(initialQuery);
    setPageNo(1); setTotal(0);
    setStep('searching'); setBookList([]); setSelected(null); setLibList([]);
    searchBooks(initialQuery, 1, PAGE_SIZE).then(({ docs, total: t }) => {
      if (docs.length === 0) { setStep('error'); setErrorMsg('검색 결과가 없습니다.'); return; }
      setBookList(docs); setTotal(t); setStep('books');
    }).catch(() => { setStep('error'); setErrorMsg('검색 중 오류가 발생했습니다.'); });
  }, [searchTrigger]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleSearch(e) {
    e?.preventDefault();
    if (!query.trim()) return;
    setPageNo(1); setTotal(0);
    setStep('searching'); setBookList([]); setSelected(null); setLibList([]);
    try {
      const { docs, total: t } = await searchBooks(query.trim(), 1, PAGE_SIZE);
      if (docs.length === 0) { setStep('error'); setErrorMsg('검색 결과가 없습니다.'); return; }
      setBookList(docs); setTotal(t); setStep('books');
    } catch (err) {
      setStep('error');
      setErrorMsg(`오류가 발생했습니다: ${err.message}`);
    }
  }

  async function handleLoadMore() {
    const next = pageNo + 1;
    setLoadingMore(true);
    try {
      const { docs } = await searchBooks(query.trim(), next, PAGE_SIZE);
      setBookList(prev => [...prev, ...docs]);
      setPageNo(next);
    } finally {
      setLoadingMore(false);
    }
  }

  async function handleBookSelect(book) {
    setSelected(book); setStep('libsLoading'); setLibList([]);
    try {
      const isbn = book.isbn13 || book.isbn;
      if (!isbn) { setStep('error'); setErrorMsg('이 도서는 ISBN 정보가 없어 도서관 조회가 어렵습니다.'); return; }
      const libs = await searchLibsByBook(isbn);
      if (libs.length === 0) { setLibList([]); setStep('libs'); return; }
      // 각 도서관 대출가능 여부 병렬 조회
      const results = await Promise.all(
        libs.map(lib =>
          checkBookExist(lib.libCode, isbn).then(status => ({ ...lib, ...status })).catch(() => ({ ...lib, hasBook: false, loanAvailable: false }))
        )
      );
      // 대출가능 먼저 정렬
      results.sort((a, b) => (b.loanAvailable ? 1 : 0) - (a.loanAvailable ? 1 : 0));
      setLibList(results); setStep('libs');
    } catch (err) {
      setStep('error'); setErrorMsg('도서관 조회 중 오류가 발생했습니다.');
    }
  }

  // API 키 미설정 안내
  if (!apiReady) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{
          background: '#FFFBEB', border: '1px solid #FDE68A',
          borderRadius: 14, padding: '16px',
        }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: '#92400E', marginBottom: 8 }}>
            🔑 도서관 API 키 설정이 필요합니다
          </div>
          <div style={{ fontSize: 13, color: '#78350F', lineHeight: 1.7 }}>
            1. <a href="https://www.data4library.kr/api/intro" target="_blank" rel="noopener noreferrer" style={{ color: '#B45309', fontWeight: 600 }}>data4library.kr</a>에서 무료 이용 신청<br />
            2. 발급받은 키를 프로젝트 <code style={{ background: '#FEF3C7', padding: '1px 5px', borderRadius: 4 }}>.env.local</code>에 추가:<br />
            <code style={{ display: 'block', marginTop: 6, background: '#FEF3C7', padding: '8px 10px', borderRadius: 8, fontSize: 12 }}>
              VITE_LIBRARY_API_KEY=여기에_키_입력
            </code>
            3. 개발 서버 재시작 (<code style={{ fontSize: 12 }}>npm run dev</code>)
          </div>
        </div>
        <div style={{ fontSize: 12, color: '#9CA3AF', textAlign: 'center' }}>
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
          style={{
            flex: 1, padding: '11px 14px', borderRadius: 12, fontSize: 14,
            border: '1.5px solid #C4B5FD', outline: 'none', background: '#fff',
          }}
        />
        <button
          type="submit"
          disabled={step === 'searching' || step === 'libsLoading'}
          style={{
            padding: '11px 18px', borderRadius: 12, fontSize: 14, fontWeight: 700,
            background: '#5B4FCF', color: '#fff', border: 'none', cursor: 'pointer',
            opacity: (step === 'searching' || step === 'libsLoading') ? 0.6 : 1,
          }}
        >{step === 'searching' ? '검색 중…' : '검색'}</button>
      </form>

      {/* 로딩 */}
      {(step === 'searching' || step === 'libsLoading') && (
        <div style={{ textAlign: 'center', padding: '20px', color: '#9CA3AF', fontSize: 13 }}>
          {step === 'searching' ? '📚 도서 검색 중…' : '🏛️ 부산 도서관 조회 중…'}
        </div>
      )}

      {/* 오류 */}
      {step === 'error' && (
        <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 12, padding: '12px 14px', fontSize: 13, color: '#991B1B' }}>
          ⚠️ {errorMsg}
        </div>
      )}

      {/* 도서 목록 */}
      {step === 'books' && (
        <div>
          <div style={{ fontSize: 12, color: '#9CA3AF', marginBottom: 8 }}>
            총 {total}건 · {bookList.length}건 표시 — 도서 선택 시 부산 도서관 소장 현황 확인
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {bookList.map((book, i) => (
              <button
                key={i}
                onClick={() => handleBookSelect(book)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left',
                  padding: '12px 14px', borderRadius: 12, border: '1.5px solid #E5E7EB',
                  background: '#fff', cursor: 'pointer',
                }}
              >
                <span style={{ fontSize: 24, flexShrink: 0 }}>📖</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: 13, color: '#1E1B4B', wordBreak: 'keep-all' }}>{book.bookname}</span>
                    {book.vol && (
                      <span style={{
                        background: '#5B4FCF', color: '#fff',
                        fontSize: 11, fontWeight: 700, padding: '1px 6px', borderRadius: 6,
                      }}>{book.vol}권</span>
                    )}
                  </div>
                  <div style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>
                    {book.authors} · {book.publisher}
                    {book.publication_year && (
                      <span style={{
                        marginLeft: 6, background: '#F3F4F6', padding: '1px 5px',
                        borderRadius: 4, fontWeight: 600, color: '#6B7280',
                      }}>{book.publication_year}년</span>
                    )}
                  </div>
                </div>
                <span style={{ fontSize: 11, color: '#A78BFA', flexShrink: 0 }}>선택 →</span>
              </button>
            ))}
          </div>
          {bookList.length < total && (
            <button
              onClick={handleLoadMore}
              disabled={loadingMore}
              style={{
                width: '100%', marginTop: 10, padding: '10px', borderRadius: 12,
                border: '1.5px solid #DDD6FE', background: '#F0EDFF',
                fontSize: 13, fontWeight: 700, color: '#5B4FCF',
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
            background: '#F0EDFF', borderRadius: 12, padding: '10px 14px',
            marginBottom: 12, display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <span style={{ fontSize: 20 }}>📖</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#1E1B4B' }}>{selected.bookname}</div>
              <div style={{ fontSize: 11, color: '#6D28D9' }}>{selected.authors}</div>
            </div>
            <button
              onClick={() => { setStep('books'); setSelected(null); setLibList([]); }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#9CA3AF', fontSize: 13 }}
            >다시선택</button>
          </div>

          {libList.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '20px', color: '#9CA3AF', fontSize: 13 }}>
              😅 부산 지역 도서관에 소장 정보가 없습니다
            </div>
          ) : (
            <>
              <div style={{ fontSize: 12, color: '#9CA3AF', marginBottom: 8 }}>
                부산 내 {libList.length}개 도서관 소장
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {libList.map((lib, i) => {
                  const canLoan = lib.loanAvailable === true;
                  return (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '10px 14px', borderRadius: 10,
                      background: canLoan ? '#ECFDF5' : '#F9FAFB',
                      border: `1px solid ${canLoan ? '#A7F3D0' : '#E5E7EB'}`,
                    }}>
                      <span style={{ fontSize: 16, flexShrink: 0 }}>{canLoan ? '✅' : '⏳'}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#1E1B4B' }}>{lib.libName}</div>
                        <div style={{ fontSize: 11, color: '#9CA3AF', marginTop: 1 }}>{lib.address}</div>
                      </div>
                      <span style={{
                        flexShrink: 0, fontSize: 11, fontWeight: 700, padding: '2px 8px',
                        borderRadius: 99,
                        background: canLoan ? '#D1FAE5' : '#F3F4F6',
                        color: canLoan ? '#065F46' : '#6B7280',
                      }}>
                        {canLoan ? '대출가능' : '대출중'}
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
              background: activeTab === tab.id ? '#5B4FCF' : '#F3F4F6',
              color: activeTab === tab.id ? '#fff' : '#6B7280',
            }}
          >{tab.label}</button>
        ))}
      </div>

      {/* ── 장르별 추천 ── */}
      {activeTab === 'recommend' && (
        <div>
          {/* 추천 근거 안내 */}
          <div style={{ background: '#F0EDFF', borderRadius: 12, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#5B4FCF' }}>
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
                  border: `1.5px solid ${displayGenre === genre ? '#5B4FCF' : '#E5E7EB'}`,
                  background: displayGenre === genre ? '#5B4FCF' : '#fff',
                  color: displayGenre === genre ? '#fff' : '#6B7280',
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
                  background: isRead ? '#F9FAFB' : '#fff',
                  border: `1px solid ${isRead ? '#E5E7EB' : '#EDE9FE'}`,
                  borderRadius: 14, padding: '14px 16px',
                  opacity: isRead ? 0.75 : 1,
                  position: 'relative',
                }}>
                  {isRead && (
                    <span style={{
                      position: 'absolute', top: 10, right: 12,
                      background: '#ECFDF5', color: '#059669',
                      fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99,
                    }}>✅ 읽었어요</span>
                  )}
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <div style={{
                      width: 44, height: 44, borderRadius: 10, flexShrink: 0,
                      background: 'linear-gradient(135deg, #5B4FCF, #9B59D0)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22,
                    }}>
                      {categoryEmoji(displayGenre)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 15, color: '#1E1B4B', marginBottom: 2 }}>
                        {book.title}
                      </div>
                      <div style={{ fontSize: 12, color: '#9CA3AF', marginBottom: 4 }}>
                        {book.author} · {book.pages}쪽
                        <span style={{
                          marginLeft: 8, background: '#F0EDFF', color: '#5B4FCF',
                          padding: '1px 7px', borderRadius: 99, fontSize: 11, fontWeight: 600,
                        }}>{book.tag}</span>
                      </div>
                      <div style={{ fontSize: 13, color: '#4B5563', marginBottom: 6, lineHeight: 1.5 }}>
                        {book.desc}
                      </div>
                      {/* 추천 근거 + 도서관 확인 */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <div style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          background: '#F8F7FF', border: '1px solid #DDD6FE',
                          borderRadius: 8, padding: '3px 8px', fontSize: 11, color: '#6D28D9',
                        }}>
                          📌 {book.source}
                        </div>
                        <button
                          onClick={() => goLibrarySearch(book.title)}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 3,
                            fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 8,
                            background: '#ECFDF5', border: '1px solid #A7F3D0',
                            color: '#065F46', cursor: 'pointer',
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
            <div style={{ fontSize: 13, fontWeight: 700, color: '#374151', marginBottom: 4 }}>
              📊 실시간 베스트셀러 바로가기
            </div>
            <div style={{ fontSize: 11, color: '#9CA3AF', marginBottom: 10 }}>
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
                    background: '#F9FAFB', border: '1px solid #E5E7EB',
                    textDecoration: 'none', color: '#374151',
                  }}
                >
                  <span style={{ fontSize: 22 }}>{site.emoji}</span>
                  <span style={{ fontSize: 12, fontWeight: 700 }}>{site.label}</span>
                  <span style={{ fontSize: 10, color: '#9CA3AF' }}>{site.sub}</span>
                </a>
              ))}
            </div>
          </div>

          {/* 구분선 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <div style={{ flex: 1, height: 1, background: '#E5E7EB' }} />
            <span style={{ fontSize: 12, color: '#9CA3AF', whiteSpace: 'nowrap' }}>편집부 선정 추천 도서</span>
            <div style={{ flex: 1, height: 1, background: '#E5E7EB' }} />
          </div>

          {/* 안내문 */}
          <div style={{
            background: '#FFFBEB', border: '1px solid #FDE68A',
            borderRadius: 12, padding: '10px 14px', marginBottom: 14, fontSize: 12, color: '#92400E', lineHeight: 1.6,
          }}>
            ℹ️ 아래 목록은 실시간 순위가 아닙니다. 어린이도서연구회·한국과학창의재단·학교도서관저널 추천 및 교과 연계도 기준으로 편집부가 선정했습니다 (2024년 기준).
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {CURATED_PICKS.map((book, i) => {
              const isRead = readTitles.has(book.title);
              return (
                <div key={i} style={{
                  display: 'flex', alignItems: 'flex-start', gap: 12,
                  background: isRead ? '#F9FAFB' : '#fff',
                  border: '1px solid #F3F4F6', borderRadius: 14,
                  padding: '12px 14px', opacity: isRead ? 0.75 : 1,
                }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: 8, flexShrink: 0,
                    background: '#F0EDFF',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18,
                  }}>
                    {categoryEmoji(book.genre)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 14, color: '#1E1B4B' }}>{book.title}</span>
                      {isRead && <span style={{ fontSize: 11, color: '#059669', fontWeight: 700 }}>✅ 읽었어요</span>}
                    </div>
                    <div style={{ fontSize: 12, color: '#9CA3AF', marginBottom: 4 }}>
                      {book.author} · {categoryEmoji(book.genre)} {book.genre}
                    </div>
                    <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 6 }}>{book.desc}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <div style={{
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        background: '#FFFBEB', border: '1px solid #FDE68A',
                        borderRadius: 8, padding: '3px 8px', fontSize: 11, color: '#92400E',
                      }}>
                        📌 {book.basis}
                      </div>
                      <button
                        onClick={() => goLibrarySearch(book.title)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 3,
                          fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 8,
                          background: '#ECFDF5', border: '1px solid #A7F3D0',
                          color: '#065F46', cursor: 'pointer',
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
