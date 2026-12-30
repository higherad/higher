/**
 * HI-STORE.JS — 관리자 사이트 데이터 저장소 (hi/ 구조)
 * 구조 정본: 루트 저장소 memory/reference_hi_structure.md
 *
 * 원칙
 * - 캠페인은 hi/campaigns/live(진행 중) · closed(종료·휴지통) 두 노드. 상태가 경계를 넘으면 이 파일이 원자적으로 옮김
 * - 키워드(검색·유입플·분할·이력)는 hi/campaign_keywords — 목록에는 없고 필요한 화면만 withKeywords로 붙임
 * - 페이지는 DB 경로를 직접 쓰지 않음. 새 기능이 경로가 필요하면 여기에 함수를 추가
 */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.10.0/firebase-app.js";
import { getDatabase, ref, query, orderByChild, orderByKey, equalTo, startAt,
  set as _set, get as _get, push as _push, update as _update, remove as _remove, onValue as _onValue,
  onChildAdded, onChildChanged, onChildRemoved, onDisconnect, goOffline, goOnline, runTransaction, increment }
  from "https://www.gstatic.com/firebasejs/10.10.0/firebase-database.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged, updatePassword, reauthenticateWithCredential, EmailAuthProvider }
  from "https://www.gstatic.com/firebasejs/10.10.0/firebase-auth.js";

const app = initializeApp({
  apiKey: "AIzaSyAF-Rn7tzIjQeyUDJKnvKTRNccsXUVsIjo",
  authDomain: "higherad-b9d62.firebaseapp.com",
  databaseURL: "https://higherad-b9d62-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "higherad-b9d62",
  storageBucket: "higherad-b9d62.firebasestorage.app",
  messagingSenderId: "938928195180",
  appId: "1:938928195180:web:8209b1e02a8caabe643a49",
  measurementId: "G-01T4L4ZGVV",
});
const db   = getDatabase(app);
const auth = getAuth(app);

// bfcache 진입 시 브라우저가 소켓을 강제 종료하며 나는 WebSocket 에러 방지
window.addEventListener('pagehide', e => { if (e.persisted) goOffline(db); });
window.addEventListener('pageshow', e => { if (e.persisted) goOnline(db); });

// 새로고침 직후 세션 복원 전에 읽으면 규칙(auth != null)에 걸림 — 모든 접근은 authReady 이후
const authReady = auth.authStateReady();
// 화면의 로그인 표시(sessionStorage)는 탭마다 따로, 실제 로그인(Firebase)은 모든 탭 공용 — 다른 탭 로그아웃·비밀번호 변경으로
// 실제 로그인만 풀리면 표시를 지우고 로그인 화면으로 보냄(안 그러면 화면은 멀쩡한데 저장·접수가 전부 실패)
onAuthStateChanged(auth, user => {
  if (user || sessionStorage.getItem('ha_admin_auth') !== '1') return;
  sessionStorage.removeItem('ha_admin_auth');
  sessionStorage.removeItem('ha_current_user');
  alert('로그인이 풀렸습니다. 다시 로그인해 주세요.');
  location.href = 'admin-login.html';
});
async function idToken() {
  await authReady;
  if (!auth.currentUser) throw new Error('로그인이 풀렸습니다. 다시 로그인해 주세요.');
  return auth.currentUser.getIdToken();
}
async function get(r)       { await authReady; return _get(r); }
async function set(r, v)    { await authReady; return _set(r, v); }
async function update(r, v) { await authReady; return _update(r, v); }
async function remove(r)    { await authReady; return _remove(r); }
function onValue(r, cb) {
  let unsub = () => {}, cancelled = false;
  authReady.then(() => { if (!cancelled) unsub = _onValue(r, cb); });
  return () => { cancelled = true; unsub(); };
}

const CLOUD_RUN = 'https://higherad-auto-938928195180.asia-northeast3.run.app';

// 개발 중엔 localStorage hi_root='hi_test'로 테스트 데이터에 붙음 — 운영 기본값은 hi
const ROOT = (() => { try { return localStorage.getItem('hi_root') || 'hi'; } catch { return 'hi'; } })();
// 테스트 모드(hi 이외 루트)에선 실제로 돈·외부 시스템을 건드리는 서버 호출(비즈핏 접수·캐시 차감·충전·텔레그램·
// 애드로그 등 *.run.app)을 막음 — 데이터는 테스트 노드여도 이 호출들은 운영 비즈핏/텔레그램으로 나가기 때문.
// 읽기 전용 조회(등급 정보·순위표)만 허용
if (ROOT !== 'hi') {
  const READ_ONLY = ['/grade-info', '/rank-table'];
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = String(input?.url || input);
    if (/\.run\.app\//.test(url) && !READ_ONLY.some(p => url.includes(p))) {
      console.warn('[테스트 모드] 외부 호출 차단:', url);
      return Promise.reject(new Error(`테스트 모드(${ROOT})라 실제 서버 호출을 막았습니다: ${new URL(url).pathname}`));
    }
    return realFetch(input, init);
  };
  console.warn(`[테스트 모드] 데이터 루트 ${ROOT} — 외부 서버 호출 차단 중`);
}

const P = {
  live:           `${ROOT}/campaigns/live`,
  closed:         `${ROOT}/campaigns/closed`,
  keywords:       `${ROOT}/campaign_keywords`,
  paid:           `${ROOT}/billing/paid`,
  refunds:        `${ROOT}/billing/refunds`,
  pendingRefunds: `${ROOT}/pending_refunds`,
  snapshots:      `${ROOT}/settle_snapshots`,
  dispatch:       `${ROOT}/schedule/dispatch`,
  batches:        `${ROOT}/schedule/batches`,
  products:       `${ROOT}/products`,
  users:          `${ROOT}/users`,
  staff:          `${ROOT}/staff`,
  ranks:          `${ROOT}/ranks`,
  adClassify:     `${ROOT}/ad_classify`,
  kwCategories:   `${ROOT}/kw_categories`,  // 순위키워드 분류 [{name, keywords:[...]}] — 접수 시 캠페인 category로 저장
  npRules:        `${ROOT}/np_rules`,       // 키워드 찾기 설정(직원 공용 1벌, 없으면 등록툴 기본값)
  planB:          `${ROOT}/planb`,          // Plan-B 설정 {enabled, excludeWords:[...]} — google-pipeline planb.py가 읽음
  rankBase:       `${ROOT}/rank_base`,       // MID별 시작일 기준순위 {date, rank} — google-pipeline이 15시에 통째로 저장
  pipeline:       `${ROOT}/pipeline`,
  claims:         `${ROOT}/claims`,
  chargeClaims:   `${ROOT}/charge_claims`,
  detailLocks:    `${ROOT}/detail_locks`,
  bizfitCharge:   `${ROOT}/bizfit_charge`,
  versionCheck:   `${ROOT}/version_check_account`,
  costs:          `${ROOT}/costs`,              // 지출관리 원가 {reward:[{name, price}](계산은 첫 줄), yupfl:{업체명: 원}} — 전 직원 공용
  guideItems:     `${ROOT}/guide_items`,        // 단가·원가 항목 = 가이드 시트 탭 이름 {rewards: '리워드' 탭, vendors: 그 외 탭} — 불러오기 누를 때만 갱신
  costSnapshots:  `${ROOT}/cost_snapshots`,     // 지출관리 지난 날짜 묶음 금액 고정(키 = settleGroupKey, 1회 저장 후 안 바뀜)
  alarms:         `${ROOT}/campaign_alarms`,    // 진행현황 캠페인 종료 알림 {slotKey, days(종료 D-N), hour(0~23시), by} — naver-keyword-bot이 그날 보내고 지움
};

const CLOSED_STATUSES   = new Set(['expired', 'deleted']);
// force_stopped: 강제종료돼도 원 캠페인 금액은 그대로 정산
const BILLABLE_STATUSES = new Set(['active', 'accepted', 'expired', 'pending', 'split', 'force_stopped']);
// 캠페인 필드명 → campaign_keywords 필드명 (페이지는 왼쪽 필드명으로 읽고 씀)
// searchKeywordA·B·C = 상세 팝업 A급·B급·C급 칸 원문(searchKeyword는 A+B 합친 값 — 배분·등록은 이것만 씀, C급은 풀스택 전용)
const KW_FIELDS = { searchKeyword: 'search', yupflKeyword: 'yupfl', splitKeywords: 'split', searchKeywordA: 'searchA', searchKeywordB: 'searchB', searchKeywordC: 'searchC' };
const HISTORY_KW = new Set(['search', 'yupfl']);
// campaign_keywords 노드 → 페이지 필드명
const kwToFields = kw => ({
  searchKeyword: kw.search || '', yupflKeyword: kw.yupfl || '', splitKeywords: kw.split || null,
  searchKeywordA: kw.searchA || '', searchKeywordB: kw.searchB || '', searchKeywordC: kw.searchC || '',
});
const KW_HISTORY_MAX = 10;
const CLAIM_TTL_MS = 10 * 60 * 1000;      // 등록·충전 선점 만료 — 실패 후 다른 직원이 너무 오래 막히지 않게
const DETAIL_LOCK_TTL_MS = 10 * 60 * 1000;
const RECENT_CLOSED_DAYS = 30;            // 정산 배지가 보는 최근 종료 범위
const TAB_ID = Math.random().toString(36).slice(2);

const bucketOf  = status => CLOSED_STATUSES.has(status) ? 'closed' : 'live';
const safeKey   = v => String(v || '').replace(/[.#$[\]/]/g, '_');   // RTDB 키 금지문자
const nowIso    = () => new Date().toISOString();
const byCreated = (a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function minuteKey(iso) {
  if (!iso) return 'unknown';
  const d = new Date(iso);
  return `${ymd(d)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
// 정산 묶음 = 접수 분 단위 시각(브라우저 KST) + 대행사 + 유저
function groupKeyParts(slot) {
  return [minuteKey(slot.createdAt), slot.agencyId || '-', slot.userId || '-'];
}
function snapToArray(snap) {
  if (!snap.exists()) return [];
  return Object.entries(snap.val()).map(([key, v]) => ({ ...v, _key: key }));
}
// 쉼표 구분 키워드 개수 — 목록(진행현황 등)은 키워드 본문 없이 이 개수 필드만 표시
const kwCount = s => String(s || '').split(',').map(k => k.trim()).filter(Boolean).length;
// 키워드 필드는 campaign_keywords로 빼고, 개수(searchKwCount·yupflKwCount)는 캠페인 레코드에 같이 씀
function splitKw(patch) {
  const kw = {}, rest = {};
  for (const [f, v] of Object.entries(patch)) (f in KW_FIELDS ? kw : rest)[f] = v;
  if ('searchKeyword' in kw) rest.searchKwCount = kwCount(kw.searchKeyword);
  if ('yupflKeyword' in kw) rest.yupflKwCount = kwCount(kw.yupflKeyword);
  // 키워드가 바뀐 시각 — subscribeLiveWithKeywords가 이 값이 바뀐 캠페인만 키워드를 다시 받음
  if (Object.keys(kw).length) rest.kwUpdatedAt = nowIso();
  return { kw, rest };
}
// 캠페인의 업체별 유입플 일 수량 [[업체, 수량]] — 업체 분류 전 승인 건(yupflByVendor 없음)은 yupflTarget 전부 풀스택
// 9/23(KST) 이전 접수 건 — 예전 분할값(yupflTarget, 업체 분류 없음)은 분할 표시에서 숨기고 지출 원가는 '프리미엄' 업체로
const legacySplit = s => (s.createdAt || '') < '2026-09-22T15:00:00.000Z';
const vendorQty = s => (s.yupflByVendor ? Object.entries(s.yupflByVendor) : s.yupflTarget ? [['풀스택', s.yupflTarget]] : []).filter(([, n]) => n > 0);
function withoutNulls(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
}

// ── 텔레그램 (/notify) ────────
async function callServer(path, body) {
  const res = await fetch(`${CLOUD_RUN}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${await idToken()}` },
    body: JSON.stringify(body || {}),
  });
  if (!res.ok) {
    const msg = (await res.json().catch(() => ({}))).error;  // 서버가 준 사유가 있으면 같이(예: 풀스택 로그인 실패)
    throw new Error(`${path} 실패 (${res.status})${msg ? ` — ${msg}` : ''}`);
  }
  return res.json().catch(() => ({}));
}
async function sendTelegram(message) {
  try { await callServer('/notify', { message }); } catch (e) { console.warn('텔레그램 알림 실패:', e); }
}
// VAT 포함 금액 = 올림(전 화면·봇 settlement.py 공통). 합계는 정산 묶음별로 올림한 값을 더함 — 고객 안내 입금액 합과 맞추려고
const vatOf = a => Math.ceil(Math.round(a * 110) / 100);

// 접수 알림(텔레그램·카톡 공용) — 아이콘(📄 개별·📚 엑셀)만으로 구분, 2줄
// 단가 · 전체 목표 · 충전(금액, VAT 별도) · 입금(VAT 포함). 단가는 첫 캠페인 기준
function receiptMessage(icon, slots) {
  const totalTarget = slots.reduce((s, x) => s + (x.dailyTarget || 0) * (x.days || 0), 0);
  const amount      = slots.reduce((s, x) => s + (x.dailyTarget || 0) * (x.days || 0) * (x.unitPrice || 0), 0);
  const kst = new Date(Date.now() + 9 * 3600e3);
  const md  = `${String(kst.getUTCMonth() + 1).padStart(2, '0')}/${String(kst.getUTCDate()).padStart(2, '0')}`;
  const won = n => `${Math.round(n).toLocaleString()}원`;
  return `${icon} ${md} 접수 · ${slots[0].agencyId || '-'} · ${slots.length}건
💲 ${won(slots[0].unitPrice || 0)} x 📦 ${totalTarget.toLocaleString()}개 = 충전 ${won(amount)} / 입금 ${won(vatOf(amount))}`;
}

// ── 공유 실시간 캐시 ─────────────────────────────────────────
// 같은 경로를 여러 화면이 구독해도 리스너는 1개 — SPA 재방문마다 페이지 스크립트가 다시 돌아도 누적 안 됨
function makeValueCache(path, transform = v => v) {
  let started = false, has = false, value;
  const subs = new Set();
  return function subscribe(cb) {
    subs.add(cb);
    if (has) cb(value);
    if (!started) {
      started = true;
      onValue(ref(db, path), snap => { value = transform(snap.exists() ? snap.val() : null); has = true; subs.forEach(f => f(value)); });
    }
    return () => subs.delete(cb);
  };
}
const once = subscribe => new Promise(resolve => { const un = subscribe(v => { resolve(v); setTimeout(() => un(), 0); }); });

// 컬렉션(쿼리) 실시간 캐시 — child 이벤트로 변경분만 받음. 초기 로드는 child_added를 모으다 onValue(onlyOnce)로 완료
// (같은 listen 공유라 추가 다운로드 없음). 구독자 통지는 300ms 디바운스.
function makeCollectionCache(makeQuery) {
  let promise = null;
  const items = new Map();
  const subs = new Set();
  let pending = false;
  const sorted = () => [...items.values()].sort(byCreated);
  function notify() {
    if (pending) return;
    pending = true;
    setTimeout(() => { pending = false; const list = sorted(); subs.forEach(cb => cb(list)); }, 300);
  }
  function ensure() {
    if (!promise) promise = (async () => {
      await authReady;
      const q = makeQuery();
      const put = s => { items.set(s.key, { ...s.val(), _key: s.key }); notify(); };
      onChildAdded(q, put);
      onChildChanged(q, put);
      onChildRemoved(q, s => { items.delete(s.key); notify(); });
      await new Promise((res, rej) => _onValue(q, res, rej, { onlyOnce: true }));
    })().catch(e => { promise = null; throw e; });
    return promise;
  }
  return {
    async list() { await ensure(); return sorted(); },
    peek: key => items.get(key),
    subscribe(cb) {
      let cancelled = false;
      ensure().then(() => { if (!cancelled) cb(sorted()); });
      const w = list => { if (!cancelled) cb(list); };
      subs.add(w);
      return () => { cancelled = true; subs.delete(w); };
    },
  };
}

const liveCache = makeCollectionCache(() => ref(db, P.live));
const liveKwCache = new Map(); // 진행 중 캠페인 키워드 — key → { rev: kwUpdatedAt, kw }
const recentClosedCache = makeCollectionCache(() => {
  const d = new Date(); d.setDate(d.getDate() - RECENT_CLOSED_DAYS);
  return query(ref(db, P.closed), orderByChild('endDate'), startAt(ymd(d)));
});
const paidCache           = makeValueCache(P.paid, v => new Set(v ? Object.keys(v) : []));
// 쇼핑슬롯(hireward.co.kr) 전체 — 쇼핑 관리 화면에서만 구독(광고주·발급·슬롯). 발급·회수·계정 저장은 higherad-shop 서버
const shopCache           = makeValueCache('shop', v => v || {});
// 사이드바 쇼핑 관리 배지용 — 캠페인만(shop 전체 구독 중이면 SDK가 같은 데이터를 재사용)
const shopSlotsCache      = makeValueCache('shop/slots', v => v || {});
const SHOP_API = 'https://higherad-shop-938928195180.asia-northeast3.run.app';
const refundsCache        = makeValueCache(P.refunds, v => v || {});
const pendingRefundsCache = makeValueCache(P.pendingRefunds, v => v || {});
const snapshotsCache      = makeValueCache(P.snapshots, v => v || {});
const dispatchCache       = makeValueCache(P.dispatch, v => v || {});
const prodsCache          = makeValueCache(`${P.products}/prods`, v => v || null);
const prodGroupsCache     = makeValueCache(`${P.products}/groups`, v => v || null);
const costsCache          = makeValueCache(P.costs, v => v || { reward: [], yupfl: {} });
const costSnapshotsCache  = makeValueCache(P.costSnapshots, v => v || {});
const alarmsCache         = makeValueCache(P.alarms, v => v || {});
const usersCache          = makeValueCache(P.users, v => Object.entries(v || {}).map(([k, u]) => ({ ...u, _key: k })));

// 종료·휴지통 전체 — 정산·진행현황·검색처럼 과거 기록이 필요한 화면만 세션당 1회 받음(실시간 아님)
let closedAll = null, closedPromise = null;
function loadClosed() {
  if (!closedPromise) {
    closedPromise = get(ref(db, P.closed))
      .then(snap => { closedAll = snapToArray(snap); })
      .catch(e => { closedPromise = null; throw e; });
  }
  return closedPromise;
}

// ── 캠페인 조회 ──────────────────────────────────────────────
// 검증 조회: get()이 쿼리 리스너 로컬 캐시에서 일부 필드만 돌려줄 수 있어 mid 없으면 재조회.
// 없으면 null, 끝내 필드 누락이면 throw — 그 값으로 쓰기·금액 판단 금지
async function readCampaign(key) {
  for (let i = 0; i < 3; i++) {
    const [l, c] = await Promise.all([get(ref(db, `${P.live}/${key}`)), get(ref(db, `${P.closed}/${key}`))]);
    const snap = l.exists() ? l : c.exists() ? c : null;
    if (!snap) return null;
    if (snap.val().mid) return { bucket: l.exists() ? 'live' : 'closed', data: snap.val() };
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`캠페인 정보를 제대로 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요. (${key})`);
}

// ── 캠페인 쓰기 (모든 상태 변경이 이 함수를 거침) ─────────────
// 같은 노드 안 변경은 필드 단위 multi-path update, live↔closed 경계를 넘으면 새 노드에 전체 기록 + 옛 노드 삭제를
// 한 번의 update로(둘 다 되거나 둘 다 안 됨). 키워드 필드는 campaign_keywords로 보냄.
// ponytail: 이동은 읽기→쓰기 사이에 다른 세션이 같은 캠페인 필드를 바꾸면 그 변경이 덮일 수 있음(수백 ms 창).
//           실제로 겹치면 runTransaction(캠페인 단위)로 교체.
// 자동 접수 중 표시(autoRun {id: 실행 번호, at: 마지막 신호}) — status는 대기·접수 그대로. 도는 동안 그 탭 말고는 저장을 막음.
// 키워드 찾기 탭도 같은 표시를 kf: true로 씀(화면엔 '찾는 중').
// 신호가 AUTO_TTL_MS 넘게 없으면(PC 꺼짐·탭 닫힘) 'lost' = 잠금이 풀리고 화면엔 실패로 보임. kf는 접수를 보낸 적이 없어 그냥 대기로
const AUTO_TTL_MS = 12 * 60 * 1000;
let myAutoRun = null;
const isWaiting = status => status === 'pending' || status === 'accepted';
const autoState = s => !s?.autoRun?.id || !isWaiting(s.status) ? '' : Date.now() - Date.parse(s.autoRun.at) < AUTO_TTL_MS ? 'run' : s.autoRun.kf ? '' : 'lost';   // id 없음 = 지운 직후 늦게 도착한 신호

async function writeCampaign(key, patch, cur = null) {
  const { kw, rest } = splitKw(patch);
  if (!cur && (Object.keys(rest).length || Object.keys(kw).length)) cur = await readCampaign(key);
  const mine = !!myAutoRun && cur?.data.autoRun?.id === myAutoRun;
  if (!mine && autoState(cur?.data) === 'run') throw new Error((cur.data.autoRun.kf ? '키워드 찾기' : '자동 접수') + '가 진행 중인 캠페인이라 바꿀 수 없습니다. 끝난 뒤 다시 해 주세요.');
  if ('status' in rest && rest.autoRun === undefined && !(mine && isWaiting(rest.status))) rest.autoRun = null;
  if ('status' in rest && rest.autoFail === undefined) rest.autoFail = null;   // 상태가 바뀌면 '실패' 표시(접수관리 isFailed)는 지움
  const updates = {};
  if (Object.keys(rest).length) {
    const found = cur;
    if (!found) throw new Error(`없는 캠페인입니다 (${key})`);
    // 분류 = 접수·승인될 때 비어 있으면, 또는 순위키워드를 고치면 지금 설정으로 다시(못 찾으면 기존 분류 유지)
    const kwChanged = rest.rankKeyword !== undefined && rest.rankKeyword !== found.data.rankKeyword;
    if (rest.category === undefined && (kwChanged || (CATEGORIZE_STATUSES.has(rest.status) && !found.data.category))) {
      const cat = kwCategoryOf(rest.rankKeyword ?? found.data.rankKeyword, (await get(ref(db, P.kwCategories))).val());
      if (cat) rest.category = cat;
    }
    const target = 'status' in rest ? bucketOf(rest.status) : found.bucket;
    if (target !== found.bucket) {
      updates[`${P[target]}/${key}`] = withoutNulls({ ...found.data, ...rest });
      updates[`${P[found.bucket]}/${key}`] = null;
    } else {
      for (const [f, v] of Object.entries(rest)) updates[`${P[target]}/${key}/${f}`] = v ?? null;
    }
  }
  if (Object.keys(kw).length) Object.assign(updates, await keywordUpdates(key, kw));
  if (Object.keys(updates).length) await update(ref(db), updates);
}

// 순위키워드 분류 — 공백·대소문자 무시하고 키워드를 포함하면 그 분류(목록 위쪽 분류 우선)
const CATEGORIZE_STATUSES = new Set(['accepted', 'active', 'split']);
export function kwCategoryOf(rankKeyword, cats) {
  const n = v => String(v || '').toLowerCase().replace(/\s+/g, '');
  const kw = n(rankKeyword);
  if (!kw) return '';
  return Object.values(cats || {}).find(c => Object.values(c.keywords || {}).some(k => n(k) && kw.includes(n(k))))?.name || '';
}

// 검색·유입플 키워드가 바뀌면 이력에 추가(최근 10개)
async function keywordUpdates(key, kw) {
  const out = {};
  const hist = (kw.searchKeyword !== undefined || kw.yupflKeyword !== undefined)
    ? (await get(ref(db, `${P.keywords}/${key}`))).val() || {} : {};
  for (const [field, kf] of Object.entries(KW_FIELDS)) {
    if (!(field in kw)) continue;
    const v = kw[field] ?? null;
    out[`${P.keywords}/${key}/${kf}`] = v;
    if (HISTORY_KW.has(kf) && v && v !== hist[kf]) {
      out[`${P.keywords}/${key}/history/${kf}`] = [...(hist.history?.[kf] || []), { keyword: v, date: nowIso() }].slice(-KW_HISTORY_MAX);
    }
  }
  return out;
}

// 정산 고정 스냅샷 증감 — 휴지통 이동/복구로 묶음 금액이 바뀌면 이미 저장된 스냅샷도 같이 맞춤.
// lostDays·lostSlots가 음수면 늘림(복구). 스냅샷이 없으면(아직 고정 전) 정산관리가 실시간 계산하므로 할 일 없음
async function adjustSettleSnapshot(slot, lostDays, lostSlots = 0) {
  if (!lostDays || !slot.createdAt) return;
  const path = `${P.snapshots}/${HI.settleGroupKey(slot)}`;
  const snap = await get(ref(db, path));
  if (!snap.exists()) return;
  const cur = snap.val();
  const lostTarget = (Number(slot.dailyTarget) || 0) * lostDays;
  const price = Number(slot.unitPrice) || Number(cur.unitPrice) || 0;
  await update(ref(db, path), {
    totalTarget: Math.max(0, (cur.totalTarget || 0) - lostTarget),
    amount: (cur.amount || 0) - lostTarget * price,
    slotCount: Math.max(0, (cur.slotCount || 0) - lostSlots),
  });
}

// 휴지통 이동·일목표·일수·단가 수정으로 묶음 금액이 환불보다 작아지면 넘친 만큼을 자동 차감했던 환불 예정에 되돌림(다음 묶음에서 다시 차감).
// 직접 넣은 환불은 안 건드림. applied 기록은 0이 돼도 남겨 같은 묶음에서 다시 떼지 않게 함
// before·after = 바뀌기 전·후 캠페인(묶음은 before 기준). 지난 날짜 묶음은 고정 금액으로 비교해 수정으로는 안 바뀜
// shortcut: 같은 묶음 캠페인 2건을 두 화면에서 동시에 지우거나 고치면 두 번 되돌릴 수 있음, 실제로 겹치면 환불 예정 트랜잭션으로 교체
async function releasePendingRefund(key, before, after) {
  const sk = HI.settleGroupKey(before), refundPath = `${P.refunds}/${HI.refundGroupKey(before)}`, snapPath = `${P.snapshots}/${sk}`;
  const refund = Number((await get(ref(db, refundPath))).val()) || 0;
  if (!refund) return;
  const pend = Object.entries((await get(ref(db, P.pendingRefunds))).val() || {}).filter(([, p]) => p.applied?.[sk] > 0);
  if (!pend.length) return;
  const snap = (await get(ref(db, snapPath))).val();
  let gross, liveTarget = null;
  if (snap && minuteKey(before.createdAt).slice(0, 10) < ymd(new Date())) gross = (snap.amount || 0) + (snap.refund || 0); // 지난 날짜 = 고정 금액
  else {
    const [live, recent, users] = await Promise.all([HI.getLive(), HI.getRecentClosed(), HI.getUsers()]);
    const group = [...new Map([...recent, ...live, { ...after, _key: key }].map(s => [s._key, s])).values()]
      .filter(s => HI.isBillable(s) && HI.settleGroupKey(s) === sk);
    gross = group.reduce((a, s) => a + HI.slotBill(s, users.find(u => u.username === s.userId)).amount, 0);
    liveTarget = group.reduce((a, s) => a + (s.dailyTarget || 0) * (s.days || 0), 0);
  }
  let over = refund - Math.max(0, gross), total = 0;
  const updates = {};
  for (const [id, p] of pend) {
    const back = Math.min(over, p.applied[sk]);
    if (back <= 0) break;
    over -= back; total += back;
    updates[`${P.pendingRefunds}/${id}/remaining`] = increment(back);
    updates[`${P.pendingRefunds}/${id}/applied/${sk}`] = increment(-back);
    updates[`${P.pendingRefunds}/${id}/completedAt`] = null;
  }
  if (!total) return;
  updates[refundPath] = refund - total || null;
  if (snap?.refund > 0) {
    updates[`${snapPath}/refund`] = increment(-total);
    updates[`${snapPath}/amount`] = liveTarget === null ? increment(total) : gross - (refund - total);
    if (liveTarget !== null) updates[`${snapPath}/totalTarget`] = liveTarget;
  }
  await update(ref(db), updates);
}

// 지출관리 고정 금액도 같은 예외 — 캠페인 몫(고정 때 저장한 slots[key], 없으면 현재 원가로 계산) × 줄어든 일수 비율만큼 빼고(음수면 더함).
// 묶음의 캠페인이 다 빠지면 count 0 → 지출관리에서 숨김
async function adjustCostSnapshot(key, slot, lostDays, lostSlots = 0) {
  if (!lostDays || !slot.createdAt) return;
  const path = `${P.costSnapshots}/${HI.settleGroupKey(slot)}`;
  if (!(await get(ref(db, path))).exists()) return;
  const costs = (await get(ref(db, P.costs))).val() || {};
  await runTransaction(ref(db, path), cur => {
    if (!cur) return cur;
    const base = cur.slots?.[key] || { ...HI.slotCost(slot, costs), tgt: (Number(slot.dailyTarget) || 0) * (Number(slot.days) || 0) };
    const r = lostDays / (Number(slot.days) || lostDays);
    const sub = (a, b) => Math.round((a || 0) - (b || 0) * r);
    const yupfl = { ...(cur.yupfl || {}) };
    Object.entries(base.yupfl || {}).forEach(([v, a]) => { yupfl[v] = sub(yupfl[v], a); });
    return { ...cur, tgt: sub(cur.tgt, base.tgt), reward: sub(cur.reward, base.reward), total: sub(cur.total, base.total),
      deduct: sub(cur.deduct, base.deduct), yupfl, count: Math.max(0, (cur.count || 0) - lostSlots) };
  });
}

// 예약 대기분 취소 후 남는 일수·종료일 — 남은 항목이 있는 날짜는 유지, 대기분만 있다 전부 취소된 날짜만 뺌.
// 완료 항목은 서버가 2일 뒤 지우므로 화면에 남은 완료분으로 세면 안 됨. endScheduled는 종료일만 씀(일수는 최초 접수 그대로)
export function remainingAfterCancel(slot, canceledDates, keptDates) {
  const keep = new Set(keptDates.filter(Boolean));
  const cut = new Set(canceledDates.filter(d => d && !keep.has(d)));
  const dates = [];
  if (slot.startDate && slot.endDate) {
    for (const d = new Date(`${slot.startDate}T00:00:00`); ymd(d) <= slot.endDate; d.setDate(d.getDate() + 1)) dates.push(ymd(d));
  }
  const left = dates.filter(d => !cut.has(d));
  return {
    days: Math.max(0, (Number(slot.days) || dates.length) - cut.size),
    endDate: left.length ? left[left.length - 1] : (slot.startDate || ''),
  };
}

// ════════════════════════════════════════════════════════════
// 풀스텍 상품 = [배지 짧은 이름, 사이트 프리셋, 로그인 가능(검색 유입), 사이트 상품 코드(테스트 상품 — 선택 목록에 붙여 사이트 이름과 헷갈리지 않게)] — 시트 분류 열·배지 순서도 이 순서. 시트 분류·가이드_접수·풀스택 탭 공용
export const FULL_PRODS = [['기본', 'basic', 1], ['둘러보고', 'browse', 1], ['카톡(길찾기)', 'kakao_route'], ['카톡(공유)', 'kakao_share'],
  ['길찾기', 'action', 1], ['지도', 'map'], ['인스타', 'insta_vendor'], ['저장', 'save'], ['리뷰', 'react'],
  ['블로그', 'external'], ['필터', 'filter', 1], ['근처', 'near', 1], ['AI', 'ai_home'], ['AI(길찾기)', 'ai_route'], ['테스트A', 'spread', 0, 'XU'],
  ['알림받기', 'xn_notify', 0, 'XN-F'], ['재방문', 'xn_revisit', 0, 'XN-R'], ['오래된계정', 'xn_trust', 0, 'XN-T'], ['손님층', 'xn_demo', 0, 'XN-G'], ['업체명', 'xn_name', 0, 'XN-N'], ['지도앱', 'xn_mapapp', 0, 'XN-M']];

// 풀스택 접수 양식(접수관리 엑셀 접수 창·진행현황 상단 버튼) — 기본 양식 + 하루 키워드 수 + 상품·분할 4쌍 + 세부조정 5열, 2~101행 선택창(비고·상품·세부조정)·정수 검사(분할).
// 비고 '풀스택' 행만 상품·분할·세부조정을 씀. 세부조정 빈칸 = 방식대로(시작·끝 시각은 '시간대 직접 고르기'일 때 둘 다)
// 세부조정 헤더·값은 접수관리 FS_TUNE_COLS·FS_TUNE_OPTS가 읽음 — 바꾸면 같이 고칠 것
const FS_FORM_PAIRS = 4, FS_FORM_ROWS = 101;
const FS_HOURS = Array.from({ length: 24 }, (_, h) => `${h}시`);
const FS_FORM_TUNE = [['세부조정(언제 오나)', ['방식대로', '사람들이 검색하는 시간대로', '낮 영업시간에 몰아서', '하루 종일 고르게', '시간대 직접 고르기'], 22],
  ['세부조정(시작 시각)', FS_HOURS, 10], ['세부조정(끝 시각)', FS_HOURS, 10],
  ['세부조정(얼마나 머무나)', ['방식대로', '잠깐 (3초쯤)', '보통 (5초쯤)', '오래 (9초쯤)'], 16],
  ['세부조정(건수를 어디에 쓰나)', ['방식대로', '키워드마다 고르게', '롱테일 키워드로 넓게', '필터 검색어로'], 20]];
// 양식 상품 선택지 — 로그인 가능한 상품은 O/X를 골라야 함(이름에 '로그인O'가 없으면 로그인 안 함 — fullstackVariants)
const FS_PROD_NAMES = FULL_PRODS.flatMap(([k, , login, code]) => login ? [`${k}(로그인O)`, `${k}(로그인X)`] : [code ? `${k}(${code})` : k]);
export function downloadFullstackTemplate() {
  // 하루 키워드 수는 비고 다음 — 헤더 인식의 '키워드'(순위키워드 열 찾기)는 앞 열부터 찾아서 순위키워드보다 뒤면 됨
  const head = ['업체명','URL','MID','순위키워드','일 수','시작일','일 목표','비고','하루 키워드 수'];
  for (let i = 1; i <= FS_FORM_PAIRS; i++) head.push(`상품${i}`, `분할${i}`);
  const tune0 = head.length;
  head.push(...FS_FORM_TUNE.map(([h]) => h));
  // 첫 줄 비고 칸에만 '풀스택'을 미리 적어 둠(업체명·URL이 빈 줄은 업로드 때 무시)
  const ws = XLSX.utils.aoa_to_sheet([head, head.map(h => h === '비고' ? '풀스택' : null)]);
  ws['!cols'] = [{wch:20},{wch:50},{wch:13},{wch:18},{wch:8},{wch:12},{wch:10},{wch:14},{wch:14}, ...Array(FS_FORM_PAIRS).fill(0).flatMap(() => [{wch:16},{wch:7}]),
    ...FS_FORM_TUNE.map(([, , w]) => ({ wch: w }))];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '접수');
  const col = i => XLSX.utils.encode_col(i), rng = i => `${col(i)}2:${col(i)}${FS_FORM_ROWS}`;
  // 비고는 다른 업체명도 쓸 수 있게 경고만, 상품은 목록 밖이면 막음
  const dv = (sqref, list, strict) => `<dataValidation type="list" allowBlank="1" showErrorMessage="1"${strict ? '' : ' errorStyle="warning"'} sqref="${sqref}"><formula1>"${list.join(',')}"</formula1></dataValidation>`;
  const whole = (sqref, msg = '1 이상 정수(일 수량)') => `<dataValidation type="whole" operator="greaterThan" allowBlank="1" showErrorMessage="1" error="${msg}" sqref="${sqref}"><formula1>0</formula1></dataValidation>`;
  const rules = [dv(rng(7), ['리워드', '풀스택', '부산', '프리미엄'], false), whole(rng(8), '1 이상 정수(하루에 쓸 키워드 수)'),
    ...Array(FS_FORM_PAIRS).fill(0).flatMap((_, i) => [dv(rng(9 + i * 2), FS_PROD_NAMES, true), whole(rng(10 + i * 2))]),
    ...FS_FORM_TUNE.map(([, list], i) => dv(rng(tune0 + i), list, true))];
  // SheetJS(무료판)는 데이터 유효성을 못 써서 만든 xlsx(zip)의 시트 XML에 직접 넣음
  const zip = XLSX.CFB.read(new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' })), { type: 'buffer' });
  const f = zip.FileIndex[zip.FullPaths.findIndex(p => p.endsWith('xl/worksheets/sheet1.xml'))];
  const xml = new TextDecoder().decode(f.content).replace(/(<\/sheetData>(?:<mergeCells[\s\S]*?<\/mergeCells>)?)/,
    `$1<dataValidations count="${rules.length}">${rules.join('')}</dataValidations>`);
  f.content = new TextEncoder().encode(xml); f.size = f.content.length;
  const blob = new Blob([XLSX.CFB.write(zip, { type: 'array', fileType: 'zip' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: '풀스택_접수_양식.xlsx' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const HI = {
  FULL_PRODS, FS_PROD_NAMES, FS_FORM_TUNE, downloadFullstackTemplate,
  vat: vatOf,
  // 입금 안내 복사 문구(정산관리·쇼핑관리, 도구모음 단가 계산기와 같은 형식)
  // parts = 단가별 {goal, unit, gross(환불 전 금액)}, refund = 환불 합계, dep = 입금액(묶음별 올림 합)
  settleMsg({ camp, parts, refund = 0, refundLeft = 0, dep }) {
    const w = n => `${Math.round(n).toLocaleString()}원`, gross = parts.reduce((a, p) => a + p.gross, 0);
    const L = [`• 캠페인 수: ${camp.toLocaleString()}건`];
    // 목표 × 단가 = 금액이 맞을 때만 계산식, 아니면(옛 데이터 등) 목표·단가·금액 따로
    if (parts.length && parts.every(p => Math.round(p.goal * p.unit) === Math.round(p.gross)))
      parts.forEach(p => L.push(`• ${parts.length > 1 ? '' : '전체 목표: '}${p.goal.toLocaleString()}개 × ${w(p.unit)} = ${w(p.gross)} (VAT 별도)`));
    else {
      L.push(`• 전체 목표: ${parts.reduce((a, p) => a + p.goal, 0).toLocaleString()}개`, `• 단가: ${parts.map(p => w(p.unit)).join(' / ') || '-'}`);
      if (!refund) L.push(`• 금액: ${w(gross)} (VAT 별도)`);
    }
    if (refund) L.push(`• 환불 금액: -${w(refund)}`, `• 금액: ${w(Math.max(0, gross - refund))} (VAT 별도)`);
    if (refundLeft > 0) L.push('', `• 환불 잔액: ${w(refundLeft)}`); // 아직 안 뗀 환불 예정
    return `${L.join('\n')}\n\n• 은행: IBK기업은행\n• 계좌: 666-045450-04-013\n• 예금주: 주식회사 하이어애드\n• 입금액: ${w(dep)} (VAT 포함)\n\n확인 후 입금 부탁드립니다.`;
  },
  // HTML 특수문자 이스케이프(화면 표시용)
  esc: v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
  // 직원 전용 서버(higherad-direct-proxy 등) 호출용 로그인 토큰 헤더
  async authHeaders() {
    return { 'Content-Type': 'application/json', 'Authorization': `Bearer ${await idToken()}` };
  },
  authReady,
  ROOT,

  // ── 로그인 ────────────────────────────────────────────────
  getCurrentUser() {
    return JSON.parse(sessionStorage.getItem('ha_current_user') || 'null');
  },
  // 지출관리(원가·지출) 메뉴·페이지를 볼 수 있는 계정 — admin + 지정한 직원(higherad1 주병주)
  canSeeCost(u = HI.getCurrentUser()) { return u?.role === 'admin' || u?.username === 'higherad1'; },
  async login(username, password) {
    try {
      const cred = await signInWithEmailAndPassword(auth, `${username}@higherad.app`, password);
      const staff = await get(ref(db, `${P.staff}/${username}`));
      if (staff.exists()) {
        const s = staff.val();
        const user = { id: cred.user.uid, username, role: s.role, name: s.name, agency: '-' };
        sessionStorage.setItem('ha_current_user', JSON.stringify(user));
        return { ok: true, user };
      }
      await signOut(auth);
      return { ok: false };
    } catch {
      return { ok: false };
    }
  },
  // 내 프로필(hi/staff/{아이디} {role, name, photo: data:image 160px JPEG 또는 GIF 원본}) — 사이드바·회원정보 수정창
  async getMyProfile() { return (await get(ref(db, `${P.staff}/${safeKey(HI.getCurrentUser().username)}`))).val() || {}; },
  // 이름은 본명 고정이라 화면에서 못 바꿈 — 카톡 알림 받는 사람(kakao_alerts/people 키)·종료 알림 신청자(by)와도 이어져 있음
  saveMyPhoto(photo) { return set(ref(db, `${P.staff}/${safeKey(HI.getCurrentUser().username)}/photo`), photo || null); },
  async changeMyPassword(current, next) {
    try {
      const user = auth.currentUser;
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
      await updatePassword(user, next);
    } catch (e) {
      throw new Error({ 'auth/wrong-password': '현재 비밀번호가 맞지 않습니다.', 'auth/invalid-credential': '현재 비밀번호가 맞지 않습니다.',
        'auth/weak-password': '새 비밀번호는 6자 이상이어야 합니다.', 'auth/too-many-requests': '여러 번 틀려 잠시 막혔습니다. 잠시 후 다시 해 주세요.' }[e.code] || e.message);
    }
  },
  logout() {
    sessionStorage.removeItem('ha_current_user');
    signOut(auth).catch(() => {});
  },

  // ════════════════════════════════════════════════════════
  // 캠페인 — 목록
  // ════════════════════════════════════════════════════════
  // 진행 중 전체(실시간 공유 캐시, 키워드 제외)
  getLive() { return liveCache.list(); },
  subscribeLive(cb) { return liveCache.subscribe(cb); },
  // 최근 30일 종료분(실시간) — 정산 배지·최근 종료 표시용
  getRecentClosed() { return recentClosedCache.list(); },
  subscribeRecentClosed(cb) { return recentClosedCache.subscribe(cb); },
  // 종료·휴지통 전체(세션당 1회) — loadClosed() 후 withClosed(live)로 합침. 같은 키면 live 우선
  loadClosed,
  withClosed(list) {
    if (!closedAll) return list;
    const have = new Set(list.map(s => s._key));
    return [...list, ...closedAll.filter(s => !have.has(s._key))].sort(byCreated);
  },
  async getAll() { await loadClosed(); return HI.withClosed(await liveCache.list()); },
  // 진행 중 + 종료 전체를 한 배열로 구독 — 진행 중·최근 30일 종료는 실시간, 그 이전 종료는 세션당 1회 받은 값.
  // live→closed 이동(종료 처리)도 최근 종료 구독으로 바로 반영됨. 같은 키면 live > 최근 종료 > 이전 종료
  subscribeAll(cb) {
    let live = null, recent = null, closedReady = false, cancelled = false;
    const emit = () => {
      if (cancelled || !live || !recent || !closedReady) return;
      const m = new Map();
      for (const list of [closedAll || [], recent, live]) for (const s of list) m.set(s._key, s);
      cb([...m.values()].sort(byCreated));
    };
    // 종료 전체 로딩이 실패해도 진행 중·최근 종료로는 그림(호출부가 실패를 알 수 있게 콘솔·알림은 호출부 몫)
    loadClosed().catch(e => console.error('종료 캠페인 로딩 실패:', e)).finally(() => { closedReady = true; emit(); });
    const u1 = liveCache.subscribe(v => { live = v; emit(); });
    const u2 = recentClosedCache.subscribe(v => { recent = v; emit(); });
    return () => { cancelled = true; u1(); u2(); };
  },
  async getByMid(mid) {
    const q = path => get(query(ref(db, path), orderByChild('mid'), equalTo(mid))).then(snapToArray);
    const [l, c] = await Promise.all([q(P.live), q(P.closed)]);
    return [...l, ...c].sort(byCreated);
  },
  // 단건 검증 조회(쓰기·금액 판단 직전엔 이것으로 최신값 확인). 없으면 null
  async getCampaign(key) { return (await readCampaign(key))?.data ?? null; },

  // ── 키워드 (목록에서 분리된 무거운 필드) ──────────────────
  async getKeywords(key) {
    return (await get(ref(db, `${P.keywords}/${key}`))).val() || {};
  },
  // 캠페인 배열에 searchKeyword·yupflKeyword·splitKeywords를 붙여 반환(접수 팝업·상세·등록 직전)
  async withKeywords(campaigns) {
    const kws = await Promise.all(campaigns.map(c => HI.getKeywords(c._key)));
    return campaigns.map((c, i) => ({ ...c, ...kwToFields(kws[i]) }));
  },
  // 진행 중 목록 + 키워드(접수관리 전용 — 접수 팝업·배분이 키워드를 계속 읽음). 키워드는 캠페인당 1회 받고,
  // 이후엔 kwUpdatedAt이 바뀐 캠페인만 다시 받음. 받는 중 실패한 캠페인은 키워드 없이 넘기고 다음 변경 때 재시도
  // 키워드 캐시는 세션 공유(liveKwCache) — 메뉴 재방문마다 페이지 스크립트가 다시 돌아도 다시 받지 않음.
  // 호출부는 화면을 떠나면 반환된 해제 함수를 불러야 함(안 그러면 콜백이 쌓임)
  subscribeLiveWithKeywords(cb) {
    let seq = 0, cancelled = false;
    const unsub = liveCache.subscribe(async list => {
      const my = ++seq;
      const stale = list.filter(c => liveKwCache.get(c._key)?.rev !== (c.kwUpdatedAt || ''));
      await Promise.all(stale.map(async c => {
        try { liveKwCache.set(c._key, { rev: c.kwUpdatedAt || '', kw: await HI.getKeywords(c._key) }); }
        catch (e) { console.error('키워드 로딩 실패:', c._key, e); }
      }));
      if (cancelled || my !== seq) return; // 더 최신 목록이 처리 중이면 이번 결과는 버림
      cb(list.map(c => {
        const kw = liveKwCache.get(c._key)?.kw || {};
        return { ...c, ...kwToFields(kw) };
      }));
    });
    return () => { cancelled = true; unsub(); };
  },
  // 키워드가 안 붙은 캠페인(종료 목록 등)만 골라 붙임 — 상세·엑셀 다운로드 직전
  async ensureKeywords(campaigns) {
    const need = campaigns.filter(c => !('searchKeyword' in c));
    const got = await HI.withKeywords(need);
    need.forEach((c, i) => Object.assign(c, got[i]));
    return campaigns;
  },

  // ════════════════════════════════════════════════════════
  // 캠페인 — 쓰기
  // ════════════════════════════════════════════════════════
  // 접수(관리자 개별·엑셀). 단가는 접수 시점 회원 단가로 고정 — 리워드 unitPrice·유입플 업체 yupflPrices 둘 다(회원 단가를 바꿔도
  // 이미 접수된 건은 그대로, HI.slotBill이 캠페인 값 우선). userId=username 우선, 없으면 대행사명 매칭
  async addCampaign(data) {
    let unitPrice = Number(data.unitPrice) || 0;
    let userId = data.userId || '';
    let yupflPrices = data.yupflPrices;
    if (!unitPrice || !userId || !yupflPrices) {
      const users = await once(usersCache);
      const u = users.find(x => x.username === userId) || users.find(x => x.agencyId === data.agencyId || x.agency === data.agencyId);
      if (!unitPrice) unitPrice = u?.unitPrice || 0;
      if (!userId) userId = u?.username || '';
      if (!yupflPrices) yupflPrices = u?.yupflPrices;
    }
    const category = data.category || kwCategoryOf(data.rankKeyword, (await get(ref(db, P.kwCategories))).val());
    const rec = {
      status: 'pending',
      // 엑셀 일괄접수는 병렬 전송이라 도착순≠행순 — 호출부가 행 인덱스로 어긋낸 createdAt을 그대로 신뢰(위조 이득 없음)
      createdAt: data.createdAt || nowIso(),
      agencyId: data.agencyId || '', userId,
      startDate: data.startDate || '', endDate: data.endDate || '',
      storeName: data.storeName || '', rankKeyword: data.rankKeyword || '', url: data.url || '', mid: data.mid || '',
      memo: data.memo || '',
      ...(data.yupflRatio ? { yupflRatio: data.yupflRatio } : {}),  // 엑셀 비고 리워드·업체명(접수관리 parseRatioNote)
      ...(data.fullstackFix ? { fullstackFix: data.fullstackFix } : {}),  // 엑셀 '상품' 열 고정 풀스택 상품(접수관리 parseFixNote)
      ...(data.fullstackTune ? { fullstackTune: data.fullstackTune } : {}),  // 엑셀 세부조정 열(풀스택 행) — 없으면 방식대로
      ...(data.fullstackKwPerDay ? { fullstackKwPerDay: data.fullstackKwPerDay } : {}),  // 엑셀 '하루 키워드 수'(풀스택 필수) — 사이트 키워드 나눠 돌리기
      ...(category ? { category } : {}),  // 순위키워드 분류 — 대기부터 표시(이후 설정이 바뀌어도 유지)
      days: Number(data.days) || 0, dailyTarget: Number(data.dailyTarget) || 0,
      unitPrice,
      ...(yupflPrices && Object.keys(yupflPrices).length ? { yupflPrices } : {}),
      searchKwCount: kwCount(data.searchKeyword), yupflKwCount: kwCount(data.yupflKeyword),
    };
    const key = _push(ref(db, P.live)).key;
    await update(ref(db), {
      [`${P.live}/${key}`]: rec,
      [`${P.keywords}/${key}`]: withoutNulls({ search: data.searchKeyword || '', yupfl: data.yupflKeyword || '', split: data.splitKeywords || null }),
    });
    return { ...rec, searchKeyword: data.searchKeyword || '', _key: key };
  },
  // 필드 수정·상태 변경 공용. 키워드 필드(searchKeyword·yupflKeyword·splitKeywords)도 그대로 넘기면 됨
  async updateCampaign(key, patch) {
    if (!['dailyTarget', 'days', 'unitPrice'].some(f => f in patch)) return writeCampaign(key, patch);
    const cur = await readCampaign(key);
    await writeCampaign(key, patch, cur);
    if (HI.isBillable(cur.data)) await releasePendingRefund(key, cur.data, { ...cur.data, ...patch });
  },
  // 자동 접수 표시 — 시작할 때 autoOwn(번호) 뒤 캠페인마다 autoRun 저장, 도는 동안 autoBeat, 끝나면 autoRun: null 저장(그 번호를 가진 탭만 됨)
  autoState,
  autoOwn(id) { myAutoRun = id; },
  autoBeat(keys) { const at = nowIso(); return update(ref(db), Object.fromEntries(keys.map(k => [`${P.live}/${k}/autoRun/at`, at]))); },
  approve(key, extra = {}) { return writeCampaign(key, { status: 'active', ...extra }); },
  // 휴지통 목록 — 부를 때마다 서버 조회(status 인덱스), 최근 접수순
  async getTrash() { return snapToArray(await get(query(ref(db, P.closed), orderByChild('status'), equalTo('deleted')))).sort(byCreated); },
  async trash(key) {
    const cur = await readCampaign(key);
    if (!cur || cur.data.status === 'deleted') return;
    await writeCampaign(key, { status: 'deleted', deletedAt: nowIso(), originalStatus: cur.data.status || 'pending' }, cur);
    if (HI.isBillable(cur.data)) {
      await adjustSettleSnapshot(cur.data, Number(cur.data.days) || 0, 1);
      await adjustCostSnapshot(key, cur.data, Number(cur.data.days) || 0, 1);
      await releasePendingRefund(key, cur.data, { ...cur.data, status: 'deleted' });
    }
  },
  async restore(key) {
    const cur = await readCampaign(key);
    if (!cur || cur.data.status !== 'deleted') return;
    const restored = { ...cur.data, status: cur.data.originalStatus || 'pending' };
    await writeCampaign(key, { status: restored.status, deletedAt: null, originalStatus: null }, cur);
    if (HI.isBillable(restored)) {
      await adjustSettleSnapshot(restored, -(Number(restored.days) || 0), -1);
      await adjustCostSnapshot(key, restored, -(Number(restored.days) || 0), -1);
    }
  },
  // 영구삭제 — 캠페인·키워드·입금표시를 한 번에
  async permanentDelete(key) {
    await update(ref(db), {
      [`${P.live}/${key}`]: null, [`${P.closed}/${key}`]: null,
      [`${P.keywords}/${key}`]: null, [`${P.paid}/${key}`]: null,
    });
  },
  // 엑셀 비고 비율 배지(yupflRatio) — 업체명·'리워드'(옛 섞인 기록은 '리워드%:유입플%')(접수관리·진행현황 공용)
  // 색: 업체는 캠페인 타입 배지(접수관리 VENDOR_BADGE)와 같게 풀스택 청록·그 밖(부산 등·여러 업체) 보라 · 리워드 파랑 · 비율 노랑
  // s = 캠페인: 리워드로 접수했다가 풀스택에 이어 넣은 건(fsRevived)은 '풀스택'으로 표시 — 저장값은 정산·재승인이 원래 비율을 쓰므로 안 바꿈
  ratioBadgeHtml(r, s) {
    if (!r) return '<span style="color:#cbd5e1">-</span>';
    const orig = r.vendor || (!r.yupfl ? '리워드' : `${r.reward}:${r.yupfl}`);
    const label = s?.fsRevived ? '풀스택' : orig;
    const since = s?.fullstackOrder?.start ? `\n· ${s.fullstackOrder.start.slice(5).replace('-', '/')}부터 풀스택 진행` : '';
    const title = label !== orig ? `${orig} → ${label}${since}` : orig.includes(':') ? `리워드 ${r.reward}% · 유입플 ${r.yupfl}%` : '';
    const c = { 리워드: '--accepted', 풀스택: '--reserved' }[label] || (label.includes(':') ? '--warn' : '--daily');
    const bg = label !== orig ? 'background:#fff;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c) 65%,#fff)' : 'background:color-mix(in srgb,var(--c) 10%,var(--card))';
    return `<span${title ? ` title="${HI.esc(title)}"` : ''} style="--c:var(${c});display:inline-block;font-size:11px;font-weight:600;line-height:1.4;padding:2px 8px;border-radius:6px;white-space:nowrap;color:var(--c);${bg}">${label}</span>`;
  },
  // 일 목표 상품별 수량 [{name, n, kind}] — kind reward(리워드 상품, 이름 = 캠페인 타입) · yupfl(유입플 업체 상품) · ded(차감)
  //   풀스택 = 서버가 09~21시 매시 사이트 진행 주문에서 받은 상품별 일 수량(fullstackDaily) → 없으면 풀스택 고정 비율(fullstackFix) → 없으면 업체 상품 이름에 업체 수량
  //   fullstackDaily는 풀스택 몫이 있는 캠페인에만 씀 — 같은 MID의 리워드만 캠페인에도 같은 주문이 붙어 와서(배지용) 그대로 쓰면 수량이 두 번 잡힘
  //   같은 동기화(09~21시 매시)의 bizfitDaily(오늘 분할 조각 상품별 일 목표)·busanDaily(부산 진행 슬롯×100)도 리워드·부산 몫 있을 때만 교체, 없으면(false·바로 승인) 승인 때 배분값
  //   승인 전(yupflTarget 없음)은 풀스택만 고정 비율로 나눠 보여 줌. 순위표 캠페인 타입도 이 이름(진행현황)
  dailySplitParts(s) {
    if (!s.dailyTarget || legacySplit(s)) return [];
    const list = v => Array.isArray(v) ? v : v ? Object.values(v) : [];
    const fixParts = n => {
      const fix = list(s.fullstackFix), q = fix.map(p => Math.floor(n * p.ratio));
      for (let i = 0, left = n - q.reduce((a, b) => a + b, 0); left > 0 && q.length; i = (i + 1) % q.length, left--) q[i]++;
      const byName = {};
      fix.forEach((p, i) => { const k = String(p.name).replace(/\((로그인[OX]|X[A-Z]?-?[A-Z])\)$/, ''); byName[k] = (byName[k] || 0) + q[i]; });
      return Object.entries(byName).filter(([, c]) => c > 0).map(([name, c]) => ({ name, n: c, kind: 'yupfl', vendor: '풀스택' }));
    };
    const site = list(s.fullstackDaily).filter(d => d && d.n > 0).map(d => ({ name: d.name, n: d.n, kind: 'yupfl', vendor: '풀스택' }));
    if (s.fsRevived) return site; // 분할 종료 뒤 풀스택 사이트에 직접 이어 넣은 캠페인 — 리워드는 끝났고 풀스택만 진행 중
    if (s.yupflTarget == null) return s.fullstackFix ? fixParts(s.dailyTarget) : [];
    const yup = s.yupflTarget, ded = Math.round((s.deductTarget || 0) / (s.days || 1));
    const normal = Math.max(0, s.dailyTarget - yup - ded);
    const yparts = [];
    let usedSite = false;
    const busanN = Number(s.busanDaily) || 0;
    const vend = Object.entries(s.yupflByVendor || {}).filter(([, n]) => n > 0);
    for (const [v, n] of (vend.length ? vend : yup > 0 ? [['', yup]] : [])) {
      if ((v === '풀스택' || (!v && !s.yupflByVendor)) && site.length) { yparts.push(...site); usedSite = true; }
      else if (v === '풀스택' && s.fullstackFix) yparts.push(...fixParts(n));
      else {
        const names = list(s.vendorProducts?.[v]), useBusan = v === '부산' && busanN > 0;
        if (useBusan) usedSite = true;
        yparts.push({ name: names.length ? names.join('·') : v || '유입플', n: useBusan ? busanN : n, kind: 'yupfl', vendor: v || '풀스택' });
      }
    }
    const biz = normal > 0 ? list(s.bizfitDaily).filter(d => d && d.n > 0) : [];
    // 사이트 풀스택 수량을 썼으면 리워드 = 일 목표 − 유입플(사이트 수량 포함) − 차감 남은 만큼(접수 때 리워드 몫이 있던 캠페인만, 없던 건 풀스택만)
    const rewardN = usedSite && normal > 0 ? Math.max(0, s.dailyTarget - ded - yparts.reduce((a, p) => a + p.n, 0)) : normal;
    const parts = [];
    if (biz.length) parts.push(...biz.map(d => ({ name: d.name, n: d.n, kind: 'reward' })));
    else if (rewardN > 0) parts.push({ name: list(s.campaignTypeShown || s.campaignType).join('·') || '리워드', n: rewardN, kind: 'reward' });
    parts.push(...yparts);
    if (ded) parts.push({ name: '차감', n: ded, kind: 'ded' });
    return parts;
  },
  // 일 목표 칸 아래 리워드/유입플(/차감) 분할 표시(유입플 0이면 리워드만) — 승인·예약 때 캠페인에 고정한 값(yupflTarget, 리워드만이면 0)이 있을 때만(접수관리·진행현황 공용)
  dailySplitHtml(s) {
    const parts = HI.dailySplitParts(s);
    if (!parts.length) return '';
    // 글자색 = 비율 배지(ratioBadgeHtml)와 같은 색: 리워드 파랑 · 풀스택 청록 · 그 밖 업체 보라 · 차감 흐리게
    const color = p => p.kind === 'reward' ? 'color:var(--accepted);' : p.kind === 'ded' ? 'color:var(--muted);'
      : `color:var(${{ 풀스택: '--reserved' }[p.vendor] || '--daily'});`;
    return `<div style="font-size:11px;font-weight:600;">${parts.map(p => `<span style="${color(p)}white-space:nowrap;">${HI.esc(p.name)} ${p.n.toLocaleString()}</span>`).join('<span style="color:var(--muted);"> · </span>')}</div>`;
  },
  // 자동 종료 대상 — 종료일 지난 승인 건, 강제종료일 다음 날부터의 강제종료 건(higherad-auto _expire_live와 같은 규칙)
  shouldExpire(s, today) {
    if (s.status === 'force_stopped') return !!s.forceStoppedAt && s.forceStoppedAt < today;
    return s.status === 'active' && !!s.endDate && s.endDate < today;
  },
  // 종료일 지난 진행 캠페인 일괄 종료(expired) — 한 번의 update로 live→closed 이동
  async expire(keys) {
    if (!keys.length) return;
    const curs = await Promise.all(keys.map(k => readCampaign(k)));
    const updates = {};
    curs.forEach((c, i) => {
      if (!c || c.bucket !== 'live') return;
      const forced = c.data.status === 'force_stopped' && c.data.forceStoppedAt;
      updates[`${P.closed}/${keys[i]}`] = { ...c.data, status: 'expired', ...(forced ? { endDate: c.data.forceStoppedAt } : {}) };
      updates[`${P.live}/${keys[i]}`] = null;
    });
    if (Object.keys(updates).length) await update(ref(db), updates);
  },
  // 예약 대기분 일괄취소 후 종료. readScheduled로 먼저 읽어 두면 예약 항목을 지우기 전에 조회 실패 시 아무것도 안 바뀜
  // (일부 필드만 읽힌 값으로 계산하면 일수 0·종료일 빈값으로 종료돼 정산 금액이 0이 됨)
  readScheduled(key) { return readCampaign(key); },
  async endScheduled(key, canceledDates, keptDates, pre = null) {
    const cur = pre || await readCampaign(key);
    if (!cur) return null;
    // 종료일만 바꿈 — 일수·정산·지출 금액은 최초 접수 그대로(취소해도 접수한 일수로 정산)
    const { endDate } = remainingAfterCancel(cur.data, canceledDates, keptDates);
    await writeCampaign(key, { endDate, status: 'expired' }, cur);
    return { endDate };
  },

  // 비즈핏 강제종료 성공 후 같은 MID의 진행 중(승인) 캠페인 처리 — 상태 force_stopped + 원래 종료일·강제종료일 기록
  // (일수·금액은 안 바꿈, 다음 날 자동 종료)
  async forceStopMid(mid, today = ymd(new Date())) {
    const camps = (await HI.getByMid(mid)).filter(s => s.mid === mid && s.status === 'active' && !(s.startDate > today));
    for (const s of camps) await writeCampaign(s._key, { status: 'force_stopped', origEndDate: s.endDate || '', forceStoppedAt: today });
    return { stopped: camps.length };
  },

  // ── 원자적 선점 ───────────────────────────────────────────
  // 비즈핏 캐시 차감 선점 — 서버 /bizfit-refund는 받은 요청을 전부 실제 차감. force = 사람이 '재시도'(결과 불명 선점 덮어씀)
  async claimBizfitDeduct(keys, force = false) {
    await authReady;
    const got = [];
    for (const k of keys) {
      const r = await runTransaction(ref(db, `${P.claims}/deduct/${k}`), cur => (cur && !force) ? undefined : nowIso());
      if (!r.committed) { await HI.releaseBizfitDeduct(got); return false; }
      got.push(k);
    }
    return true;
  },
  // 차감 선점이 남아 있는지 — 성공·확실한 실패가 아니면 남음 = 결과 불명
  async hasBizfitDeductClaim(keys) {
    await authReady;
    return (await Promise.all(keys.map(k => get(ref(db, `${P.claims}/deduct/${k}`))))).some(x => x.exists());
  },
  async releaseBizfitDeduct(keys) {
    await update(ref(db), Object.fromEntries(keys.map(k => [`${P.claims}/deduct/${k}`, null])));
  },
  // 정산 충전 선점 — 서버 충전 API는 멱등성 없음. 하나라도 남이 잡고 있으면 이번에 잡은 것도 풀고 {ok:false, by}
  async claimCharge(keys, by = '') {
    await authReady;
    const got = [];
    let holder = null;
    for (const k of keys) {
      const r = await runTransaction(ref(db, `${P.chargeClaims}/${k}`), cur => {
        if (cur && cur.tab !== TAB_ID && Date.now() - cur.at < CLAIM_TTL_MS) { holder = cur.by; return; }
        return { tab: TAB_ID, at: Date.now(), by };
      });
      if (!r.committed) { await HI.releaseCharge(got); return { ok: false, by: holder }; }
      got.push(k);
    }
    return { ok: true };
  },
  async releaseCharge(keys) {
    await update(ref(db), Object.fromEntries(keys.map(k => [`${P.chargeClaims}/${k}`, null])));
  },
  // 상세 잠금 — 같은 staffId면 통과(같은 계정 두 탭은 못 막음). 창이 닫히면 자동 해제
  async acquireDetailLock(key) {
    await authReady;
    const cu = HI.getCurrentUser() || {};
    const staffId = cu.username || cu.id || 'unknown';
    const lockRef = ref(db, `${P.detailLocks}/${key}`);
    let by = null;
    const r = await runTransaction(lockRef, cur => {
      if (cur && cur.staffId !== staffId && Date.now() - new Date(cur.lockedAt).getTime() < DETAIL_LOCK_TTL_MS) {
        by = cur.staffName || cur.staffId;
        return;
      }
      return { staffId, staffName: cu.name || staffId, lockedAt: nowIso() };
    }, { applyLocally: false });
    if (!r.committed) return { acquired: false, by: by || 'other staff' };
    onDisconnect(lockRef).remove();
    return { acquired: true };
  },
  // 잠금 전체(접수관리 진입 시 1회 — 다른 직원이 잡은 상세를 클릭 전에 미리 알기 위함)
  async getDetailLocks() { return (await get(ref(db, P.detailLocks))).val() || {}; },
  async releaseDetailLock(key) {
    const lockRef = ref(db, `${P.detailLocks}/${key}`);
    await remove(lockRef).catch(() => {});
    onDisconnect(lockRef).cancel().catch(() => {});
  },

  // ── 접수 알림·검증 ────────────────────────────────────────
  notifySingle(slot) {
    return sendTelegram(receiptMessage('📄', [slot]));
  },
  // 일반 글자 알림(텔레그램 + 카톡 '새 캠페인 접수' 받는 곳) — 자동 접수 결과
  notifyText(text) { return sendTelegram(String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')); },
  notifyExcelBatch(slots) {
    if (!slots.length) return;
    return sendTelegram(receiptMessage('📚', slots));
  },
  // 엑셀 파일 안 같은 캠페인 행 중복 표시 — 텔레그램 봇 엑셀접수와 같은 기준
  // 엑셀 접수: 행 그대로 한 행 = 캠페인 1건(같은 업체를 일 목표·비고·키워드 다르게 여러 건 받아도 됨 — 풀스택은 같은 MID·기간
  // 주문을 여러 건 받고 각자 진행함). 완전히 같은 행(MID·순위키워드·시작일·일수·일 목표·비고)만 sameCount로 표시해 접수 전에 확인받음(붙여넣기 실수 대비)
  markSameRows(rows) {
    const count = new Map(), key = r => [r.mid, r.rankKeyword, r.startDate, r.days, r.dailyTarget, r.note || ''].join('|');
    rows.forEach(r => { if (r.valid) count.set(key(r), (count.get(key(r)) || 0) + 1); });
    rows.forEach(r => { if (r.valid && count.get(key(r)) > 1) r.sameCount = count.get(key(r)); });
    return rows;
  },

  // ════════════════════════════════════════════════════════
  // 예약 분할
  // ════════════════════════════════════════════════════════
  getScheduleDispatchOnce() { return once(dispatchCache); },
  // 키 = 생성 시각 base36 + 난수(접수관리 genId와 같은 형식) — 디스패처가 $key 범위로 '방금 만든 지난 시각 예약'을
  // 찾으므로 push 키(-O…)를 쓰면 그 예약은 하루 1번 전체 조회 때까지 밀림
  async addScheduleDispatch(entry) {
    const key = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await set(ref(db, `${P.dispatch}/${key}`), { ...entry, status: 'pending', createdAt: nowIso() });
    return key;
  },
  // 하위 경로 update는 지워진 항목(완료 2일 정리·취소·재분류)을 그 필드만 가진 유령 항목으로 되살리므로 존재 확인 후 씀
  async updateScheduleDispatch(id, patch) {
    const root = id.split('/')[0];
    if (!(await get(ref(db, `${P.dispatch}/${root}/status`))).exists()) throw new Error('이미 처리되었거나 삭제된 예약 항목입니다 — 새로고침 후 다시 확인하세요.');
    return update(ref(db, `${P.dispatch}/${id}`), patch);
  },
  // 예약 항목·조각 수를 한 번에(원자적) — 키는 schedule 기준 상대경로('dispatch/{id}', 'batches/{key}/total' 등)
  updateSchedule(patch) {
    const bad = Object.keys(patch).filter(k => !/^(dispatch|batches)\//.test(k));
    if (bad.length) throw new Error(`schedule 밖 경로: ${bad.join(', ')}`);
    return update(ref(db, `${ROOT}/schedule`), patch);
  },
  // 대기 조각만 지움 — 서버가 막 전송을 시작한 조각은 못 지우고 그 키를 돌려줌(서버 선점과 겹쳐도 안전하게 조각마다 트랜잭션)
  async cancelPendingDispatch(ids) {
    const left = await Promise.all(ids.map(async id => {
      const r = await runTransaction(ref(db, `${P.dispatch}/${id}`), cur => cur && cur.status !== 'pending' ? undefined : null);
      return r.committed ? null : id;
    }));
    return left.filter(Boolean);
  },
  // 캠페인별 예약 조각 수(서버가 그룹 완료 판정에 씀)
  setScheduleBatch(key, { total, batchGroupId }) {
    return set(ref(db, `${P.batches}/${key}`), { total, done: 0, failed: 0, batchGroupId, createdAt: nowIso() });
  },
  async getScheduleBatch(key) { return (await get(ref(db, `${P.batches}/${key}`))).val(); },

  // ════════════════════════════════════════════════════════
  // 상품 설정 (전 계정 공용 1벌)
  // ════════════════════════════════════════════════════════
  onProdsChange(cb) { return prodsCache(cb); },
  onProdGroupsChange(cb) { return prodGroupsCache(cb); },
  saveProds(prods) { return set(ref(db, `${P.products}/prods`), prods); },
  saveProdGroups(groups) { return set(ref(db, `${P.products}/groups`), groups && groups.length ? groups : null); },

  // ════════════════════════════════════════════════════════
  // 등급·순위·파이프라인·광고분류
  // ════════════════════════════════════════════════════════
  // 카톡 알림 설정 {targets:[카톡 창 제목…], on:{알림 종류:{창 제목·'신청자':true}}, people:{직원 이름:카톡 이름}} — 알림 전용 PC automation/kakao-sender/kakao_poll.py가 읽음
  async getKakaoAlerts() { return (await get(ref(db, `${ROOT}/kakao_alerts`))).val() || {}; },
  saveKakaoAlerts(v) { return set(ref(db, `${ROOT}/kakao_alerts`), v); },
  // 직원 본인 1:1 켬/끔 {kind: true|false} — 관리자 설정(on)보다 우선, 바꾼 종류만 씀
  saveMyKakaoAlerts(kakaoName, v) { return update(ref(db, `${ROOT}/kakao_alerts/me/${kakaoName}`), v); },
  async getCampaignAlarms() { return (await get(ref(db, P.alarms))).val() || {}; },
  onCampaignAlarmsChange(cb) { return alarmsCache(cb); },
  async addCampaignAlarm(slotKey, days, hour) {
    const cu = HI.getCurrentUser() || {};
    await set(_push(ref(db, P.alarms)), { slotKey, days, hour, by: cu.name || cu.username || '', createdAt: nowIso() });
  },
  async removeCampaignAlarm(id) { await remove(ref(db, `${P.alarms}/${id}`)); },
  // 플레이스 키워드 시트 메인 탭 그 MID 줄(higherad-auto가 매일 01:10 복사) — {store, a, b, at} 또는 null
  async getPlaceKeyword(mid) { return (await get(ref(db, `hi/place_keywords/${safeKey(mid)}`))).val(); },
  // 날짜별 순위 {YYYY-MM-DD: {keyword, rank}} — since(날짜)를 주면 그날부터만 읽음. 순위키워드를 바꾼 MID엔 옛 키워드 날짜가 남아 있어 마지막 키워드 것만 돌려줌
  async getRanks(mid, since) {
    const node = ref(db, `${P.ranks}/${safeKey(mid)}`), all = (await get(since ? query(node, orderByKey(), startAt(since)) : node)).val() || {};
    const n = r => String(r?.keyword || '').replace(/\s+/g, ''), last = n(all[Object.keys(all).sort().at(-1)]);
    return Object.fromEntries(Object.entries(all).filter(([, r]) => n(r) === last));
  },
  async getRankBase() { return (await get(ref(db, P.rankBase))).val() || {}; },
  // 구글시트 '접수 가이드' 전 탭 원본 값 {sheets:[{title, values}]}(higherad-auto /guide-sheet, 직원만)
  getGuideSheet() { return callServer('/guide-sheet'); },
  // 플레이스 키워드 구글시트에 A급·B급 검색키워드 기입 — 같은 MID는 그 행 갱신(higherad-auto /place-keywords, 직원만)
  savePlaceKeywords(body) { return callServer('/place-keywords', body); },
  // 풀스택(유입플 업체) 사이트 중계(higherad-auto /fullstack, 직원만) — action: preview·order·targets·cancel·ping
  fullstack(action, body = {}) { return callServer('/fullstack', { action, ...body }); },
  // 업체 사이트(풀스택·부산·쇼핑 3곳)에서 오늘 돌아가는 일 수량 즉석 조회(higherad-auto /site-running, 직원만) — {vendors: {업체: 합}, errors}
  siteRunning() { return callServer('/site-running'); },
  kwCategoryOf,
  async getKwCategories() { return Object.values((await get(ref(db, P.kwCategories))).val() || {}); },
  saveKwCategories(list) { return set(ref(db, P.kwCategories), list); },
  async getNpRules() { return (await get(ref(db, P.npRules))).val(); },
  saveNpRules(r) { return set(ref(db, P.npRules), r || null); },
  async getPlanB() { return (await get(ref(db, P.planB))).val() || {}; },
  savePlanB(cfg) { return set(ref(db, P.planB), cfg); },
  // Plan-B 변경 내역(최근 14일, 서버가 정리) — 날짜 목록·그날 캠페인 목록은 작고, 조각(pieces)은 엑셀 받을 때만 읽음
  async getPlanBDays() { return Object.keys((await get(ref(db, `${ROOT}/planb_days`))).val() || {}).sort().reverse(); },
  async getPlanBLog(date, part) { return (await get(ref(db, `${ROOT}/planb_log/${date}/${part}`))).val() || {}; },
  // 예약 조각 현재 상태만(조각 전체 payload는 크니까 status 칸만 하나씩) — 완료 2일 뒤 정리된 조각은 null
  async getScheduleStatuses(keys) {
    const vals = await Promise.all(keys.map(k => get(ref(db, `${P.dispatch}/${k}/status`)).then(s => s.val())));
    return Object.fromEntries(keys.map((k, i) => [k, vals[i]]));
  },
  async getAdClassify() { return (await get(ref(db, P.adClassify))).val() || { groups: null, result: null }; },
  saveAdClassifyGroups(groups) { return set(ref(db, `${P.adClassify}/groups`), groups); },
  async getAdClassifyDaily() { return (await get(ref(db, `${P.adClassify}/daily`))).val() || {}; },
  async getAdClassifyRealtime() { return (await get(ref(db, `${P.adClassify}/realtime`))).val(); },
  saveAdClassifyRealtime(result) { return set(ref(db, `${P.adClassify}/realtime`), result); },

  // ════════════════════════════════════════════════════════
  // 회원 (키 = username)
  // ════════════════════════════════════════════════════════
  getUsers() { return once(usersCache); },
  onUsersChange(cb) { return usersCache(cb); },
  async addUser(data) {
    const username = data.username || _push(ref(db, P.users)).key;  // 키 = 캠페인 userId, 로그인 계정이 없어 자동 생성
    const rec = {
      username,
      agency: data.agency || '', agencyId: data.agency || '',
      unitPrice: Number(data.unitPrice) || 0,
      ...(data.yupflPrices && Object.keys(data.yupflPrices).length ? { yupflPrices: data.yupflPrices } : {}),  // 유입플 업체별 단가
      ...(data.rewardPrices?.length ? { rewardPrices: data.rewardPrices } : {}),  // 리워드 단가 목록(첫 줄 = unitPrice)
      memo: data.memo || '',
      createdAt: nowIso().slice(0, 10),
    };
    await authReady;
    const r = await runTransaction(ref(db, `${P.users}/${safeKey(username)}`), cur => cur ? undefined : rec);
    if (!r.committed) throw new Error('같은 키의 회원이 이미 있습니다. 다시 시도해 주세요.');
    return { ...rec, _key: safeKey(username) };
  },
  async updateUser(username, patch) {
    await update(ref(db, `${P.users}/${safeKey(username)}`), patch);
  },
  async deleteUser(username) {
    const u = (await get(ref(db, `${P.users}/${safeKey(username)}`))).val() || {};
    const agencyKey = safeKey(u.agencyId || u.agency);  // 빈 키면 bizfit_charge 전체가 지워지므로 제외
    await update(ref(db), { [`${P.users}/${safeKey(username)}`]: null, ...(agencyKey && { [`${P.bizfitCharge}/${agencyKey}`]: null }) });
  },
  // 대행사명 변경 시 정산 스냅샷·환불 키(시각__대행사__유저)·충전 계정(bizfit_charge/{대행사}) 이전.
  // 스냅샷 키는 '/'까지 치환, 환불 키는 '/' 미치환(정산관리 키 생성 규칙과 동일)
  async renameAgencyKeys(username, oldAgency, newAgency) {
    const updates = {};
    for (const [path, isSnap] of [[P.snapshots, true], [P.refunds, false]]) {
      const snap = await get(ref(db, path));
      if (!snap.exists()) continue;
      const k = v => String(v || '').replace(isSnap ? /[.#$[\]/]/g : /[.#$[\]]/g, '_');
      const from = `__${k(oldAgency)}__${k(username)}`, to = `__${k(newAgency)}__${k(username)}`;
      snap.forEach(node => {
        if (!node.key.endsWith(from)) return;
        updates[`${path}/${node.key.slice(0, -from.length)}${to}`] = isSnap ? { ...node.val(), agencyId: newAgency } : node.val();
        updates[`${path}/${node.key}`] = null;
      });
    }
    const oldCharge = `${P.bizfitCharge}/${safeKey(oldAgency)}`, newCharge = `${P.bizfitCharge}/${safeKey(newAgency)}`;
    const charge = oldCharge !== newCharge && (await get(ref(db, oldCharge))).val();
    if (charge) Object.assign(updates, { [newCharge]: charge, [oldCharge]: null });
    if (Object.keys(updates).length) await update(ref(db), updates);
  },

  // ── 비즈핏 계정 (대행사별 충전·접수 계정, 엑셀 버전 조회 계정) ──
  async getBizfitCharges() { return (await get(ref(db, P.bizfitCharge))).val() || {}; },
  chargeOf(charges, u) { return charges[safeKey(u.agencyId || u.agency)] || null; },  // 회원 → 충전 계정(키 = 대행사명)
  async getBizfitCharge(agencyId) { return (await get(ref(db, `${P.bizfitCharge}/${safeKey(agencyId)}`))).val(); },
  setBizfitCharge(agencyId, acct) { return update(ref(db, `${P.bizfitCharge}/${safeKey(agencyId)}`), acct); },  // update — 넘긴 필드만 바꿈(site null = 삭제)
  async getVersionCheckAccount() { return (await get(ref(db, P.versionCheck))).val(); },

  // ════════════════════════════════════════════════════════
  // 정산
  // ════════════════════════════════════════════════════════
  // 정산 묶음 키 = 접수 분 단위 시각__대행사__유저 — 고정 스냅샷·환불이 이 키로 저장돼 있어 규칙을 바꾸면 고정 금액이 끊김.
  // 빈 대행사·유저는 '-'(정산관리 groupByTimeAgency와 동일)
  settleGroupKey(slot) {
    return groupKeyParts(slot).map(safeKey).join('__');
  },
  // 환불 키는 '/'를 치환하지 않음(정산관리 refundKey 규칙 — 저장된 환불 키가 이 형태)
  refundGroupKey(slot) {
    return groupKeyParts(slot).map(v => v.replace(/[.#$[\]]/g, '_')).join('__');
  },
  // 정산 대상 — 옛 재접수 기록(isRequeue)·휴지통 제외. 정산관리·사이드바 배지·텔레그램 봇이 같은 기준을 써야 함
  isBillable(slot) {
    if (slot.isRequeue) return false; // 재접수는 기존 배분을 이어받을 뿐 새 결제 건이 아님
    return BILLABLE_STATUSES.has(slot.status);
  },
  // 캠페인 정산 금액(amount) = 전체 수량 × 리워드 단가(유입플 몫도 리워드 단가).
  // 정산관리 리워드·유입플 열은 단가 목록 각각으로 나눠 계산 — reward = (전체 − 유입플) 수량 × 리워드 단가,
  // yupfl·byVendor = 업체별 수량 × 그 대행사의 업체 단가(user.yupflPrices, 없으면 0 + missing). 이 둘은 amount에 안 더함.
  // 업체별 수량(yupflByVendor)이 없는 캠페인(업체 분류 전 승인·미승인)의 유입플은 승인 때 값(정산관리 업체 칸엔 '프리미엄'으로 표시).
  // 정산관리·자동 정산 도장·회원관리·텔레그램 봇(settlement.py)·회원 화면 같은 amount 규칙
  slotBill(s, user) {
    const price = Number(s.unitPrice) > 0 ? Number(s.unitPrice) : (user?.unitPrice || 0);
    const days = s.days || 0, total = (s.dailyTarget || 0) * days, amount = total * price;
    const vend = Object.entries(s.yupflByVendor || {}).filter(([, n]) => n > 0);
    if (!vend.length) {
      const yupfl = s.yupflAmount || 0;
      return { amount, reward: amount - yupfl, yupfl, missing: [], byVendor: yupfl ? { '프리미엄': yupfl } : {} };
    }
    // 업체 단가 = 접수 때 캠페인에 고정한 값, 그때 없던 업체만 지금 회원 단가
    const vp = { ...(user?.yupflPrices || {}), ...Object.fromEntries(Object.entries(s.yupflPrices || {}).filter(([, p]) => Number(p) > 0)) };
    const byVendor = Object.fromEntries(vend.map(([v, n]) => [v, n * days * (Number(vp[v]) || 0)]));
    const yupQty = vend.reduce((a, [, n]) => a + n, 0) * days;
    return { amount, reward: (total - yupQty) * price, yupfl: Object.values(byVendor).reduce((a, x) => a + x, 0),
      missing: vend.filter(([v]) => !(Number(vp[v]) > 0)).map(([v]) => v), byVendor };
  },
  // 그날(YYYY-MM-DD) 진행 중(active·split, 시작일~종료일) 캠페인의 업체별 유입플 일 수량 — 광고분류 '유입플' 구분.
  // 풀스택 = 사이트 진행 수량(fullstackDaily, 매시 동기화) — 배분 없이 사이트에 직접 넣은 주문도 포함. 같은 MID 캠페인엔 같은 주문이 붙어 와서
  //   MID당 한 번만, 값이 다르면 작은 쪽(오늘 진행 중인 캠페인엔 오늘 주문이 모두 붙으므로 큰 쪽은 다른 날짜 주문이 섞인 것).
  //   동기화 전(null)이면 배분값, false(사이트 진행 주문 없음)면 0
  // shortcut: 캠페인 기간 안의 내일 이후 시작 주문도 동기화 값에 섞임, 이어 넣기 예약이 잦아지면 동기화에서 오늘 수량을 따로 저장
  // higherad-jobs traffic_job.py yupfl_daily_by_vendor와 같은 규칙
  // siteVendors = 업체 사이트 오늘 수량 {업체: 합}(siteRunning) — 있는 업체는 캠페인 계산 대신 이 값
  yupflDaily(campaigns, day, siteVendors) {
    const out = {}, site = {}, share = {};
    campaigns.filter(c => ['active', 'split'].includes(c.status) && (c.startDate || '') <= day && day <= (c.endDate || '')).forEach(c => {
      const n = Object.values(c.fullstackDaily || {}).reduce((a, d) => a + (Number(d?.n) || 0), 0);
      if (n > 0) site[c.mid] = Math.min(site[c.mid] ?? n, n);
      vendorQty(c).forEach(([v, q]) => {
        if (v !== '풀스택') out[v] = (out[v] || 0) + q;
        else if (c.fullstackDaily == null) share[c.mid] = (share[c.mid] || 0) + q;
      });
    });
    const full = Object.values({ ...share, ...site }).reduce((a, n) => a + n, 0);
    if (full > 0) out['풀스택'] = full;
    return Object.fromEntries(Object.entries({ ...out, ...siteVendors }).filter(([, n]) => n > 0));
  },
  // 캠페인 지출(원가) — 정산관리와 같은 수량: 리워드 = 전체 − 유입플 − 차감 수량 × 리워드 원가(costs.reward 1개),
  // 유입플 = 업체별 수량(yupflByVendor, 업체 분류 전 승인 건은 yupflTarget 전부 '프리미엄'(legacySplit)) × 업체 원가. 차감 = 정산 차감 금액(수입).
  // 원가 없는 항목은 0 + missing
  slotCost(s, costs) {
    const days = s.days || 0, missing = [];
    const vend = legacySplit(s) ? (s.yupflTarget > 0 ? [['프리미엄', s.yupflTarget]] : []) : vendorQty(s);
    // ponytail: 리워드 원가는 여러 줄 저장하지만 계산은 첫 줄 하나(정산 수량이 리워드 합계뿐) — 상품별 계산은 상품별 수량 저장 후 추가
    const yc = costs?.yupfl || {}, rc = Array.isArray(costs?.reward) ? Number(costs.reward[0]?.price) || 0 : Number(costs?.reward) || 0;
    const yupfl = {};
    let yupQty = 0;
    vend.forEach(([v, n]) => {
      yupQty += n * days;
      if (!(Number(yc[v]) > 0)) missing.push(v);
      yupfl[v] = n * days * (Number(yc[v]) || 0);
    });
    const rewardQty = Math.max(0, (s.dailyTarget || 0) * days - yupQty - (s.deductTarget || 0));
    if (rewardQty > 0 && !rc) missing.push('리워드');
    const reward = rewardQty * rc;
    return { rewardQty, yupflDay: Object.fromEntries(vend), reward, yupfl, total: reward + Object.values(yupfl).reduce((a, v) => a + v, 0), deduct: s.deductAmount || 0, missing };
  },
  async getCosts() { return (await get(ref(db, P.costs))).val() || { reward: [], yupfl: {} }; },
  // 단가·원가 항목 — 저장값(없으면 처음 한 번만 시트에서 읽어 저장). refreshGuideItems = 시트 다시 읽기(불러오기 버튼·회전 아이콘)
  async getGuideItems() {
    const v = (await get(ref(db, P.guideItems))).val();
    return v ? { rewards: Object.values(v.rewards || {}), vendors: Object.values(v.vendors || {}) } : HI.refreshGuideItems();
  },
  async refreshGuideItems() {
    const { sheets } = await HI.getGuideSheet();
    const titles = (sheets || []).map(t => String(t.title || '').trim()).filter(Boolean);
    const rewards = titles.filter(t => t.includes('리워드')), vendors = ['풀스택', ...titles.filter(t => !t.includes('리워드') && t !== '풀스택')];  // 풀스택은 시트 탭이 없어도 단가·원가 항목
    const items = { rewards, vendors };
    await set(ref(db, P.guideItems), items);
    return items;
  },
  async getCostSnapshots() { return (await get(ref(db, P.costSnapshots))).val() || {}; },
  // 없는 키만 저장(이미 고정된 묶음은 절대 덮지 않음 — 캐시 말고 DB에서 키마다 확인)
  async freezeCostSnapshots(map) {
    const keys = Object.keys(map);
    const exists = await Promise.all(keys.map(k => get(ref(db, `${P.costSnapshots}/${k}`)).then(s => s.exists())));
    const updates = Object.fromEntries(keys.filter((_, i) => !exists[i]).map(k => [`${P.costSnapshots}/${k}`, map[k]]));
    if (Object.keys(updates).length) await update(ref(db), updates);
    return Object.keys(updates).length;
  },
  onCostsChange(cb) { return costsCache(cb); },
  onCostSnapshotsChange(cb) { return costSnapshotsCache(cb); },
  saveCosts(c) { return set(ref(db, P.costs), c); },
  getPaidSet() { return once(paidCache); },
  onPaidSetChange(cb) { return paidCache(cb); },
  setPaid(key, val) { return val ? set(ref(db, `${P.paid}/${key}`), true) : remove(ref(db, `${P.paid}/${key}`)); },
  getRefunds() { return once(refundsCache); },
  onRefundsChange(cb) { return refundsCache(cb); },
  setRefundAmount(key, amount) {
    return (!amount || amount <= 0) ? remove(ref(db, `${P.refunds}/${key}`)) : set(ref(db, `${P.refunds}/${key}`), amount);
  },
  // 환불 예정 — 대행사별로 미리 등록하면 이후 정산 묶음에 자동 차감
  // {agencyId, amount, remaining, createdAt, createdBy, applied:{묶음키: 차감액}, completedAt}
  onPendingRefundsChange(cb) { return pendingRefundsCache(cb); },
  // slotKey = 강제종료 환불(캠페인당 1건) — 키를 고정하고 이미 있으면 안 써서 재시도해도 두 번 등록되지 않음
  async addPendingRefund(agencyId, amount, slotKey = '') {
    const u = HI.getCurrentUser() || {};
    const rec = { agencyId, amount, remaining: amount, createdAt: nowIso(), createdBy: u.name || u.username || '' };
    if (!slotKey) return set(_push(ref(db, P.pendingRefunds)), rec);
    await authReady;
    await runTransaction(ref(db, `${P.pendingRefunds}/${HI.stopRefundId(slotKey)}`), cur => cur ? undefined : { ...rec, slotKey });
    await writeCampaign(slotKey, { refundAmount: amount }); // 목록 '환불' 배지
  },
  stopRefundId(slotKey) { return `stop_${slotKey}`; },
  // 오늘 종료할 때 환불 몫 — 비즈핏이 다음 날 종료되므로 내일(시작 전이면 시작일)부터 종료일까지
  stopRefund(slot, user, today = ymd(new Date())) {
    const t = new Date(`${today}T00:00:00`);
    t.setDate(t.getDate() + 1);
    const from = slot.startDate > ymd(t) ? slot.startDate : ymd(t);
    const days = slot.endDate >= from ? Math.round((new Date(`${slot.endDate}T00:00:00`) - new Date(`${from}T00:00:00`)) / 86400000) + 1 : 0;
    return { from, days, amount: HI.slotBill({ ...slot, days }, user).amount };
  },
  // 아직 하나도 차감 안 된 강제종료 환불을 지우면 캠페인의 '환불' 배지도 뗌
  async deletePendingRefund(id) {
    const r = ref(db, `${P.pendingRefunds}/${id}`), p = (await get(r)).val();
    await remove(r);
    if (p?.slotKey && p.remaining === p.amount && await readCampaign(p.slotKey)) await writeCampaign(p.slotKey, { refundAmount: null });
  },
  refundBadgeHtml(s) {
    return s.refundAmount > 0 ? ` <span class="status-badge s-force" title="환불 예정 ${Number(s.refundAmount).toLocaleString()}원 등록">환불</span>` : '';
  },
  // 묶음 하나에서 min(남은 금액, 묶음 금액)만 원자적으로 떼어감 — 여러 세션이 동시에 돌아도 같은 묶음엔 1번만
  async claimPendingRefund(id, groupKey, groupAmount) {
    await authReady;
    let take = 0;
    const r = await runTransaction(ref(db, `${P.pendingRefunds}/${id}`), cur => {
      take = 0;
      if (!cur || !(cur.remaining > 0) || cur.applied?.[groupKey] != null) return cur;
      take = Math.min(cur.remaining, groupAmount);
      const remaining = cur.remaining - take;
      return { ...cur, remaining, applied: { ...(cur.applied || {}), [groupKey]: take },
        ...(remaining <= 0 ? { completedAt: nowIso() } : {}) };
    });
    return r.committed ? take : 0;
  },
  // 정산 고정 스냅샷 — 과거 날짜 금액은 1회 고정(force 없으면 이미 있으면 안 씀)
  getAllSettleSnapshots() { return once(snapshotsCache); },
  onSettleSnapshotsChange(cb) { return snapshotsCache(cb); },
  async saveSettleSnapshot(snapKey, data, force = false) {
    const r = ref(db, `${P.snapshots}/${snapKey}`);
    if (!force) {
      await authReady;
      await runTransaction(r, cur => cur ? undefined : { ...data, savedAt: nowIso() });
      return;
    }
    await set(r, { ...data, savedAt: nowIso() });
  },
  deleteSettleSnapshot(snapKey) { return remove(ref(db, `${P.snapshots}/${snapKey}`)); },

  // 정산 충전·입금 도장(실제 비즈핏 충전 없음 — 정산관리 '완료' 버튼 + 입금 처리와 같은 기록). 접수관리 승인·삭제 시 자동 처리
  // 회원관리 '정산 자동 처리'(users autoSettle) 회원 건에만 씀. 담당자 = 로그인 직원.
  // 스냅샷이 이미 있으면(과거 날짜 고정분 등) 금액은 그대로 두고 비어 있는 도장만 채움. 없으면 정산관리 입금 버튼(bulkRow)과
  // 같은 금액 필드로 새로 씀 — 과거 날짜 행은 스냅샷 금액을 그대로 표시하므로 도장만 있는 스냅샷이면 금액 0으로 보임
  async stampChargeAndPaid(slots) {
    const cu = HI.getCurrentUser() || {};
    const by = cu.username || '-', byName = cu.name || cu.username || '알 수 없음', at = nowIso();
    const [live, recent, users, refunds] = await Promise.all([HI.getLive(), HI.getRecentClosed(), HI.getUsers(), HI.getRefunds()]);
    const price = s => Number(s.unitPrice) > 0 ? Number(s.unitPrice) : (users.find(u => u.username === s.userId)?.unitPrice || 0);
    // 묶음 중 이미 종료(closed)된 건도 입금 표시해야 정산관리가 '정산완료'로 봄 — 진행 중만 보면 그 건이 미정산으로 남음
    const byKey = new Map([...recent, ...live].map(s => [s._key, s]));
    slots.filter(Boolean).forEach(s => byKey.set(s._key, { ...byKey.get(s._key), ...s })); // 방금 승인한 값 우선(캐시 지연)
    const updates = {};
    for (const gk of new Set(slots.filter(Boolean).map(HI.settleGroupKey))) {
      const group = [...byKey.values()].filter(s => HI.settleGroupKey(s) === gk && HI.isBillable(s));
      // 묶음이 전부 승인(예약 포함)된 뒤에만 — 중간에 휴지통으로 빠지는 건이 금액에 반영되도록
      if (!group.length || group.some(s => s.status === 'pending' || s.status === 'accepted')) continue;
      const first = group[0];
      const cur = (await get(ref(db, `${P.snapshots}/${gk}`))).val(); // 캐시 말고 DB — 고정 금액을 늦은 캐시로 덮지 않게
      let snap;
      if (cur) {
        snap = { ...cur };
      } else {
        const refund = refunds[HI.refundGroupKey(first)] || 0;
        const userOf = s => users.find(u => u.username === s.userId);
        if (group.some(s => HI.slotBill(s, userOf(s)).missing.length)) continue; // 유입플 업체 단가 미설정 — 정산관리에서 설정 후 고정
        const amt = group.reduce((a, s) => a + HI.slotBill(s, userOf(s)).amount, 0);
        snap = {
          timeKey: minuteKey(first.createdAt), agencyId: first.agencyId || '-', userId: first.userId || '-',
          slotCount: group.length, totalTarget: group.reduce((a, s) => a + (s.dailyTarget || 0) * (s.days || 0), 0),
          amount: amt - refund, refund, unitPrice: price(first),
          deductAmt: group.reduce((a, s) => a + (s.deductAmount || 0), 0),
          deductTgt: group.reduce((a, s) => a + (s.deductTarget || 0), 0),
          yupflAmt: group.reduce((a, s) => a + HI.slotBill(s, userOf(s)).yupfl, 0),
        };
      }
      if (!snap.chargeConfirmedByName) {
        Object.assign(snap, { chargeConfirmedAt: at, chargeConfirmedBy: by, chargeConfirmedByName: byName, chargeApiDone: true, chargeApiAmount: snap.amount || 0 });
      }
      if (!snap.confirmedByName) Object.assign(snap, { confirmedAt: at, confirmedBy: by, confirmedByName: byName });
      updates[`${P.snapshots}/${gk}`] = { ...snap, savedAt: at };
      group.forEach(s => { updates[`${P.paid}/${s._key}`] = true; });
    }
    if (Object.keys(updates).length) await update(ref(db), updates);
  },

  // 사이드바 정산 배지 — 미정산 묶음 수. 진행 중 + 최근 30일 종료(+ 이 세션에서 전체 종료를 받았으면 그것까지)
  onUnpaidGroupsChange(cb) {
    let live = null, recent = null, paid = null;
    const calc = () => {
      if (!live || !recent || !paid) return; // 셋 다 오기 전엔 계산 안 함(입금셋보다 먼저 오면 배지가 잠깐 크게 뜸)
      const byKey = new Map([...HI.withClosed(recent), ...live].map(s => [s._key, s]));
      const groups = new Map();
      byKey.forEach(s => {
        if (!HI.isBillable(s)) return;
        const g = HI.settleGroupKey(s);
        groups.set(g, (groups.get(g) ?? true) && paid.has(s._key));
      });
      cb([...groups.values()].filter(allPaid => !allPaid).length);
    };
    const u1 = liveCache.subscribe(v => { live = v; calc(); });
    const u2 = recentClosedCache.subscribe(v => { recent = v; calc(); });
    const u3 = paidCache(v => { paid = v; calc(); });
    return () => { u1(); u2(); u3(); };
  },

  // ── 쇼핑슬롯 ──────────────────────────────────────────────
  onShopChange: shopCache,
  onShopSlotsChange: shopSlotsCache,
  // 입금 확인·접수 확인·차단 같은 직원 직접 쓰기(shop/ 기준 상대 경로 멀티패스)
  shopUpdate(patch) { return update(ref(db, 'shop'), patch); },
  async shopCall(path, body) {
    const res = await fetch(SHOP_API + path, { method: 'POST', headers: await HI.authHeaders(), body: JSON.stringify(body || {}) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.ok === false) throw new Error(j.error || `서버 오류 (${res.status})`);
    return j;
  },
};

window.HI = HI;
export default HI;
