// 고래상어 예약 마감 날짜 (YYYY-MM-DD). 여기에 넣은 날은 모든 예약폼과 에이전시 포털에서 예약을 받지 않는다.
// 다시 열려면 그 날짜만 지우면 된다.
export const CLOSED_DATES = ["2026-12-26", "2026-12-28", "2026-12-29"];
// 상품만 마감: 그날 그 상품만 받지 않고 나머지 상품은 그대로 받는다 (VF=VIP 패스트트랙, F=패스트트랙, R=레귤러, T=티켓만)
export const CLOSED_TOURS = { "2026-12-29": ["VF"], "2026-12-30": ["VF", "F"] };
// 상품 전체 마감: 날짜와 상관없이 그 상품을 받지 않는다. 다시 열려면 [] 로 비우면 된다 (예: ["VF"] 이면 VIP만 마감)
export const CLOSED_PRODUCTS = [];
export const isClosedProduct = (tour) => CLOSED_PRODUCTS.includes(tour);
// 그날만 미팅 시간이 다른 상품: 원래 시간(패스트트랙 07:30)은 마감하고 여기 적은 시간으로만 받는다. 예약폼·에이전시 포털·바우처에 같이 적용
export const SLOT_TIMES = { "2026-12-29": { F: "08:30" } };

// ── 슬롯 (사장님 2026-12-30) ── 출발 시간별로 남은 자리. ERP "고래상어 관리 → 슬롯 설정"에서 닫거나 바꾸면 여기로 바로 들어온다.
// 위의 날짜 목록은 비상용으로 남겨 둔다 (둘 중 하나라도 마감이면 마감). ERP 가 답하지 않으면 슬롯 없이 예전처럼 받는다.
let S = null;
let memKey = "";
const newKey = () => Math.random().toString(36).slice(2) + Date.now().toString(36);
const holdKey = () => { try { let k = localStorage.getItem("ws_hold_k"); if (!k) { k = newKey(); localStorage.setItem("ws_hold_k", k); } return k; } catch (_) { return (memKey = memKey || newKey()); } };
// 예약이 끝난 뒤 같은 브라우저에서 또 예약하는 경우(에이전시) 앞 예약이 잡은 자리를 지우지 않게 표시를 새로 만든다
export const endHold = () => { memKey = ""; try { localStorage.removeItem("ws_hold_k"); } catch (_) {} };
export async function loadSlots() {
  try { const r = await fetch("/api/slots?k=" + encodeURIComponent(holdKey()), { cache: "no-store", signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined }); const j = await r.json(); if (j && j.ok && j.base) S = j; } catch (_) {}
  return !!S;
}
const day = (d) => String(d || "").trim();
const slotsOf = (d, tour) => (S && ((S.days || {})[day(d)] || S.base)[tour]) || null;
// [[시간, 남은 자리]] — 남은 자리 null = 제한 없음, 0 = 마감. 슬롯을 못 읽었으면 null
export const slotList = (d, tour) => { const x = slotsOf(d, tour); return x ? Object.entries(x).sort((a, b) => a[0].localeCompare(b[0])) : null; };
export const slotLeft = (d, tour, time) => { const x = slotsOf(d, tour), n = x ? x[tour === "T" ? "all" : time] : null; return n === undefined ? 0 : n; };   // 목록에 없는 시간·빈 시간은 못 받음
const slotsClosed = (d, tour) => { const x = day(d) && slotsOf(d, tour); return !!x && Object.values(x).every(n => n === 0); };
// 결제로 넘어가기 직전에 30분 자리 잡기. { ok:false, left } 면 그새 찬 것. ERP 가 답하지 않으면 막지 않는다
export async function holdSlot({ date, tour, time, people, name }) {
  const k = holdKey();
  try {
    const r = await fetch("/api/slots", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ k, date, tour, time, pax: people, name }), signal: AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined }), j = await r.json();
    if (j && j.ok === false) { if (S && j.slots) (S.days = S.days || {})[day(date)] = j.slots; return j; }
  } catch (_) {}
  return { ok: true };
}
const only = (d, tour) => { const L = (slotList(d, tour) || []).filter(([h, n]) => n !== 0 && h !== "all"); return tour === "F" && L.length === 1 ? L[0][0] : ""; };
export const slotTime = (d, tour) => (SLOT_TIMES[day(d)] || {})[tour] || only(d, tour);
export const isClosedDay = (d) => CLOSED_DATES.includes(day(d)) || (!!S && ["VF", "F", "R", "T"].every(t => slotsClosed(d, t)));
export const isClosedDate = (d, tour) => isClosedProduct(tour) || isClosedDay(d) || (CLOSED_TOURS[day(d)] || []).includes(tour) || slotsClosed(d, tour);
const ymd = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
// 그 상품을 골랐을 때 달력에서 막을 날짜 전부
export const closedDatesFor = (tour) => isClosedProduct(tour) ? [() => true] : [...CLOSED_DATES, ...Object.keys(CLOSED_TOURS).filter(d => CLOSED_TOURS[d].includes(tour)), (x) => slotsClosed(ymd(x), tour)];
