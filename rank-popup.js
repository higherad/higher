/**
 * RANK-POPUP.JS — 매장 순위 팝업·그래프 공용 모듈(순위조회·진행현황이 같은 팝업을 씀)
 * 색: 순위 상승 = 빨강, 하락 = 파랑. 순위권 밖('-')은 300위로 계산
 */
const esc = s => window.HI.esc(s);
export const OUT = 300;   // 순위권 밖 — 순위표와 같은 기준

const style = document.getElementById('rr-style') || document.createElement('style');   // 다시 불러와도 한 벌
style.id = 'rr-style';
style.textContent = `
  :is(#rank-page, .rr-pop) :is(.up, .down) { font-weight:700; }
  :is(#rank-page, .rr-pop) .up { color:#c92a2a; }
  :is(#rank-page, .rr-pop) .down { color:#2458b8; }
  :is(#rank-page, .rr-pop) .nd { color:var(--text2); }
  :is(#rank-page, .rr-pop) .rr-title { font-size:20px; font-weight:700; }
  :is(#rank-page, .rr-pop) .rr-sub { font-size:13px; color:var(--text2); margin-top:4px; }
  :is(#rank-page, .rr-pop) .rr-kpi { display:grid; grid-template-columns:repeat(4,1fr); border-top:1px solid var(--border); padding-top:18px; }
  :is(#rank-page, .rr-pop) .rr-kpi > div + div { border-left:1px solid var(--border); padding-left:22px; }
  :is(#rank-page, .rr-pop) .rr-kpi small { display:block; font-size:12px; color:var(--text2); }
  :is(#rank-page, .rr-pop) .rr-kpi b { font-size:26px; letter-spacing:-.6px; }
  :is(#rank-page, .rr-pop) .rr-kpi em { font-style:normal; font-size:12px; color:var(--text2); margin-left:6px; }
  :is(#rank-page, .rr-pop) .rr-chart { position:relative; }
  :is(#rank-page, .rr-pop) .rr-chart svg { display:block; width:100%; height:auto; overflow:visible; font:11px 'Pretendard',sans-serif; }
  :is(#rank-page, .rr-pop) .rr-tip { position:absolute; display:none; pointer-events:none; background:var(--text); color:var(--card); border-radius:7px; padding:5px 9px; font-size:12px; white-space:nowrap; transform:translate(-50%,-135%); }
  :is(#rank-page, .rr-pop) { --mark:#f28c1e; --marktext:#b4530a; }   /* 기준순위 표시(주황) */
  :is(#rank-page, .rr-pop) .rr-tag { font-size:13px; font-weight:700; paint-order:stroke; stroke:var(--card); stroke-width:4px; stroke-linejoin:round; }
  :is(#rank-page, .rr-pop) .rr-dot { display:inline-block; width:9px; height:9px; border-radius:50%; background:var(--mark); margin-right:5px; }
  :is(#rank-page, .rr-pop) .rr-none { height:180px; display:grid; place-items:center; color:var(--text2); font-size:13px; }
  .rr-pop { background:var(--card); border-radius:16px; padding:24px; width:640px; max-width:94vw; max-height:94vh; overflow-y:auto; overscroll-behavior:contain; }
  .rr-days { display:grid; grid-template-columns:repeat(5,1fr); gap:6px; margin-top:10px; }
  .rr-days > div { display:grid; grid-template-columns:1fr auto; align-items:baseline; background:var(--soft); border:1px solid transparent; border-radius:8px; padding:6px 9px; font-size:12px; }
  .rr-days small { grid-column:1/-1; font-size:11px; color:var(--text2); }
  .rr-days b { font-size:14px; }
  .rr-days .base { border-color:var(--mark); }
  .rr-days .base small { color:var(--marktext); font-weight:700; }
  .rr-days:not(.open) > .old { display:none; }
  .rr-more { display:block; width:100%; margin-top:10px; padding:9px; border:1px solid var(--border); border-radius:8px; background:var(--field); font:600 12px 'Pretendard',sans-serif; color:var(--text); cursor:pointer; }
  .rr-x { border:0; background:none; font-size:22px; color:var(--text2); cursor:pointer; line-height:1; }
  @media (max-width:768px) {
    :is(#rank-page, .rr-pop) .rr-kpi { grid-template-columns:1fr 1fr; gap:16px; }
    .rr-days { grid-template-columns:repeat(3,1fr); }
    :is(#rank-page, .rr-pop) .rr-kpi > div + div { border:0; padding:0; }
    :is(#rank-page, .rr-pop) :is(.rr-chart svg, .rr-tag) { font-size:19px; }   /* 그래프가 화면 폭에 맞게 줄어드는 만큼 글자는 키움 */
  }
`;
document.head.appendChild(style);

// 기록 없음 = null, 순위권 밖 = OUT
export const toRank = v => v == null || v === '' ? null : Number(v) > 0 ? Number(v) : OUT;
export const inRank = v => v != null && v < OUT;
export const text = v => v == null ? '–' : v >= OUT ? '권외' : v + '위';
export const shortDate = d => d.slice(5).replace('-', '/');

/* 처음 → 지금 변화. 어느 한쪽 기록이 없으면 비교 안 함, 순위권 밖을 드나들면 '진입'·'이탈' */
export function diffHtml(from, to) {
  if (from == null || to == null) return '<span class="nd">–</span>';
  if (from === to) return '<span class="nd">유지</span>';
  const up = from > to, label = from >= OUT ? '진입' : to >= OUT ? '이탈' : up ? `▲ ${from - to}` : `▼ ${to - from}`;
  return `<span class="${up ? 'up' : 'down'}">${label}</span>`;
}

/* 큰 그래프 — 위가 높은 순위, 순위권 밖·기록 없는 날은 점을 건너뜀 */
/* base = 기준순위 {date, rank} — 주면 기준일은 주황, 마지막 날은 초록으로 날짜·순위를 적음 */
export function chart(values, days, W = 640, base = null) {
  const pts = values.map((v, i) => [i, v]).filter(p => inRank(p[1]));
  if (!pts.length) return '<div class="rr-none">표시할 순위 기록이 없습니다</div>';
  const H = base ? 256 : 230, L = 44, R = 14, T = base ? 34 : 8, B = 24, bi = base ? days.indexOf(base.date) : -1;
  const shown = [...pts.map(p => p[1]), ...(bi >= 0 && inRank(base.rank) ? [base.rank] : [])];
  const lo = Math.max(1, Math.floor(Math.min(...shown)) - 2), hi = Math.ceil(Math.max(...shown)) + 2;
  const X = i => L + i * (W - L - R) / Math.max(1, values.length - 1), Y = v => T + (v - lo) / (hi - lo) * (H - T - B);
  const line = pts.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`), last = pts.at(-1);
  const ticks = [...new Set([0, 1, 2, 3].map(i => Math.round(lo + (hi - lo) * i / 3)))], step = Math.ceil(values.length / 7);
  // 순위권 밖은 맨 아래 선에 찍음
  const end = values.length - 1, at = (i, v) => [X(i), inRank(v) ? Y(v) : H - B];
  const tag = ([x, y], label, color, below) => `<text x="${Math.min(Math.max(x, L), W - R)}" y="${below ? y + 22 : y - 13}" text-anchor="${x < L + 80 ? 'start' : x > W - R - 80 ? 'end' : 'middle'}" class="rr-tag" fill="${color}">${label}</text>`;
  let marks = '';
  if (base) {
    const now = values[end], b = bi >= 0 ? at(bi, base.rank) : null, n = now == null ? null : at(end, now);
    const near = b && n && n[0] - b[0] < 230 && Math.abs(n[1] - b[1]) < 30, low = b && n && b[1] >= n[1];   // 두 글자가 겹칠 거리면 순위가 낮은 쪽을 점 아래에
    const isToday = days[end] === new Date().toLocaleDateString('sv-SE');
    if (b) marks += `<line x1="${b[0]}" x2="${b[0]}" y1="${b[1]}" y2="${H - B}" stroke="var(--mark)" stroke-width="1.5" stroke-dasharray="4 3"/><circle cx="${b[0]}" cy="${b[1]}" r="6.5" fill="var(--mark)" stroke="var(--card)" stroke-width="2"/>${tag(b, `기준 ${shortDate(base.date)} · ${text(base.rank)}`, 'var(--marktext)', near && low && b[1] + 24 < H - B)}`;
    if (n) marks += `<circle cx="${n[0]}" cy="${n[1]}" r="6.5" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/>${tag(n, `${isToday ? '오늘 ' : ''}${shortDate(days[end])} · ${text(now)}`, 'var(--accent)', near && !low && n[1] + 24 < H - B)}`;
  }
  return `<div class="rr-chart"><svg viewBox="0 0 ${W} ${H}" data-pts='${JSON.stringify(pts.map(p => [X(p[0]) / W, Y(p[1]) / H, shortDate(days[p[0]]), p[1]]))}'>
    ${ticks.map(k => `<line x1="${L}" x2="${W - R}" y1="${Y(k)}" y2="${Y(k)}" stroke="var(--border)"/><text x="${L - 8}" y="${Y(k) + 4}" text-anchor="end" fill="var(--text2)">${k}위</text>`).join('')}
    ${days.map((d, i) => i !== bi && (i % step || (bi >= 0 && Math.abs(X(i) - X(bi)) < 45)) ? '' : `<text x="${X(i)}" y="${H - 4}" text-anchor="middle" ${i === bi ? 'fill="var(--marktext)" font-weight="700"' : 'fill="var(--text2)"'}>${shortDate(d)}</text>`).join('')}
    <path d="M${X(pts[0][0])},${H - B}L${line.join('L')}L${X(last[0])},${H - B}Z" fill="var(--bar)" opacity=".13"/>
    <polyline points="${line.join(' ')}" fill="none" stroke="var(--bar)" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>
    ${marks || `<circle cx="${X(last[0])}" cy="${Y(last[1])}" r="5" fill="var(--accent)" stroke="var(--card)" stroke-width="2"/>`}</svg><div class="rr-tip"></div></div>`;
}

/* 그래프 안 어디든 마우스 = 가장 가까운 날의 순위 */
export function bindTip(el) {
  el.addEventListener('mousemove', e => {
    const svg = e.target.closest('svg[data-pts]');
    el.querySelectorAll('.rr-tip').forEach(t => { if (t.previousElementSibling !== svg) t.style.display = 'none'; });
    if (!svg) return;
    const box = svg.getBoundingClientRect(), x = (e.clientX - box.left) / box.width;
    const p = JSON.parse(svg.dataset.pts).reduce((a, q) => Math.abs(q[0] - x) < Math.abs(a[0] - x) ? q : a), tip = svg.nextElementSibling;
    tip.textContent = `${p[2]} · ${p[3]}위`;
    tip.style.cssText = 'display:block;left:0';   // 왼쪽 끝에 놓고 제 너비를 잰 뒤, 그래프 밖으로 나가지 않게(나가면 팝업에 가로 스크롤이 생김)
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(half, Math.min(box.width - half, p[0] * box.width))}px`;
    tip.style.top = `${p[1] * 100}%`;
  });
  el.addEventListener('mouseleave', () => el.querySelectorAll('.rr-tip').forEach(t => { t.style.display = 'none'; }));
}

/* x = {store, agency, keyword, mid, base: {date, rank}, ranks: {날짜: toRank 값}}, dates = 그래프 가로축 날짜(오래된 순), show = 처음에 보여 줄 날짜별 순위 일수(나머지는 더보기) */
function openDetail(x, dates, show) {
  // 기준일이 14일보다 전이면 그날부터 보여 줌
  const start = Math.min(Math.max(0, dates.length - 14), x.base ? (dates.indexOf(x.base.date) + 1 || Infinity) - 1 : Infinity);
  const days = dates.slice(start), v = days.map(d => x.ranks[d] ?? null), known = v.filter(r => r != null), now = v.at(-1) ?? null, best = known.length ? Math.min(...known) : null;
  const base = x.base ? toRank(x.base.rank) : null;
  const all = Object.keys(x.ranks).sort().reverse();   // 저장된 기록 전부, 최신순 — 변동은 바로 앞 기록과 비교
  const day = d => d.slice(0, 4) === all[0].slice(0, 4) ? shortDate(d) : d.slice(2).replaceAll('-', '/');   // 해가 다르면 연도까지
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `<div class="rr-pop" role="dialog" aria-label="${esc(x.store)} 순위">
    <div style="display:flex;justify-content:space-between;gap:12px"><div><div class="rr-title">${esc(x.store)}</div><div class="rr-sub">${esc(x.agency)} · ${esc(x.keyword)} · MID ${esc(x.mid)}</div></div><button type="button" class="rr-x" aria-label="닫기">&times;</button></div>
    <div style="margin:18px 0">${chart(v, days, 640, x.base && { date: x.base.date, rank: base })}</div>
    <div class="rr-kpi"><div><small>${x.base ? '<i class="rr-dot"></i>' : ''}기준순위${x.base?.date ? ` (${esc(shortDate(x.base.date))})` : ''}</small><b>${text(base)}</b></div><div><small>${shortDate(days.at(-1))}</small><b>${text(now)}</b></div><div><small>최근 ${days.length}일 최고</small><b>${text(best)}</b></div><div><small>기준순위 대비</small><b>${diffHtml(base, now)}</b></div></div>
    <div class="rr-sub" style="margin-top:20px"><b style="color:var(--text)">전체 순위</b> ${all.length}일</div>
    <div class="rr-days">${all.map((d, i) => `<div class="${d === x.base?.date ? 'base' : ''}${i < show ? '' : ' old'}"><small>${day(d)}${d === x.base?.date ? ' 기준' : ''}</small><b>${text(x.ranks[d])}</b>${i < all.length - 1 ? diffHtml(x.ranks[all[i + 1]], x.ranks[d]) : ''}</div>`).join('')}</div>
    ${all.length > show ? `<button type="button" class="rr-more" aria-expanded="false">더보기 (${all.length - show}일)</button>` : ''}
  </div>`;
  ov.onclick = e => { if (e.target === ov || e.target.closest('.rr-x')) ov.remove(); };
  ov.querySelector('.rr-more')?.addEventListener('click', e => {
    const open = ov.querySelector('.rr-days').classList.toggle('open');
    e.target.textContent = open ? '접기' : `더보기 (${all.length - show}일)`;
    e.target.setAttribute('aria-expanded', open);
  });
  bindTip(ov);
  document.querySelector('.rr-pop')?.parentElement.remove();   // 불러오는 동안 두 번 눌러도 하나만
  document.body.appendChild(ov);
  ov.querySelector('.rr-x').focus();
}

/* 매장 하나의 전체 기록을 읽어 팝업을 띄움(순위조회 목록·진행현황 순위 버튼) */
export async function openRankPopup(slot, show = 30) {
  if (!slot?.mid) { alert('MID 정보가 없습니다.'); return; }
  const [saved, bases] = await Promise.all([window.HI.getRanks(slot.mid), window.HI.getRankBase().catch(() => ({}))]);
  const ranks = Object.fromEntries(Object.entries(saved).map(([d, r]) => [d, toRank(r?.rank)])), days = Object.keys(ranks).sort();
  if (!days.length) { alert('저장된 순위 기록이 없습니다.'); return; }
  // 가로축 = 마지막 기록일까지 14~31일을 하루씩 — 기록이 빈 날도 자리를 둠
  const ms = d => Date.parse(`${d}T00:00:00Z`), last = ms(days.at(-1)), n = Math.min(31, Math.max(14, (last - ms(days[0])) / 864e5 + 1));
  const dates = Array.from({ length: n }, (_, i) => new Date(last - (n - 1 - i) * 864e5).toISOString().slice(0, 10));
  openDetail({ store: slot.storeName || '-', agency: slot.agencyId || '-', keyword: String(slot.rankKeyword || '-'), mid: String(slot.mid), base: bases[String(slot.mid).trim()], ranks }, dates, show);
}
