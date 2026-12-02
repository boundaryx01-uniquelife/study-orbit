// 색 배지 위 글자색: 밝은 배경엔 어두운 글자, 어두운 배경엔 흰 글자.
export function textOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  // 흰 글자와 어두운 글자(#1a1206) 중 대비가 더 큰 쪽을 고른다.
  const onWhite = 1.05 / (L + 0.05), onDark = (L + 0.05) / 0.0574;
  return onDark > onWhite ? '#1a1206' : '#fff';
}
