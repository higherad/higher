// hi-store.js 핵심 로직 자가검사 — 메모리 가짜 RTDB에 붙여 실행: node hi-store.test.mjs
// (firebase CDN import를 가짜로 바꿔 로드. 브라우저 전용 부분(리스너·로그인)은 검사 안 함)
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const tree = {};
const parts = p => p.split('/').filter(Boolean);
const read = p => parts(p).reduce((n, k) => (n == null ? undefined : n[k]), tree);
function write(p, v) {
  const ks = parts(p), last = ks.pop();
  let n = tree;
  for (const k of ks) n = n[k] ??= {};
  if (v?.inc !== undefined) n[last] = (n[last] || 0) + v.inc;
  else if (v === null || v === undefined) delete n[last]; else n[last] = structuredClone(v);
}
const snap = (path, v) => ({ key: parts(path).pop(), exists: () => v !== undefined && v !== null, val: () => structuredClone(v ?? null) });
let seq = 0;
const fb = {
  onAuthStateChanged: () => {}, initializeApp: () => ({}), getDatabase: () => ({}), getAuth: () => ({ authStateReady: () => Promise.resolve(), currentUser: { getIdToken: async () => 't' } }),
  ref: (_db, path = '') => ({ path }),
  query: (r, ...f) => ({ path: r.path, filters: f }),
  orderByChild: f => ({ child: f }), equalTo: v => ({ eq: v }), startAt: v => ({ start: v }), orderByKey: () => ({}), limitToLast: () => ({}),
  get: async r => {
    let v = read(r.path);
    const child = r.filters?.find(f => f.child)?.child, eq = r.filters?.find(f => 'eq' in f);
    if (child && eq && v) v = Object.fromEntries(Object.entries(v).filter(([, x]) => x[child] === eq.eq));
    return snap(r.path, v && typeof v === 'object' && Object.keys(v).length === 0 ? undefined : v);
  },
  set: async (r, v) => write(r.path, v),
  update: async (r, obj) => { for (const [k, v] of Object.entries(obj)) write(`${r.path}/${k}`, v); },
  remove: async r => write(r.path, null),
  push: r => ({ path: `${r.path}/k${++seq}`, key: `k${++seq}` }),
  onValue: (r, cb) => { cb(snap(r.path, read(r.path))); return () => {}; }, onChildAdded() {}, onChildChanged() {}, onChildRemoved() {},
  onDisconnect: () => ({ remove() {}, cancel: () => Promise.resolve() }),
  goOffline() {}, goOnline() {}, increment: inc => ({ inc }),
  runTransaction: async (r, fn) => { const nv = fn(read(r.path) ?? null); if (nv === undefined) return { committed: false }; write(r.path, nv); return { committed: true }; },
  signInWithEmailAndPassword: async () => ({ user: { uid: 'u' } }), signOut: async () => {},
};
globalThis.__fb = fb;
globalThis.window = { addEventListener() {} };
globalThis.localStorage = { getItem: () => null };
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.fetch = async () => ({ ok: true, json: async () => ({}) });

let src = readFileSync(new URL('./hi-store.js', import.meta.url), 'utf8')
  .replace(/import \{([^}]*)\}\s*from "[^"]+";/g, (_, names) =>
    `const {${names.replace(/(\w+) as (\w+)/g, '$1: $2')}} = globalThis.__fb;`);
const { default: HI, remainingAfterCancel, kwCategoryOf } = await import('data:text/javascript,' + encodeURIComponent(src));

// ── 접수: live + 키워드 분리 ──
tree.hi = { users: { u1: { username: 'u1', agencyId: 'A', unitPrice: 30, yupflPrices: { 풀스택: 13 } } } };
const c = await HI.addCampaign({ agencyId: 'A', userId: 'u1', mid: '111', searchKeyword: 'kw1', days: 3, dailyTarget: 10, createdAt: '2026-10-01T01:02:03.000Z' });
assert.equal(tree.hi.campaigns.live[c._key].unitPrice, 30, '접수 시 회원 단가 고정');
assert.deepEqual(tree.hi.campaigns.live[c._key].yupflPrices, { 풀스택: 13 }, '유입플 업체 단가도 접수 시 고정');
assert.equal(tree.hi.campaigns.live[c._key].searchKeyword, undefined, '캠페인 레코드엔 키워드 없음');
assert.equal(tree.hi.campaign_keywords[c._key].search, 'kw1');

// ── 키워드 수정 → 이력 ──
assert.equal(tree.hi.campaigns.live[c._key].searchKwCount, 1);
await HI.updateCampaign(c._key, { searchKeyword: 'kw2, kw3 ,', memo: 'm' });
assert.equal(tree.hi.campaigns.live[c._key].searchKwCount, 2, '키워드 개수 필드 갱신');
await HI.updateCampaign(c._key, { searchKeyword: 'kw2' });
assert.equal(tree.hi.campaign_keywords[c._key].search, 'kw2');
assert.equal(tree.hi.campaign_keywords[c._key].history.search.at(-1).keyword, 'kw2');
assert.equal(tree.hi.campaigns.live[c._key].memo, 'm');

// ── 종료: live → closed 이동, 필드 보존 ──
await HI.updateCampaign(c._key, { status: 'expired' });
assert.equal(tree.hi.campaigns.live[c._key], undefined, 'live에서 빠짐');
assert.equal(tree.hi.campaigns.closed[c._key].status, 'expired');
assert.equal(tree.hi.campaigns.closed[c._key].memo, 'm', '이동 시 필드 보존');

// ── 휴지통 → 복구(원래 상태가 live면 live로) ──
await HI.updateCampaign(c._key, { status: 'active' });
const cs = tree.hi.campaigns.live[c._key], cgk = HI.settleGroupKey(cs), cTgt = cs.dailyTarget * cs.days;
tree.hi.settle_snapshots = { [cgk]: { amount: 10000, totalTarget: 500, slotCount: 3, unitPrice: 20 } };
await HI.trash(c._key);
assert.equal(tree.hi.campaigns.closed[c._key].originalStatus, 'active');
assert.equal(tree.hi.settle_snapshots[cgk].amount, 10000 - cTgt * (cs.unitPrice || 20), '휴지통 → 저장된 정산 금액에서 빠짐');
assert.equal(tree.hi.settle_snapshots[cgk].slotCount, 2);
await HI.restore(c._key);
assert.deepEqual(tree.hi.settle_snapshots[cgk], { amount: 10000, totalTarget: 500, slotCount: 3, unitPrice: 20 }, '복구 → 원래 금액');
delete tree.hi.settle_snapshots;
assert.equal(tree.hi.campaigns.live[c._key].status, 'active');
assert.equal(tree.hi.campaigns.live[c._key].originalStatus, undefined, '복구 후 휴지통 필드 제거');
assert.equal(tree.hi.campaigns.closed[c._key], undefined);

// ── 일괄 종료 + MID 조회(양쪽 노드) ──
await HI.expire([c._key]);
assert.equal(tree.hi.campaigns.closed[c._key].status, 'expired');
assert.equal((await HI.getByMid('111')).length, 1);

// ── 예약 취소 후 일수·종료일 ──
assert.deepEqual(remainingAfterCancel({ startDate: '2026-10-01', endDate: '2026-10-05', days: 5 }, ['2026-10-04', '2026-10-05'], []),
  { days: 3, endDate: '2026-10-03' });
assert.deepEqual(remainingAfterCancel({ startDate: '2026-10-01', endDate: '2026-10-05', days: 5 }, ['2026-10-05'], ['2026-10-05']),
  { days: 5, endDate: '2026-10-05' }, '남은 항목 있는 날짜는 유지');

// ── 정산 묶음 키·대상 ──
const base = { createdAt: '2026-10-01T01:02:03.000Z', agencyId: '[단독]A.B', userId: 'u1' };
assert.ok(HI.settleGroupKey({ ...base, origin: 'ha' }).endsWith('___단독_A_B__u1'));
assert.ok(HI.settleGroupKey({ ...base, origin: 'kp' }).endsWith('___단독_A_B__u1'), '옛 김프로 출처도 회원 아이디로 묶음');
assert.ok(!HI.settleGroupKey(base).includes('['), 'RTDB 금지문자 치환');
assert.equal(HI.isBillable({ status: 'expired' }), true);
assert.equal(HI.isBillable({ status: 'deleted' }), false);
assert.equal(HI.isBillable({ status: 'active', isRequeue: true }), false);

// ── 영구삭제 ──
tree.hi.billing = { paid: { [c._key]: true } };
await HI.permanentDelete(c._key);
assert.equal(tree.hi.campaigns.closed[c._key], undefined);
assert.equal(tree.hi.campaign_keywords[c._key], undefined);
assert.equal(tree.hi.billing.paid?.[c._key], undefined);

// ── 승인 시 충전·입금 도장(오렌지) — 실제 충전 없이 기록만, 새 묶음은 금액 필드까지, 기존 스냅샷은 금액 보존 ──
globalThis.sessionStorage.getItem = () => JSON.stringify({ username: 'admin', name: '관리자' });
tree.hi.users = { o: { username: 'o', agencyId: '[단독]오렌지', unitPrice: 20 } };
const o1 = { _key: 'o1', status: 'active', agencyId: '[단독]오렌지', userId: 'o', createdAt: '2026-10-13T10:00:05.000Z', dailyTarget: 10, days: 3, unitPrice: 20, deductAmount: 7 };
const o2 = { ...o1, _key: 'o2', status: 'pending', dailyTarget: 5 };
const gk = HI.settleGroupKey(o1);
await HI.stampChargeAndPaid([o1, o2]);
assert.equal(tree.hi.settle_snapshots?.[gk], undefined, '묶음에 미승인 건이 있으면 도장 안 찍음');
await HI.stampChargeAndPaid([o1, { ...o2, status: 'deleted' }]);
assert.equal(tree.hi.settle_snapshots[gk].amount, 30 * 20, '미승인 건을 지우면 남은 건만으로 도장');
delete tree.hi.settle_snapshots[gk]; delete tree.hi.billing.paid.o1;
await HI.stampChargeAndPaid([o1, { ...o2, status: 'split' }]);
const s1 = tree.hi.settle_snapshots[gk];
assert.equal(s1.amount, (30 + 15) * 20, '새 묶음 금액 = 묶음 전체');
assert.equal(s1.slotCount, 2);
assert.equal(s1.deductAmt, 14);
assert.equal(s1.chargeConfirmedByName, '관리자', '충전 담당자 = 로그인 직원');
assert.equal(s1.confirmedBy, 'admin', '입금 담당자 = 로그인 직원');
assert.equal(s1.chargeApiAmount, 900);
assert.ok(tree.hi.billing.paid.o1 && tree.hi.billing.paid.o2, '묶음 캠페인 입금 표시');
tree.hi.settle_snapshots = { [gk]: { amount: 123, timeKey: s1.timeKey } };  // 과거 날짜 고정분
await HI.stampChargeAndPaid([o1]);
assert.equal(tree.hi.settle_snapshots[gk].amount, 123, '고정 금액은 건드리지 않음');
assert.equal(tree.hi.settle_snapshots[gk].chargeConfirmedByName, '관리자');

// ── 강제종료(접수관리 환불 창이 쓰는 값): 새 캠페인 없음, 다음 날 종료 ──
const f1 = await HI.addCampaign({ agencyId: 'A', userId: 'u1', mid: '777', searchKeyword: 'fk', days: 10, dailyTarget: 50, unitPrice: 20,
  startDate: '2026-10-10', endDate: '2026-10-19' });
const fPending = await HI.addCampaign({ agencyId: 'A', userId: 'u1', mid: '777', days: 5, dailyTarget: 10, startDate: '2026-10-14', endDate: '2026-10-18' });
await HI.updateCampaign(f1._key, { status: 'active' });
const liveCount = Object.keys(tree.hi.campaigns.live).length;
await HI.updateCampaign(f1._key, { status: 'force_stopped', origEndDate: f1.endDate, forceStoppedAt: '2026-10-14' });
assert.equal(Object.keys(tree.hi.campaigns.live).length, liveCount, '새 캠페인을 만들지 않음');
const fs1 = tree.hi.campaigns.live[f1._key];
assert.equal(fs1.status, 'force_stopped');
assert.equal(fs1.origEndDate, '2026-10-19');
assert.equal(fs1.forceStoppedAt, '2026-10-14');
assert.equal(fs1.days, 10, '원 캠페인 일수(금액) 그대로');
assert.equal(HI.isBillable(fs1), true, '강제종료도 정산 대상');
assert.equal(tree.hi.campaigns.live[fPending._key].status, 'pending', '승인 전 캠페인은 안 건드림');
assert.equal(HI.shouldExpire(tree.hi.campaigns.live[f1._key], '2026-10-14'), false, '강제종료 당일은 유지');
assert.equal(HI.shouldExpire(tree.hi.campaigns.live[f1._key], '2026-10-15'), true);
await HI.expire([f1._key]);
assert.equal(tree.hi.campaigns.closed[f1._key].status, 'expired');
assert.equal(tree.hi.campaigns.closed[f1._key].endDate, '2026-10-14', '종료일 = 강제종료일');

// ── 일 목표 분할 표시: 승인 때 고정한 값이 있을 때만 ──
assert.equal(HI.dailySplitHtml({ dailyTarget: 100, days: 3 }), '', '승인 전(고정값 없음)은 표시 안 함');
const splitHtml = HI.dailySplitHtml({ dailyTarget: 100, days: 3, yupflTarget: 35, deductTarget: 90, createdAt: '2026-10-01T00:00:00.000Z' });
assert.ok(splitHtml.includes('리워드 35') && splitHtml.includes('유입플 35') && splitHtml.includes('차감 30'), splitHtml);

// ── 순위키워드 분류: 만들 때(대기부터) 저장, 없으면 접수·승인 때 1회, 이후 설정이 바뀌어도 유지 ──
const cats = [{ name: '맛집', keywords: ['맛집', '식당'] }, { name: '병원', keywords: ['피부과'] }];
assert.equal(kwCategoryOf('강남 맛집', cats), '맛집', '공백 무시 포함');
assert.equal(kwCategoryOf('강남피부과', cats), '병원');
assert.equal(kwCategoryOf('강남카페', cats), '', '해당 없음');
tree.hi.kw_categories = cats;
const k1 = await HI.addCampaign({ agencyId: 'A', userId: 'u1', mid: '222', rankKeyword: '역삼 식당', days: 1, dailyTarget: 1 });
assert.equal(tree.hi.campaigns.live[k1._key].category, '맛집', '만들 때(대기) 저장');
tree.hi.kw_categories = null;
const k0 = await HI.addCampaign({ agencyId: 'A', userId: 'u1', mid: '223', rankKeyword: '역삼 식당', days: 1, dailyTarget: 1 });
assert.equal(tree.hi.campaigns.live[k0._key].category, undefined, '분류 설정 없으면 비움');
tree.hi.kw_categories = cats;
await HI.updateCampaign(k0._key, { status: 'accepted' });
assert.equal(tree.hi.campaigns.live[k0._key].category, '맛집', '비어 있으면 접수 때 저장');
tree.hi.kw_categories = [{ name: '기타', keywords: ['식당'] }];
await HI.updateCampaign(k1._key, { status: 'active' });
assert.equal(tree.hi.campaigns.live[k1._key].category, '맛집', '이미 있으면 안 바꿈');

// 정산 금액 = 전체 × 리워드 단가(유입플 몫 포함), 리워드·유입플 열은 각 단가(금액에 안 더함)
const u1 = { unitPrice: 30, yupflPrices: { 풀스택: 20 } };
assert.deepEqual(HI.slotBill({ dailyTarget: 100, days: 2, yupflAmount: 5 }, u1), { amount: 6000, reward: 5995, yupfl: 5, missing: [], byVendor: { 프리미엄: 5 } });
assert.deepEqual(HI.slotBill({ dailyTarget: 100, days: 2, yupflByVendor: { 풀스택: 28, 부산: 12 } }, u1),
  { amount: 100 * 2 * 30, reward: 60 * 2 * 30, yupfl: 28 * 2 * 20, missing: ['부산'], byVendor: { 풀스택: 28 * 2 * 20, 부산: 0 } });
assert.equal(HI.slotBill({ dailyTarget: 10, days: 1, unitPrice: 50, yupflByVendor: { 풀스택: 4 } }, u1).amount, 10 * 50, '캠페인 고정 단가 우선');
assert.deepEqual(HI.slotBill({ dailyTarget: 10, days: 1, unitPrice: 50, yupflPrices: { 풀스택: 13 }, yupflByVendor: { 풀스택: 4, 부산: 2 } }, { unitPrice: 30, yupflPrices: { 풀스택: 99, 부산: 21 } }).byVendor,
  { 풀스택: 4 * 13, 부산: 2 * 21 }, '업체 단가도 접수 때 고정값 우선, 그때 없던 업체만 지금 회원 단가');

// 지출: 리워드 = 전체 − 유입플 − 차감 수량 × 리워드 원가, 유입플 업체별 × 업체 원가(없으면 0 + missing), 차감 = 정산 차감 금액
const costs = { reward: 10, yupfl: { 풀스택: 8 } };
assert.deepEqual(HI.slotCost({ dailyTarget: 100, days: 2, deductTarget: 20, deductAmount: 600, yupflByVendor: { 풀스택: 28, 부산: 12 }, createdAt: '2026-10-01T00:00:00.000Z' }, costs),
  { rewardQty: 200 - 80 - 20, yupflDay: { 풀스택: 28, 부산: 12 }, reward: 1000, yupfl: { 풀스택: 448, 부산: 0 }, total: 1448, deduct: 600, missing: ['부산'] });
assert.deepEqual(HI.slotCost({ dailyTarget: 100, days: 1, yupflTarget: 40, createdAt: '2026-10-01T00:00:00.000Z' }, costs).yupfl, { 풀스택: 320 }, '업체 분류 전 유입플은 풀스택');
assert.deepEqual(HI.slotCost({ dailyTarget: 100, days: 1, yupflTarget: 40 }, costs).missing, ['프리미엄'], '9/23 이전 예전 분할은 프리미엄 원가');
assert.deepEqual(HI.slotCost({ dailyTarget: 10, days: 1 }, {}).missing, ['리워드']);
assert.equal(HI.slotCost({ dailyTarget: 10, days: 1 }, { reward: [{ name: '리워드', price: 7 }, { name: '블랙', price: 99 }] }).reward, 70, '리워드 원가는 첫 줄');
assert.deepEqual(HI.yupflDaily([
  { status: 'active', startDate: '2026-10-15', endDate: '2026-10-21', yupflByVendor: { 풀스택: 100, 부산: 20 } },
  { status: 'split', startDate: '2026-10-10', endDate: '2026-10-15', yupflTarget: 30 },
  { status: 'active', startDate: '2026-10-16', endDate: '2026-10-22', yupflByVendor: { 풀스택: 999 } },
  { status: 'force_stopped', startDate: '2026-10-10', endDate: '2026-10-20', yupflByVendor: { 풀스택: 999 } },
], '2026-10-15'), { 풀스택: 130, 부산: 20 }, '그날 진행 중인 캠페인만 업체별 합산');
{
  const day = { status: 'active', startDate: '2026-10-15', endDate: '2026-10-21' };
  assert.deepEqual(HI.yupflDaily([
    { ...day, mid: '1', fullstackDaily: [{ name: '기본', n: 60 }, { name: '지도', n: 60 }] },
    { ...day, mid: 1, fullstackDaily: { 0: { name: '기본', n: 200 } }, yupflByVendor: { 풀스택: 250, 부산: 100 } },
    { ...day, mid: '2', fullstackDaily: false, yupflByVendor: { 풀스택: 999 } },
    { ...day, mid: '3', yupflByVendor: { 풀스택: 30 } },
  ], '2026-10-15'), { 부산: 100, 풀스택: 150 }, '풀스택 = 사이트 수량, 같은 MID 한 번(작은 쪽), false = 0, 동기화 전 = 배분값');
  const c = [{ ...day, mid: '1', yupflByVendor: { 풀스택: 30, 부산: 20 } }];
  assert.deepEqual(HI.yupflDaily(c, '2026-10-15', { 풀스택: 700 }), { 풀스택: 700, 부산: 20 }, '사이트 수량이 있는 업체는 그 값');
  assert.deepEqual(HI.yupflDaily(c, '2026-10-15', { 부산: 0 }), { 풀스택: 30 }, '사이트에 없으면 빠짐');
}

// 지출 고정은 없는 키만 — 이미 고정된 묶음은 덮지 않음
assert.equal(await HI.freezeCostSnapshots({ g1: { total: 100 } }), 1);
assert.equal(await HI.freezeCostSnapshots({ g1: { total: 999 }, g2: { total: 5 } }), 1);
assert.equal(tree.hi.cost_snapshots.g1.total, 100, '고정 금액 유지');

// 지출 고정 금액: 휴지통 이동 시 그 캠페인 몫(고정 때 저장한 slots[key])만큼 빼고, 복구하면 되돌림
{
  tree.hi.campaigns = { live: {}, closed: {} };
  const cA = await HI.addCampaign({ agencyId: 'A', userId: 'u1', mid: 'm', dailyTarget: 10, days: 2, createdAt: '2026-10-01T01:00:00.000Z' });
  const gk = HI.settleGroupKey(tree.hi.campaigns.live[cA._key]);
  await HI.updateCampaign(cA._key, { status: 'active' });
  tree.hi.cost_snapshots = { [gk]: { count: 2, tgt: 40, reward: 300, total: 500, deduct: 0, yupfl: { 풀스택: 200 },
    slots: { [cA._key]: { tgt: 20, reward: 100, total: 150, deduct: 0, yupfl: { 풀스택: 50 } } } } };
  await HI.trash(cA._key);
  assert.deepEqual({ ...tree.hi.cost_snapshots[gk], slots: undefined }, { count: 1, tgt: 20, reward: 200, total: 350, deduct: 0, yupfl: { 풀스택: 150 }, slots: undefined });
  await HI.restore(cA._key);
  assert.equal(tree.hi.cost_snapshots[gk].total, 500, '복구하면 되돌림');
  assert.equal(tree.hi.cost_snapshots[gk].count, 2);
}

// 엑셀 접수 완전히 같은 행 표시(합치지 않음)
{
  const R = (d, note = '', kw = 'k', valid = true) => ({ mid: '1', rankKeyword: kw, startDate: '2026-10-20', days: 7, dailyTarget: d, note, valid });
  const o = HI.markSameRows([R(100), R(100), R(100, '풀스택'), R(100, '', 'k2'), R(200), R(100, '', 'k', false)]);
  assert.deepStrictEqual(o.map(r => r.sameCount ?? 0), [2, 2, 0, 0, 0, 0], '완전히 같은 유효 행만 표시');
  assert.equal(o.length, 6, '행 수 그대로');
}
assert.equal(HI.esc('<a href="x">&</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
// 일 목표 분할 표시 — 전부 유입플이면 상품별 수량(풀스택은 고정 비율, 그 밖은 캠페인 타입 상품 이름), 섞이면 리워드(캠페인 타입 이름)·업체명
{
  const base = { createdAt: '2026-11-12T00:00:00.000Z', dailyTarget: 100, days: 7 };
  const txt = s => HI.dailySplitHtml({ ...base, ...s }).replace(/<[^>]+>/g, '');
  assert.equal(txt({ yupflTarget: 100, yupflByVendor: { 풀스택: 100 }, fullstackFix: [{ name: '기본(로그인O)', ratio: 0.55 }, { name: '카톡(길찾기)', ratio: 0.45 }] }), '기본 55 · 카톡(길찾기) 45');
  assert.equal(txt({ yupflTarget: 100, yupflByVendor: { 부산: 100 }, vendorProducts: { 부산: ['부산'] } }), '부산 100');
  assert.equal(txt({ yupflTarget: 90, yupflByVendor: { 부산: 90 }, vendorProducts: { 부산: ['저장'] }, deductTarget: 70 }), '저장 90 · 차감 10');
  assert.equal(txt({ yupflTarget: 50, yupflByVendor: { 풀스택: 50 } }), '리워드 50 · 풀스택 50');
  assert.equal(txt({ yupflTarget: 100, yupflByVendor: { 풀스택: 100 }, fullstackFix: [{ name: '알림받기(XN-F)', ratio: 0.6 }, { name: '테스트A(XU)', ratio: 0.4 }] }), '알림받기 60 · 테스트A 40', '사이트 코드 뗌');
}
// 비율 배지 — 풀스택에 이어 넣은 리워드 건은 '풀스택' + 바뀐 내역, 그 밖은 설명 없음
{
  const rw = { reward: 100, yupfl: 0 }, title = h => h.match(/title="([^"]*)"/)?.[1], label = h => h.replace(/<[^>]+>/g, '');
  const moved = HI.ratioBadgeHtml(rw, { fsRevived: true, fullstackOrder: { start: '2026-12-21' } });
  assert.equal(label(moved), '풀스택');
  assert.ok(moved.includes('background:#fff;box-shadow') && !HI.ratioBadgeHtml(rw, {}).includes('background:#fff'), '바뀐 건만 흰 배경+청록 테두리');
  assert.equal(title(moved), '리워드 → 풀스택\n· 12/21부터 풀스택 진행');
  assert.equal(label(HI.ratioBadgeHtml(rw, {})), '리워드');
  assert.equal(title(HI.ratioBadgeHtml(rw, {})), undefined);
  assert.equal(title(HI.ratioBadgeHtml({ reward: 0, yupfl: 100, vendor: '부산' })), undefined);
}
// 입금 안내 문구 — 환불 잔액은 남아 있을 때만
{
  const o = { camp: 2, parts: [{ goal: 1100, unit: 27, gross: 29700 }], refund: 29700, dep: 0 };
  assert.ok(HI.settleMsg({ ...o, refundLeft: 13500 }).includes('• 금액: 0원 (VAT 별도)\n\n• 환불 잔액: 13,500원\n\n• 은행'));
  assert.ok(!HI.settleMsg(o).includes('잔액'));
}
const realGetLive = HI.getLive;
HI.getLive = async () => Object.entries(tree.hi.campaigns.live || {}).map(([k, v]) => ({ ...v, _key: k })); // 가짜 DB엔 목록 이벤트가 없어 직접 읽음
// 휴지통 이동 → 자동 차감한 환불이 묶음 금액을 넘으면 넘친 만큼 환불 예정으로 되돌림
for (const [when, createdAt, hasSnap] of [['오늘', new Date().toISOString(), false], ['오늘 도장', new Date().toISOString(), true], ['지난 날짜', '2026-11-02T05:00:00.000Z', true]]) {
  const add = (dailyTarget, days) => HI.addCampaign({ agencyId: 'R', userId: 'r1', mid: '9', unitPrice: 27, dailyTarget, days, createdAt });
  const [a, b, x] = [await add(200, 2), await add(100, 7), await add(200, 2)];
  const sk = HI.settleGroupKey(a), rk = HI.refundGroupKey(a);
  const setup = (refund, applied) => {
    tree.hi.billing = { ...tree.hi.billing, refunds: { [rk]: refund } };
    tree.hi.pending_refunds = { p1: { agencyId: 'R', amount: 54000, remaining: 54000 - applied, applied: { [sk]: applied }, completedAt: 't' } };
    tree.hi.settle_snapshots = hasSnap ? { [sk]: { amount: 40500 - refund, refund, totalTarget: 1500, slotCount: 3 } } : {};
  };
  const now = () => [tree.hi.billing.refunds[rk], tree.hi.pending_refunds.p1.remaining, tree.hi.pending_refunds.p1.applied[sk], tree.hi.settle_snapshots[sk]?.amount];
  setup(40500, 40500);
  await HI.trash(x._key);
  assert.deepEqual(now(), [29700, 24300, 29700, hasSnap ? 0 : undefined], `${when}: 넘친 환불만 되돌림`);
  assert.equal(tree.hi.pending_refunds.p1.completedAt, undefined, '다시 남은 금액이 생기면 완료 해제');
  await HI.trash(a._key); await HI.trash(b._key);
  assert.deepEqual(now(), [undefined, 54000, 0, hasSnap ? 0 : undefined], `${when}: 다 지우면 전액 되돌림`);
  for (const s of [a, b, x]) await HI.restore(s._key);
  setup(10000, 10000);
  await HI.trash(x._key);
  assert.deepEqual(now().slice(0, 3), [10000, 44000, 10000], `${when}: 환불이 묶음 금액 이하면 그대로`);
  await HI.restore(x._key);
  setup(40500, 5000); // 35,500원은 직접 넣은 환불
  await HI.trash(x._key);
  assert.deepEqual(now().slice(0, 3), [35500, 54000, 0], `${when}: 자동 차감분까지만 되돌림`);
  await HI.restore(x._key);
  // 일목표·일수·단가를 줄여도 같음(지난 날짜 묶음은 금액이 고정이라 그대로)
  const past = when === '지난 날짜';
  for (const [patch, left] of [[{ dailyTarget: 100 }, 35100], [{ days: 1 }, 35100], [{ unitPrice: 20 }, 37700], [{ dailyTarget: 300 }, 40500], [{ memo: 'm' }, 40500]]) {
    setup(40500, 40500);
    await HI.updateCampaign(x._key, patch);
    const kept = past ? 40500 : left;
    assert.deepEqual(now(), [kept, 54000 - kept, kept, hasSnap ? 0 : undefined], `${when}: ${JSON.stringify(patch)} 수정`);
    if (hasSnap && !past && patch.dailyTarget === 100) assert.equal(tree.hi.settle_snapshots[sk].totalTarget, 1300, '고정될 전체 목표도 같이');
    await HI.updateCampaign(x._key, { dailyTarget: 200, days: 2, unitPrice: 27 });
  }
  for (const s of [a, b, x]) await HI.permanentDelete(s._key);
  delete tree.hi.settle_snapshots; delete tree.hi.pending_refunds; delete tree.hi.billing.refunds;
}
HI.getLive = realGetLive;
// 환불 창 등록 — 다음 날(시작 전이면 시작일)부터 종료일까지. 등록은 영업점·날짜별 1건에 합산, 같은 캠페인은 한 번만
{
  const s = { dailyTarget: 200, days: 7, startDate: '2026-12-29', endDate: '2027-01-04', unitPrice: 27 };
  assert.deepEqual(HI.stopRefund(s, null, '2026-12-30'), { from: '2026-12-31', days: 5, amount: 27000 });
  assert.equal(HI.stopRefund(s, null, '2026-12-20').days, 7, '시작 전이면 전체');
  assert.equal(HI.stopRefund(s, null, '2027-01-04').amount, 0, '마지막 날이면 0');
  const k1 = (await HI.addCampaign({ ...s, agencyId: 'A', userId: 'u', mid: '1', storeName: 'x' }))._key;
  const k2 = (await HI.addCampaign({ ...s, agencyId: 'A', userId: 'u', mid: '2', storeName: 'y' }))._key;
  const recs = () => Object.entries(tree.hi.pending_refunds);
  await HI.addPendingRefund('[단독]A.b', 27000, k1); await HI.addPendingRefund('[단독]A.b', 27000, k1);
  assert.deepEqual(recs().map(([, p]) => [p.amount, p.remaining]), [[27000, 27000]], '재시도해도 한 번만');
  assert.ok(!/[.#$\[\]\/]/.test(recs()[0][0]), '경로에 못 쓰는 글자 없음');
  await HI.addPendingRefund('[단독]A.b', 5400, k2);
  assert.deepEqual(recs().map(([, p]) => [p.amount, p.remaining]), [[32400, 32400]], '같은 영업점은 합산 1건');
  await HI.addPendingRefund('B', 100, k2);
  assert.equal(recs().length, 2, '다른 영업점은 따로');
  assert.equal(tree.hi.campaigns.live[k1].refundAmount, 27000, '환불 배지');
  await HI.deletePendingRefund(recs().find(([, p]) => p.agencyId === '[단독]A.b')[0]);
  assert.equal(tree.hi.campaigns.live[k1].refundAmount, undefined, '등록을 지우면 배지도 뗌');
  assert.equal(tree.hi.campaigns.live[k2].refundAmount, undefined, '합산된 캠페인 전부');
  await HI.permanentDelete(k1); await HI.permanentDelete(k2);
  delete tree.hi.pending_refunds;
}
console.log('hi-store 자가검사 통과');
