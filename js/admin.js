import { db, auth, firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  collection,
  query,
  orderBy,
  getDocs,
  getDoc,
  doc,
  updateDoc,
  deleteDoc,
  setDoc,
  addDoc,
  increment,
  serverTimestamp,
  where,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  getAuth,
  createUserWithEmailAndPassword,
  updatePassword,
  sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

// DOM Elements
const loginOverlay = document.getElementById("login-overlay");
const dashboard = document.getElementById("dashboard");
const emailInput = document.getElementById("email-input");
const passwordInput = document.getElementById("password-input");
const loginBtn = document.getElementById("login-btn");
const loginError = document.getElementById("login-error");
const logoutBtn = document.getElementById("logout-btn");
const refreshBtn = document.getElementById("refresh-btn");

const tbody = document.getElementById("reservation-tbody");
const statTotal = document.getElementById("stat-total");
const statPending = document.getElementById("stat-pending");
const statConfirmed = document.getElementById("stat-confirmed");

const voucherModal = document.getElementById("voucher-modal");
const voucherModalBody = document.getElementById("voucher-modal-body");
const voucherModalClose = document.getElementById("voucher-modal-close");
const reservationsById = {}; // id -> Firestore data, populated by loadReservations()

let unsubscribeReservations = null;

// 대기중 목록에 이미 올라와 있던 예약들. null이면 아직 첫 렌더 전이라
// "새로 들어온 건"을 가릴 기준이 없다는 뜻이다.
let seenPendingIds = null;

// ── 파트너 정산 링크 ──
// 파트너는 로그인 없이 링크로 본다. 어드민이 예약 스냅샷을 받을 때마다 파트너 몫만
// 추려 partnerReports/{토큰} 에 써두고, partner.html 은 그 한 문서만 읽는다.
// 토큰은 어드민만 읽는 partnerConfig 에 두어 공개 코드에 남기지 않는다.
// 정산금은 확정 예약의 "결제금액 − Maya 수수료 − 넷가×인원" — 어드민이 계산해 행마다 넣는다.
const PARTNER_REPORTS = {
  YEBO: { name: "예보 (YEBO)", perPerson: 450 }
};
// ── 정산 계산 (Maya 결제는 정산 완료된 것으로 본다) ──
// Maya Checkout 카드 요율(공시 "starts at"): 3.5% + 건당 ₱10. 결제수단을 따로 받지
// 않으므로 모든 Maya 결제에 카드 요율을 적용한다 (GCash·QR은 더 싸므로 보수적인 값).
const MAYA_FEE_RATE = 0.035;
const MAYA_FEE_FIXED = 10;
// 1인 넷가 — 에이전시 포털 NET_PRICES 와 같은 표 (패스트트랙 외국인 ₱3,150)
const SETTLE_NET_PRICES = {
  VF: { PH: 4450, FOREIGN: 4450 }, // 4인 이상은 1인 3,650 (netCostOf) — 사장님 넷가 표 2027-01-01
  F:  { PH: 3000, FOREIGN: 3150 },
  R:  { PH: 2300, FOREIGN: 2600 },
  T:  { PH: 1620, FOREIGN: 1920 },
};
// 정산금 = 결제금액 − Maya 수수료 − 넷가×인원 으로 정산하는 파트너
const NET_PAYOUT_PARTNERS = ["YEBO", "BOJAMUSSA"]; // 보자무싸는 예보와 같은 조건
// 정산금 = 판매가 × 10% 로 정산하는 리조트 (카드 수수료는 우리 부담). 펠리즈는 해당 없음.
// 이 방식으로 바꾸기 전에 이미 정산 완료한 건은 옛 방식(결제 − 수수료 − 넷가) 금액 그대로 둔다.
const COMMISSION_PARTNERS = ["HABAGAT", "AZALEA"];
const COMMISSION_RATE = 0.10;
const COMMISSION_SINCE = Date.parse("2026-11-19T11:48:00+08:00") / 1000;
// 말룸파티 옵션: 1인 3,600 PHP. 제휴사(예보 제외) 마진은 1인 1,200 PHP.
// 예보는 마진 없음 — 옵션 금액 전액을 넷가로 잡아 정산금이 늘지 않게 한다.
const MALUMPATI_PRICE = 3600;
const MALUMPATI_PARTNER_MARGIN = 1200;
// 펠리즈: 손님 10% 할인만, 커미션·정산금 없음 (말룸파티 포함 예약도) — 사장님 2026-12-28
const DISCOUNT_ONLY_PARTNERS = ["FELIZ"];
const PAYOUT_PARTNERS = [...NET_PAYOUT_PARTNERS, ...COMMISSION_PARTNERS, ...DISCOUNT_ONLY_PARTNERS];
// 인원 표시: 소인이 있으면 "3명 (소인 1)"
const paxLabel = (d) => `${d.people}명${Number(d.children) ? ` (소인 ${Number(d.children)})` : ""}`;
const malumpatiPeople = (d) => (d && d.malumpati ? (Number(d.people) || 0) : 0);
const round2 = (n) => Math.round(n * 100) / 100;
function isMayaPaid(d) {
  return d.paymentStatus === "paid" && d.paymentMethod === "Maya";
}
function mayaFeeOf(d) {
  const total = Number(d.totalPrice) || 0;
  if (!isMayaPaid(d) || !total) return 0;
  return round2(total * MAYA_FEE_RATE + MAYA_FEE_FIXED);
}
// 마야가 실제로 떼는 돈 = 수수료 2.8% + ₱10, 그리고 수수료 뺀 금액의 원천세 0.5% (마야 정산 메일로 확인, ERP 마야 탭과 같은 계산).
// 정산 탭·대시보드의 실수령에만 쓴다. 파트너 정산금은 약속한 3.5% + ₱10(mayaFeeOf) 그대로.
function mayaCutOf(d) {
  const total = Number(d.totalPrice) || 0;
  if (!isMayaPaid(d) || !total) return 0;
  const fee = round2(total * 0.028 + 10);
  return round2(fee + round2((total - fee) * 0.005));
}
// 파트너별 넷가 예외 — 보자무싸 레귤러(외국인)는 판매가 ₱3,000 중 우리가 ₱2,820을 받고, 나머지에서 카드 수수료를 뺀 게 보자무싸 정산금 (수수료 보자무싸 부담)
const PARTNER_NET_OVERRIDES = {
  BOJAMUSSA: { R: { FOREIGN: 2820, PH: 2200 } }, // 필리핀 레귤러(₱2,520)도 보자무싸 몫 ₱320
};
const VIP_NET_SINCE = Date.parse("2027-01-01T18:00:00+08:00") / 1000; // 이보다 전에 정산 끝난 VIP 는 옛 넷가(5,000) 그대로
function netCostOf(d) {
  if (d.tourType === "VF") {
    const n = Number(d.people) || 0, at = d.refSettled && d.refSettledAt && d.refSettledAt.seconds;
    return (at && at < VIP_NET_SINCE ? 5000 : n >= 4 ? 3650 : 4450) * n;
  }
  const base = SETTLE_NET_PRICES[d.tourType];
  const over = ((PARTNER_NET_OVERRIDES[d.referralCode] || {})[d.tourType]) || {};
  const t = base && { ...base, ...over };
  if (!t) return 0;
  // 외국인·필리핀인이 섞인 예약은 국적별 인원(paxForeign·paxPH)으로 계산
  if (d.paxForeign != null || d.paxPH != null) return t.FOREIGN * (Number(d.paxForeign) || 0) + t.PH * (Number(d.paxPH) || 0);
  return t[d.nationality === "PH" ? "PH" : "FOREIGN"] * (Number(d.people) || 0);
}
// 국적 표시 — 혼합 예약은 "외국인 2 · 필리핀 1"
function natLabel(d) {
  if (d && d.nationality === "MIXED") return `외국인 ${Number(d.paxForeign) || 0} · 필리핀 ${Number(d.paxPH) || 0}`;
  return ({ PH: "필리핀", CN: "중국인", KR: "한국인", FOREIGN: "외국인" })[d && d.nationality] || (d && d.nationality) || "-";
}
// 정산금 계산 근거 (마우스 올리면 보이는 설명)
function payoutBasis(r) {
  const mp = malumpatiPeople(r);
  if (DISCOUNT_ONLY_PARTNERS.includes(r.referralCode)) return "손님 할인만 (커미션 없음)";
  if (mp && usesCommission(r)) return `고래상어+말룸파티 ${mp}명 × ₱${MALUMPATI_PARTNER_MARGIN.toLocaleString()}`;
  if (usesCommission(r)) return `판매가 ${fmtPeso2(r.totalPrice)} × 10%`;
  if (mp) return `투어분만 계산 (말룸파티 옵션 ${fmtPeso2(mp * MALUMPATI_PRICE)} 제외, 마진 없음)`;
  return `결제 ${fmtPeso2(r.totalPrice)} − Maya ${fmtPeso2(mayaFeeOf(r))} − 넷가 ${fmtPeso2(netCostOf(r))}`;
}
// 파트너 정산금 — 확정 예약만
function usesCommission(d) {
  if (!COMMISSION_PARTNERS.includes(d.referralCode)) return false;
  const at = d.refSettledAt && d.refSettledAt.seconds;
  return !(d.refSettled && at && at < COMMISSION_SINCE);
}
function partnerPayoutOf(d) {
  if (d.status !== "confirmed" || DISCOUNT_ONLY_PARTNERS.includes(d.referralCode)) return 0;
  const mp = malumpatiPeople(d);
  // 고래상어+말룸파티 예약은 투어 커미션 대신 1인 1,200 PHP가 전체 정산금
  if (mp && usesCommission(d)) return round2(mp * MALUMPATI_PARTNER_MARGIN);
  if (usesCommission(d)) return round2((Number(d.totalPrice) || 0) * COMMISSION_RATE);
  // 예보: 말룸파티 옵션은 마진 없음 — 옵션 금액을 빼고 투어만 있었을 때와 똑같이 계산
  if (mp) {
    const tour = (Number(d.totalPrice) || 0) - mp * MALUMPATI_PRICE;
    return round2(tour - (tour * MAYA_FEE_RATE + MAYA_FEE_FIXED) - netCostOf(d));
  }
  return round2((Number(d.totalPrice) || 0) - mayaFeeOf(d) - netCostOf(d));
}
function fmtPeso2(n) {
  return "₱" + (Number(n) || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
}
// 관리자 PC 시간 기준 "YYYY-MM" (toISOString 은 UTC라 매월 1일 오전 8시 전엔 지난달이 나온다)
function localYearMonth(date = new Date()) {
  return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0");
}

const partnerTokens = {};
const lastReportJson = {};
let lastReservationSnap = null;

function newPartnerToken() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function loadPartnerTokens() {
  for (const code of Object.keys(PARTNER_REPORTS)) {
    const ref = doc(db, "partnerConfig", code);
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data().token) {
      partnerTokens[code] = snap.data().token;
    } else {
      const token = newPartnerToken();
      await setDoc(ref, { token, createdAt: serverTimestamp() });
      partnerTokens[code] = token;
    }
  }
}

function publishPartnerReports(querySnapshot) {
  for (const [code, cfg] of Object.entries(PARTNER_REPORTS)) {
    const token = partnerTokens[code];
    if (!token) continue;
    const rows = [];
    querySnapshot.forEach((s) => {
      const d = s.data();
      if (d.referralCode !== code || isAbandonedCardBooking(d)) return;
      // 파트너에게는 이 필드만 넘긴다 — 이메일·연락처는 담지 않는다
      rows.push({
        date: d.date || "",
        name: d.name || "",
        people: Number(d.people) || 0,
        totalPrice: Number(d.totalPrice) || 0,
        status: d.status || "",
        settled: d.refSettled === true,
        fee: mayaFeeOf(d),
        net: netCostOf(d),
        payout: partnerPayoutOf(d)
      });
    });
    const json = JSON.stringify({ partner: { name: cfg.name, perPerson: cfg.perPerson }, reservations: rows });
    if (json === lastReportJson[code]) continue;
    lastReportJson[code] = json;
    setDoc(doc(db, "partnerReports", token), { json, updatedAt: serverTimestamp() })
      .catch((err) => console.error("파트너 요약 저장 실패:", code, err));
  }
}

function renderPartnerLink() {
  const box = document.getElementById(`${_partnerPrefix}-partner-link`);
  if (!box) return;
  const token = partnerTokens[_partnerCode];
  if (!token) { box.innerHTML = ""; return; }
  const url = `https://boracaywhaleshark.com/partner?t=${token}`;
  box.innerHTML = `
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:10px 14px;margin:0 0 12px;background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;">
      <span style="font-size:.8rem;font-weight:700;color:#0369a1;">파트너 정산 링크</span>
      <input readonly value="${url}" style="flex:1;min-width:240px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:6px;font-size:.8rem;background:#fff;">
      <button class="action-btn" style="background:#0284c7;color:#fff;border-color:#0284c7;">복사</button>
    </div>`;
  const btn = box.querySelector("button");
  btn.addEventListener("click", () => {
    navigator.clipboard.writeText(url).then(() => {
      btn.textContent = "복사됨";
      setTimeout(() => { btn.textContent = "복사"; }, 1500);
    });
  });
}

function updatePendingBadge(count, arrived) {
  const badge = document.getElementById("dash-pending-count");
  if (badge) {
    badge.textContent = count ? String(count) : "";
    badge.classList.toggle("has-new", arrived > 0);
  }
  // 다른 탭을 보고 있어도 알아채도록 제목에 표시한다.
  document.title = count ? `(${count}) 대기중 · ADMIN` : "Admin Dashboard | BORACAY WHALE SHARK";
  if (arrived > 0) {
    const note = document.getElementById("topbar-greeting-sub");
    if (note) note.textContent = `새 예약 ${arrived}건이 들어왔습니다.`;
  }
}

// 카드 결제는 Maya로 넘어가기 전에 예약 문서를 먼저 만들기 때문에, 손님이
// 결제창에서 이탈하면 결제되지 않은 예약이 그대로 남습니다. 이런 건 실제
// 예약이 아니므로 관리자 화면·집계에서 제외합니다. 현장결제(cash)와 여행사
// 예약은 미결제 상태가 정상이므로 그대로 둡니다.
// 현장에서 받기로 한 예약은 미결제가 정상이다. 결제수단 문구가 시기마다
// 바뀌어 왔으므로(PayMongo·GCash·QRPh·Maya…) 온라인 수단을 열거하지 않고,
// 현장결제 계열만 추려 그 외의 미결제를 이탈 건으로 본다.
const PAY_LATER_METHODS = [
  'cash', 'On-Site', '현장결제', '현장결제 (GCash/현금)',
  '보라카이션 오피스페이', 'cash_office'
];

// 예약에 저장된 유입 경로 한 줄 요약 (track.js가 손님 브라우저에서 담아온 값)
const SOURCE_NAMES = { direct: "직접/메신저", site: "사이트 내부", google_ads: "구글광고", facebook: "페이스북" };
function sourceLabel(x) {
  if (!x) return "";
  const from = x.ad || x.from || "";
  let label = SOURCE_NAMES[from] || from.replace(/^(m|l|lm)\./, "");
  if (x.utm) label += " · " + x.utm;
  if (x.ref) label += " · ref " + x.ref;
  return label;
}
function sourceLine(src) {
  if (!src || (!src.last && !src.first)) return "";
  const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const parts = [];
  if (src.first) parts.push("처음: " + sourceLabel(src.first));
  if (src.last) parts.push((src.first ? "이번: " : "") + sourceLabel(src.last));
  return `<div style="font-size:.7rem;color:var(--admin-text-muted);margin-top:3px;white-space:nowrap;" title="${escHtml(JSON.stringify(src))}">${escHtml(parts.join(" / "))}</div>`;
}
function isAbandonedCardBooking(d) {
  if (d.bookedBy || d.agencyId) return false;        // 여행사 예약
  if (d.paymentStatus === 'paid') return false;      // 결제 완료
  return !PAY_LATER_METHODS.includes(d.paymentMethod);
}

// 손님이 결제 직후 창을 닫으면 success 페이지가 못 돌아 확정 처리가 빠진다.
// 그 예약은 미결제로 남고 위 필터에 걸려 목록에서 사라지므로, 돈은 들어왔는데
// 어드민에서는 존재 자체가 보이지 않는다. Maya에 실제 결제 여부를 되물어
// 되살린다 — 웹훅이 오든 말든 어드민을 열 때마다 스스로 정리된다.
const VOUCHER_SECRET = "lA6grkC0pujbOn5B5ooSip3z9N-Wvwre";
const VOUCHER_ENDPOINT = "https://script.google.com/macros/s/AKfycbzTPR3kwrarZUs7_H8Eta094STF_xmIN7BVyF-6JLhg7KMTQgG4DUbbRBwFVqxa3F0k/exec";
const RECONCILE_LIMIT = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

// VIP는 호텔로 픽업 가므로 손님이 적은 호텔명(resort)을 이름 밑에 보여준다
function vipHotelHtml(d) {
  if (!d || d.tourType !== "VF" || !d.resort) return "";
  const h = String(d.resort).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  return `<div style="font-size:0.75rem;font-weight:600;color:#7e22ce;margin-top:3px;">🏨 ${h}</div>`;
}

async function mayaLookup(item) {
  const res = await fetch("/api/maya-status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(item.checkoutId
      ? { secret: VOUCHER_SECRET, checkoutId: item.checkoutId }
      : { secret: VOUCHER_SECRET, rrn: item.id })
  });
  return res.json();
}
function mayaPaid(data) {
  return !!(data && data.ok && (
    data.paid === true ||
    data.paymentStatus === "PAYMENT_SUCCESS" ||
    data.status === "PAYMENT_SUCCESS"
  ));
}

// 결제 완료 화면을 못 거친 손님은 바우처 메일도 못 받았다. 되살릴 때 대신 보낸다.
async function sendVoucherFor(d) {
  const body = JSON.stringify({
    secret: VOUCHER_SECRET,
    tourType: d.tourType, date: d.date, people: d.people, ...(d.children ? { adults: d.adults, children: d.children } : {}),
    pickup: d.pickup, meetingTime: d.meetingTime, nationality: d.nationality,
    totalPrice: d.totalPrice, paymentStatus: "paid", paymentMethod: "Maya",
    currency: d.currency || "PHP", name: d.name, email: d.email, lang: "en"
  });
  const opts = { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body };
  const res = await fetch(VOUCHER_ENDPOINT, opts);
  const text = await res.text();
  if (text.trim().startsWith("<") && res.url && res.url !== VOUCHER_ENDPOINT) {
    return (await fetch(res.url, opts)).json();
  }
  return JSON.parse(text);
}


// 어드민을 열 때마다 Maya와 대조한다.
//  결제는 됐는데 기록이 빠진 예약 → 결제완료로 올리고 바우처 발송
async function reconcilePendingCardPayments() {
  let snap;
  try {
    snap = await getDocs(query(collection(db, "reservations"), orderBy("createdAt", "desc")));
  } catch (err) {
    console.error("결제 대조: 예약을 불러오지 못했습니다", err);
    return { recovered: 0 };
  }

  const now = Date.now();
  const all = [];
  snap.forEach((docSnap) => all.push({ id: docSnap.id, d: docSnap.data() }));
  const createdMs = (d) => (d.createdAt && d.createdAt.toMillis ? d.createdAt.toMillis() : 0);

  const unpaid = all.filter(({ d }) =>
    isAbandonedCardBooking(d) && d.paymentMethod === "Maya" && d.status !== "cancelled" &&
    createdMs(d) >= now - 7 * DAY_MS);

  let recovered = 0;
  for (const item of unpaid.slice(0, RECONCILE_LIMIT)) {
    try {
      const data = await mayaLookup({ id: item.id, checkoutId: item.d.checkoutId });
      if (mayaPaid(data)) {
        await updateDoc(doc(db, "reservations", item.id), { paymentStatus: "paid" });
        recovered++;
        try {
          const v = await sendVoucherFor(item.d);
          if (v && v.ok) await updateDoc(doc(db, "reservations", item.id), { voucherSentByAdminAt: serverTimestamp() });
        } catch (err) { console.error("바우처 발송 실패:", item.id, err); }
      }
    } catch (err) {
      console.error("결제 대조 실패:", item.id, err);
    }
  }

  // 반대 방향도 확인: 결제완료로 찍혔는데 Maya엔 성공 결제가 없는 예약(인증 실패·환불·취소)
  const paidRecent = all.filter(({ d }) =>
    d.paymentMethod === "Maya" && d.paymentStatus === "paid" && d.status !== "cancelled" &&
    !d.bookedBy && !d.agencyId && createdMs(d) >= now - 7 * DAY_MS);
  const mismatched = [];
  for (const item of paidRecent.slice(0, RECONCILE_LIMIT)) {
    try {
      const data = await mayaLookup({ id: item.id, checkoutId: item.d.checkoutId });
      if (data && data.ok && !mayaPaid(data)) mismatched.push(`${item.d.name} (${item.d.date})`);
    } catch (err) {
      console.error("결제 검증 실패:", item.id, err);
    }
  }

  return { recovered, mismatched };
}

function runReconcile() {
  reconcilePendingCardPayments().then(({ recovered, mismatched = [] }) => {
    const note = document.getElementById("topbar-greeting-sub");
    const msgs = [];
    if (recovered) msgs.push(`결제가 확인된 예약 ${recovered}건을 대기중 목록에 올리고 바우처를 보냈습니다.`);
    if (mismatched.length) msgs.push(`⚠️ Maya에 실제 결제가 없는 예약: ${mismatched.join(", ")} — 확인 후 취소하세요.`);
    if (note && msgs.length) {
      note.textContent = msgs.join(" ");
      if (mismatched.length) { note.style.color = "#dc2626"; note.style.fontWeight = "700"; }
    }
    if (recovered) loadReservations();
  });
}

// =====================================================================
// 푸시 알림 — Cloud Functions 없이, 관리자 브라우저가 직접 Expo Push API를
// 호출합니다(관리자가 확정 버튼을 누르는 순간이 곧 "이벤트 발생 시점"이라
// 서버 트리거가 따로 필요 없습니다). 예약에 저장된 pushToken(앱에서 예약할
// 때 자동으로 붙음)이 있을 때만 보내고, 없으면 조용히 무시합니다.
// =====================================================================
async function sendExpoPush(messages) {
  const list = messages.filter((m) => m && m.to);
  if (!list.length) return;
  // Expo의 푸시 API는 한 번 요청에 최대 100건까지만 받아줘서, 그보다 많으면
  // 100개씩 잘라 나눠 보냅니다.
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    try {
      await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(chunk),
      });
    } catch (err) {
      console.error("Push send failed:", err);
    }
  }
}

function notifyReservationConfirmed({ pushToken, date, tourType }) {
  if (!pushToken) return;
  const tourName = TOUR_NAMES_FOR_SETTLEMENT[tourType] || tourType || "";
  sendExpoPush([{
    to: pushToken,
    title: "🐋 예약이 확정되었습니다",
    body: `${date || ""} ${tourName} 예약이 확정됐어요!`.trim(),
  }]);
}

// Real Firebase Authentication — replaces the old client-side-only PIN check,
// which never satisfied Firestore's `request.auth != null` rule anyway.
const SUPERADMIN_EMAIL = 'ehdgus0737@naver.com';

// 2차 Firebase 앱 — 새 계정 생성 시 현재 로그인 세션을 유지하기 위해 사용.
const secondaryApp = initializeApp(firebaseConfig, "admin-secondary");
const secondaryAuth = getAuth(secondaryApp);

async function isAllowedAdmin(user) {
  if (user.email === SUPERADMIN_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, "adminAccounts", user.uid));
    return snap.exists() && snap.data().active === true;
  } catch (_) { return false; }
}

onAuthStateChanged(auth, async (user) => {
  if (user) {
    const allowed = await isAllowedAdmin(user);
    if (!allowed) {
      loginOverlay.style.display = "flex";
      dashboard.style.display = "none";
      loginError.textContent = `접근 권한 없음: ${user.email} 은 관리자 계정이 아닙니다.`;
      loginError.style.display = "block";
      signOut(auth);
      return;
    }
    loginOverlay.style.display = "none";
    dashboard.style.display = "block";
    // Topbar user info
    const emailShort = document.getElementById("topbar-email-short");
    const avatar = document.getElementById("topbar-avatar");
    if (emailShort) emailShort.textContent = user.email.split("@")[0];
    if (avatar) avatar.textContent = (user.email[0] || "A").toUpperCase();
    loadDashboard();
    runReconcile();
    loadPartnerTokens().then(() => {
      if (lastReservationSnap) publishPartnerReports(lastReservationSnap);
      renderPartnerLink();
    }).catch(err => console.error("파트너 링크 준비 실패:", err));
  } else {
    if (unsubscribeReservations) {
      unsubscribeReservations();
      unsubscribeReservations = null;
      seenPendingIds = null;
    }
    document.title = "Admin Dashboard | BORACAY WHALE SHARK";
    loginOverlay.style.display = "flex";
    dashboard.style.display = "none";
  }
});

loginBtn.addEventListener("click", async () => {
  loginError.style.display = "none";
  try {
    await signInWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
  } catch (err) {
    console.error("Login failed:", err);
    loginError.style.display = "block";
    passwordInput.value = "";
  }
});

[emailInput, passwordInput].forEach(el => {
  el.addEventListener("keyup", (e) => {
    if (e.key === "Enter") loginBtn.click();
  });
});

logoutBtn.addEventListener("click", () => {
  signOut(auth);
  emailInput.value = "";
  passwordInput.value = "";
});

refreshBtn.addEventListener("click", () => {
  loadReservations();
  runReconcile();
});

// Sidebar view switch — Dashboard / B2B Partners / Reservations / Products &
// Pricing / Deposit·Cash / Settlement / Reports.
const VIEW_LOADERS = {
  dashboard: loadDashboard,
  reservations: loadReservations,
  agencies: () => { loadAgencies(); },
  depositcash: loadDepositRequests,
  settlement: loadSettlement,
  referral: loadReferralCodes,
  yebo: () => showPartnerView('YEBO', 'yebo'),
  habagat: () => showPartnerView('HABAGAT', 'habagat'),
  azalea: () => showPartnerView('AZALEA', 'azalea'),
  bojamussa: () => showPartnerView('BOJAMUSSA', 'bojamussa'),
  accounts: loadAdminAccounts,
};

document.querySelectorAll(".nav-item[data-view]").forEach(navEl => {
  navEl.addEventListener("click", (e) => {
    e.preventDefault();
    document.querySelectorAll(".nav-item[data-view]").forEach(el => el.classList.remove("active"));
    navEl.classList.add("active");
    const view = navEl.dataset.view;
    document.querySelectorAll(".admin-view").forEach(el => {
      el.style.display = el.id === `view-${view}` ? "block" : "none";
    });
    if (VIEW_LOADERS[view]) VIEW_LOADERS[view]();
  });
});

// Dashboard "오늘 일정 / 내일 일정 / 신규예약 / 예약확정" cards — same
// destinations as the sidebar, just delegated to the matching sidebar link's
// own click handler above so the sidebar's active state and view loaders
// stay in sync with a single source of truth instead of duplicating the
// switching logic here.
document.querySelectorAll(".today-stat-card[data-view]").forEach(card => {
  card.addEventListener("click", (e) => {
    e.preventDefault();
    const sidebarLink = document.querySelector(`.nav-item[data-view="${card.dataset.view}"]`);
    if (sidebarLink) sidebarLink.click();
  });
});

// Local YYYY-MM-DD for today (offsetDays=0) or an offset day, matching the
// plain date string format reservations are stored under (data.date).
function localDateStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Load Data from Firestore
// 예약이 들어오는 즉시 화면에 뜨도록 실시간으로 구독한다. 구독은 한 번만
// 걸고, 이후 갱신은 스냅샷이 알아서 밀어준다.
function loadReservations() {
  if (unsubscribeReservations) return;
  tbody.innerHTML = "<tr><td colspan='12' style='text-align:center;'>로딩 중...</td></tr>";
  const q = query(collection(db, "reservations"), orderBy("createdAt", "desc"));
  unsubscribeReservations = onSnapshot(q, renderReservations, (error) => {
    console.error("Error loading reservations: ", error);
    const msg = error.code === 'permission-denied'
      ? `권한 없음 (permission-denied). 관리자 계정으로 로그인했는지 확인하세요.`
      : `오류: ${error.code || error.message}`;
    tbody.innerHTML = `<tr><td colspan='12' style='text-align:center; color: red;'>${msg}</td></tr>`;
  });
}

// ── 레퍼럴 누락 감지 ──
// 손님이 파트너 링크(YEBO·리조트 QR)로 먼저 시도했다가, 다른 브라우저·기기에서 코드 없이
// 결제하면 브라우저 기억(7일)이 넘어가지 않아 코드가 빠진다. 결제완료 예약 중 코드가 없는데
// 7일 안에 같은 이메일(또는 같은 이름)로 코드가 붙은 예약 시도가 있으면 여기 띄운다.
const REF_MISS_WINDOW = 7 * 864e5;
function findMissingReferrals(snap) {
  const all = [];
  snap.forEach((ds) => all.push({ id: ds.id, ...ds.data() }));
  const ms = (d) => (d.createdAt && d.createdAt.toMillis ? d.createdAt.toMillis() : 0);
  const em = (d) => String(d.email || "").trim().toLowerCase();
  const nm = (d) => String(d.name || "").trim().toUpperCase().replace(/\s+/g, " ");
  const withRef = all.filter((d) => d.referralCode && !d.bookedBy && !d.agencyId);
  const out = [];
  for (const d of all) {
    if (d.paymentStatus !== "paid" || d.referralCode || d.refCheckDismissed || d.bookedBy || d.agencyId) continue;
    const at = ms(d);
    const hit = withRef
      .filter((o) => o.id !== d.id && at - ms(o) <= REF_MISS_WINDOW && ms(o) - at <= REF_MISS_WINDOW &&
        ((em(o) && em(o) === em(d)) || (nm(o) && nm(o) === nm(d))))
      .sort((a, b) => Math.abs(at - ms(a)) - Math.abs(at - ms(b)))[0];
    if (hit) out.push({ d, hit });
  }
  return out;
}
function renderRefMissBanner(snap) {
  const box = document.getElementById("ref-miss-banner");
  if (!box) return;
  const list = findMissingReferrals(snap);
  if (!list.length) { box.style.display = "none"; box.innerHTML = ""; return; }
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const day = (d) => (d.createdAt && d.createdAt.toDate ? d.createdAt.toDate().toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" }) : "");
  box.innerHTML = `<div style="font-weight:800;margin-bottom:8px;">⚠️ 레퍼럴 코드가 빠진 것 같은 결제 ${list.length}건</div>` +
    list.map(({ d, hit }) => `
      <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 0;border-top:1px dashed #fdba74;">
        <span><b>${esc(d.name)}</b> · ${esc(d.date)} ${esc(d.tourType)} ${Number(d.people) || ""}명 · ₱${(Number(d.totalPrice) || 0).toLocaleString()}
          — ${day(hit)} <b>${esc(hit.referralCode)}</b> 링크로 먼저 시도함 (${em(hit) === em(d) ? "같은 이메일" : "같은 이름"})</span>
        <button class="action-btn ref-miss-attach" data-id="${esc(d.id)}" data-code="${esc(hit.referralCode)}" data-from="${esc(hit.id)}" style="background:#7e22ce;padding:4px 10px;font-size:.78rem;">${esc(hit.referralCode)} 붙이기</button>
        <button class="action-btn ref-miss-skip" data-id="${esc(d.id)}" style="background:#94a3b8;padding:4px 10px;font-size:.78rem;">아님</button>
      </div>`).join("");
  box.style.display = "";
  function em(x) { return String(x.email || "").trim().toLowerCase(); }
}
document.addEventListener("click", async (e) => {
  const a = e.target.closest(".ref-miss-attach, .ref-miss-skip");
  if (!a) return;
  a.disabled = true;
  try {
    if (a.classList.contains("ref-miss-attach")) {
      await updateDoc(doc(db, "reservations", a.dataset.id), { referralCode: a.dataset.code, refMatchedFrom: a.dataset.from, refAttachedAt: serverTimestamp() });
    } else {
      await updateDoc(doc(db, "reservations", a.dataset.id), { refCheckDismissed: true });
    }
  } catch (err) {
    alert("저장 실패: " + (err.code || err.message));
    a.disabled = false;
  }
});

function renderReservations(querySnapshot) {
  lastReservationSnap = querySnapshot;
  try { renderRefMissBanner(querySnapshot); } catch (err) { console.error("ref-miss", err); }
  publishPartnerReports(querySnapshot);
  try {
    let total = 0;
    let pending = 0;
    let confirmed = 0;
    let todayCount = 0;
    let tomorrowCount = 0;
    const todayStr = localDateStr(0);
    const tomorrowStr = localDateStr(1);
    const recentRows = [];

    tbody.innerHTML = "";

    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const id = docSnap.id;
      if (isAbandonedCardBooking(data)) return;
      reservationsById[id] = data;

      total++;
      if (data.status === "pending") pending++;
      if (data.status === "confirmed") confirmed++;
      if (data.date === todayStr) todayCount++;
      if (data.date === tomorrowStr) tomorrowCount++;

      const tr = document.createElement("tr");
      
      // Format Date
      let createdDate = "N/A";
      if (data.createdAt) {
        const d = data.createdAt.toDate();
        createdDate = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')} ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`;
      }
      
      // Tour Type Mapping
      const tourBadgeHtml = tourTypeBadge(data.tourType) + malumpatiBadge(data);
      let tourName = data.tourType;
      if (tourName === "VF") tourName = "VIP패스트트랙";
      if (tourName === "F") tourName = "패스트트랙";
      if (tourName === "R") tourName = "레귤러 고래상어투어";
      if (tourName === "T") tourName = "고래상어 티켓만";

      // Status Select + quick confirm button for pending
      const quickBtn = data.status === 'pending'
        ? `<button class="action-btn quick-confirm-btn" data-id="${id}" style="background:#16a34a;padding:4px 10px;font-size:0.78rem;margin-top:4px;width:100%;">✅ 확정</button>`
        : '';
      const selectHtml = `
        <div class="badge ${data.status}">
          <select class="status-select" data-id="${id}">
            <option value="pending" ${data.status === "pending" ? "selected" : ""}>대기중</option>
            <option value="confirmed" ${data.status === "confirmed" ? "selected" : ""}>예약확정</option>
            <option value="cancelled" ${data.status === "cancelled" ? "selected" : ""}>취소됨</option>
          </select>
        </div>
        ${quickBtn}
      `;

      tr.innerHTML = `
        <td>
          <div style="font-weight: 600;">${data.date}</div>
          <div style="font-size: 0.8rem; color: var(--admin-text-muted);">신청: ${createdDate}</div>
        </td>
        <td style="font-weight: bold;">${data.name}${vipHotelHtml(data)}</td>
        <td>${tourBadgeHtml}</td>
        <td>
          <div class="badge ${data.paymentStatus === 'paid' ? 'confirmed' : 'pending'}">
            ${data.paymentStatus === 'paid' ? '결제완료' : '미결제'}
          </div>
          ${data.paymentMethod ? `<div style="font-size:0.75rem; color:#10b981; margin-top:4px;">${paymentMethodLabel(data.paymentMethod)}</div>` : ''}
          ${data.balanceDue ? `<div style="font-size:0.75rem; color:var(--admin-warning); margin-top:4px; font-weight:700;">잔금 ${data.balanceDue.toLocaleString()} 현장결제</div>` : ''}
        </td>
        <td>${paxLabel(data)}</td>
        <td>${natLabel(data)}</td>
        <td>
          <div>${data.email}</div>
        </td>
        <td>${data.emergencyContact || "-"}</td>
        <td>${data.referralCode ? `<span style="background:#dbeafe;color:#1d4ed8;padding:2px 7px;border-radius:6px;font-size:0.78rem;font-weight:700;">${data.referralCode}</span>` : "-"}${sourceLine(data.source)}</td>
        <td>${data.meetingTime ? data.meetingTime + " AM" : "-"}</td>
        <td>${selectHtml}</td>
        <td>
          <button class="action-btn action-btn--voucher voucher-btn" data-id="${id}">바우처 보기</button>
          <button class="action-btn delete-btn" data-id="${id}">삭제</button>
        </td>
      `;
      tbody.appendChild(tr);

      if (recentRows.length < 10) {
        const statusLabel = { confirmed:'예약확정', pending:'대기중', cancelled:'취소됨' }[data.status] || data.status;
        recentRows.push(`<tr><td>${data.date}</td><td>${data.name}</td><td>${tourBadgeHtml}</td><td><span class="badge ${data.status}">${statusLabel}</span></td></tr>`);
      }
    });

    if (total === 0) {
      tbody.innerHTML = "<tr><td colspan='12' style='text-align:center;'>예약 내역이 없습니다.</td></tr>";
    }

    statTotal.textContent = total;
    statPending.textContent = pending;
    statConfirmed.textContent = confirmed;

    const dashTotal = document.getElementById("dash-stat-total");
    const dashPending = document.getElementById("dash-stat-pending");
    const dashRecent = document.getElementById("dashboard-recent-tbody");
    if (dashTotal) dashTotal.textContent = total;
    if (dashPending) dashPending.textContent = pending;

    const dashTodayDate = document.getElementById("dash-today-date");
    const dashTodayCount = document.getElementById("dash-today-count");
    const dashTomorrowDate = document.getElementById("dash-tomorrow-date");
    const dashTomorrowCount = document.getElementById("dash-tomorrow-count");
    const dashStatNew = document.getElementById("dash-stat-new");
    const dashStatConfirmed = document.getElementById("dash-stat-confirmed");
    if (dashTodayDate) dashTodayDate.textContent = todayStr;
    if (dashTodayCount) dashTodayCount.textContent = `예약 ${todayCount}건`;
    if (dashTomorrowDate) dashTomorrowDate.textContent = tomorrowStr;
    if (dashTomorrowCount) dashTomorrowCount.textContent = `예약 ${tomorrowCount}건`;
    if (dashStatNew) dashStatNew.textContent = pending;
    if (dashStatConfirmed) dashStatConfirmed.textContent = confirmed;

    if (dashRecent) {
      dashRecent.innerHTML = recentRows.length
        ? recentRows.join("")
        : "<tr><td colspan='4' style='text-align:center;'>예약 내역이 없습니다.</td></tr>";
    }

    // 이번달 매출/예약수
    const thisMonth = localYearMonth();
    let monthRevenue = 0, monthCount = 0;
    querySnapshot.forEach(docSnap => {
      const d = docSnap.data();
      if (d.status === 'confirmed' && d.date && d.date.startsWith(thisMonth)) {
        monthRevenue += d.totalPrice || 0;
        monthCount++;
      }
    });
    const dashMonthRev = document.getElementById("dash-stat-month-revenue");
    const dashMonthCnt = document.getElementById("dash-stat-month-count");
    if (dashMonthRev) dashMonthRev.textContent = `₱${monthRevenue.toLocaleString()}`;
    if (dashMonthCnt) dashMonthCnt.textContent = monthCount;

    // Right panel — donut chart + month label
    updateDonutChart(monthCount, pending, querySnapshot);
    // Activity list
    updateActivityList(querySnapshot);

    // 대기중 빠른처리 테이블
    const pendingTbody = document.getElementById("dash-pending-tbody");
    if (pendingTbody) {
      const pendingRows = [];
      const nowPending = new Set();
      querySnapshot.forEach(docSnap => {
        const d = docSnap.data();
        const id = docSnap.id;
        if (isAbandonedCardBooking(d)) return;
        if (d.status !== 'pending') return;
        nowPending.add(id);
        // 화면을 보고 있는 동안 새로 들어온 건만 표시한다. 첫 렌더에서
        // 기존 건까지 전부 반짝이면 오히려 눈에 안 들어온다.
        const isNew = seenPendingIds !== null && !seenPendingIds.has(id);
        pendingRows.push(`
          <tr class="${isNew ? 'dash-row-new' : ''}">
            <td style="font-weight:600;">${d.date}</td>
            <td style="white-space:nowrap;">${d.meetingTime
              ? `<span style="font-weight:700;">${d.meetingTime}</span>`
              : '<span style="color:var(--admin-text-muted);">-</span>'}</td>
            <td>${d.name}${vipHotelHtml(d)}</td>
            <td>${tourTypeBadge(d.tourType)}${malumpatiBadge(d)}</td>
            <td>${paxLabel(d)}</td>
            <td>₱${(d.totalPrice||0).toLocaleString()}</td>
            <td>${d.paymentStatus==='paid'?'<span style="color:#16a34a;font-weight:600;">결제완료</span>':'<span style="color:#ca8a04;">미결제</span>'}</td>
            <td>${d.referralCode ? `<span style="background:#f3e8ff;color:#7e22ce;font-size:.75rem;font-weight:700;padding:2px 7px;border-radius:4px;">${d.referralCode}</span>` : '<span style="color:var(--admin-text-muted);font-size:.75rem;">-</span>'}</td>
            <td style="white-space:nowrap;">
              <button class="action-btn dash-confirm-btn" data-id="${id}" style="background:#16a34a;padding:5px 12px;font-size:0.8rem;">✅ 확정</button>
              <button class="action-btn dash-cancel-btn" data-id="${id}" style="background:var(--admin-danger);padding:5px 12px;font-size:0.8rem;">✕ 취소</button>
            </td>
          </tr>`);
      });
      pendingTbody.innerHTML = pendingRows.length
        ? pendingRows.join("")
        : "<tr><td colspan='9' style='text-align:center;color:var(--admin-text-muted);'>대기중 예약이 없습니다 👍</td></tr>";

      const arrived = seenPendingIds === null ? 0 : [...nowPending].filter(id => !seenPendingIds.has(id)).length;
      seenPendingIds = nowPending;
      updatePendingBadge(nowPending.size, arrived);

      pendingTbody.querySelectorAll(".dash-confirm-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
          const id = btn.dataset.id;
          btn.disabled = true;
          try {
            await updateDoc(doc(db, "reservations", id), { status: "confirmed" });
            notifyReservationConfirmed(reservationsById[id] || {});
            loadDashboard();
          } catch(e) { alert("오류: " + e.message); btn.disabled = false; }
        });
      });
      pendingTbody.querySelectorAll(".dash-cancel-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
          if (!confirm("이 예약을 취소 처리하시겠습니까?")) return;
          btn.disabled = true;
          try {
            await updateDoc(doc(db, "reservations", btn.dataset.id), { status: "cancelled" });
            loadDashboard();
          } catch(e) { alert("오류: " + e.message); btn.disabled = false; }
        });
      });
    }

    attachEventListeners();

  } catch (error) {
    console.error("예약 목록을 그리지 못했습니다:", error);
  }
}

// ── Tour type badge ───────────────────────────────────────────────────────
function malumpatiBadge(d) {
  return d && d.malumpati ? ' <span style="background:#dcfce7;color:#15803d;font-size:.72rem;font-weight:700;padding:2px 6px;border-radius:4px;white-space:nowrap;">+말룸파티</span>' : "";
}
function tourTypeBadge(type) {
  const MAP = {
    VF: { label: 'VIP FT',    cls: 'tour-vf' },
    F:  { label: 'Fast Track', cls: 'tour-f'  },
    R:  { label: 'Regular',    cls: 'tour-r'  },
    T:  { label: 'Ticket',     cls: 'tour-t'  },
  };
  const t = MAP[type] || { label: type, cls: 'tour-r' };
  return `<span class="tour-badge ${t.cls}">${t.label}</span>`;
}

// ── Right panel: donut chart ──────────────────────────────────────────────
function updateDonutChart(confirmedCount, pendingCount, querySnapshot) {
  const circ = 2 * Math.PI * 46; // ~289
  const thisMonth = localYearMonth();
  let mConfirmed = 0, mPending = 0, mCancelled = 0, mRevenue = 0, mPeople = 0, mFee = 0;
  querySnapshot.forEach(d => {
    const s = d.data();
    if (isAbandonedCardBooking(s)) return;
    if (!s.date || !s.date.startsWith(thisMonth)) return;   // 투어일 기준
    if (s.status === 'confirmed') {
      mConfirmed++;
      mRevenue += Number(s.totalPrice) || 0;
      mPeople += Number(s.people) || 0;
      mFee += mayaCutOf(s);
    }
    else if (s.status === 'pending') mPending++;
    else if (s.status === 'cancelled') mCancelled++;
  });
  const total = mConfirmed + mPending + mCancelled || 1;
  const cLen = (mConfirmed / total) * circ;
  const pLen = (mPending / total) * circ;
  const xLen = (mCancelled / total) * circ;
  const seg = (id, len, offset) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.setAttribute("stroke-dasharray", `${len} ${circ - len}`);
    el.setAttribute("stroke-dashoffset", `${-offset}`);
  };
  seg("donut-seg-confirmed", cLen, 0);
  seg("donut-seg-pending", pLen, cLen);
  seg("donut-seg-cancelled", xLen, cLen + pLen);

  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set("donut-revenue", fmtPeso2(mRevenue));
  set("panel-month-label", thisMonth);
  set("month-cnt-confirmed", `${mConfirmed}건 · ${mPeople}명`);
  set("month-cnt-pending", `${mPending}건`);
  set("month-cnt-cancelled", `${mCancelled}건`);
  set("month-maya-fee", `− ${fmtPeso2(mFee)}`);
  set("month-net-received", fmtPeso2(round2(mRevenue - mFee)));
}

function updateActivityList(querySnapshot) {
  const list = document.getElementById("dash-activity-list");
  if (!list) return;
  const TOUR_CLS = { VF:'vf', F:'f', R:'r', T:'t' };
  const rows = [];
  querySnapshot.forEach(d => {
    const data = d.data();
    if (isAbandonedCardBooking(data)) return;
    rows.push({ id: d.id, ...data });
  });
  const recent = rows.filter(r => r.status !== 'cancelled').slice(0, 8);
  if (!recent.length) { list.innerHTML = '<div style="text-align:center;color:var(--admin-text-muted);font-size:.8rem;padding:12px 0;">예약 없음</div>'; return; }
  list.innerHTML = recent.map(r => {
    const cls = TOUR_CLS[r.tourType] || 'r';
    const statusCls = { confirmed:'confirmed', pending:'pending', cancelled:'cancelled' }[r.status] || 'pending';
    return `
    <div class="activity-item">
      <div class="ac-icon ac-tour--${cls}">${r.tourType || '?'}</div>
      <div class="ac-info">
        <div class="ac-name">${r.name || '-'}</div>
        <div class="ac-meta">${r.date || '-'} <span class="badge ${statusCls}" style="font-size:.65rem;padding:2px 6px;">${{ confirmed:'확정', pending:'대기', cancelled:'취소' }[r.status] || r.status}</span></div>
      </div>
      <div class="ac-amount">₱${(r.totalPrice||0).toLocaleString()}</div>
    </div>`;
  }).join('');
}

// Voucher Preview — mirrors the layout of the actual voucher email
// (Code.gs), rendered from the reservation data already in Firestore.
const VOUCHER_TOURS = {
  VF: { color: '#a855f7', name: 'VIP Fast Track' },
  F: { color: '#f97316', name: 'Fast Track' },
  R: { color: '#3b82f6', name: 'Regular Tour' },
  T: { color: '#10b981', name: 'Ticket Only' }
};

function fmtVoucherMoney(amount, currency) {
  const n = Number(amount) || 0;
  return `${currency || 'PHP'} ${n.toLocaleString('en-US')}`;
}

function paymentMethodLabel(method) {
  return method === 'cash_office' ? '보라카이션 오피스페이' : method;
}

function buildVoucherPreviewHtml(data) {
  const tour = VOUCHER_TOURS[data.tourType] || VOUCHER_TOURS.F;
  const isPaid = data.paymentStatus === 'paid';

  const confirmBox = isPaid
    ? `<div style="margin-top:20px;padding:14px 16px;background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;font-size:13px;color:#166534;font-weight:700;">✓ 결제 완료 (${paymentMethodLabel(data.paymentMethod) || '-'})</div>`
    : `<div style="margin-top:20px;padding:14px 16px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:13px;color:#92400e;font-weight:700;">현장결제 예정 (${paymentMethodLabel(data.paymentMethod) || '현장결제'})</div>`;

  const meetingBlock = data.meetingTime
    ? `<div style="margin-top:20px;padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;">미팅 시간</div>
        <div style="font-size:15px;font-weight:700;color:#0f172a;">${data.meetingTime} AM</div>
      </div>`
    : '';

  return `
    <table cellpadding="0" cellspacing="0" role="presentation" style="width:100%;max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(15,23,42,0.12);font-family:'Helvetica Neue',Arial,sans-serif;">
      <tr><td>
        <div style="padding:24px 28px;background:${tour.color};">
          <table role="presentation" style="width:100%;"><tr>
            <td style="color:#ffffff;font-size:18px;font-weight:800;letter-spacing:0.5px;">BORACAY WHALE SHARK</td>
            <td style="text-align:right;color:rgba(255,255,255,0.85);font-size:12px;font-weight:700;letter-spacing:1px;">E-VOUCHER</td>
          </tr></table>
        </div>
      </td></tr>
      <tr><td style="padding:28px;">
        <div style="font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px;">투어</div>
        <div style="font-size:22px;font-weight:800;color:#0f172a;margin-bottom:20px;">${tour.name}</div>
        <table style="width:100%;border-top:1px dashed #cbd5e1;border-bottom:1px dashed #cbd5e1;border-collapse:collapse;" cellpadding="0" cellspacing="0" role="presentation">
          <tr>
            <td style="width:50%;padding:12px 0;vertical-align:top;">
              <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;">예약자</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;">${data.name || '-'}</div>
            </td>
            <td style="width:50%;padding:12px 0;vertical-align:top;">
              <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;">이메일</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;">${data.email || '-'}</div>
            </td>
          </tr>
          <tr>
            <td style="width:50%;padding:12px 0;vertical-align:top;">
              <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;">투어일</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;">${data.date || '-'}</div>
            </td>
            <td style="width:50%;padding:12px 0;vertical-align:top;">
              <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;">인원</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;">${data.people || '-'}${data.children ? ` (소인 ${data.children})` : ''}</div>
            </td>
          </tr>
          <tr>
            <td style="width:50%;padding:12px 0;vertical-align:top;">
              <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;">픽업 장소</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;">${data.pickup || '-'}</div>${data.tourType === 'VF' && data.resort ? `<div style="font-size:13px;color:#7e22ce;margin-top:4px;">🏨 ${String(data.resort).replace(/[&<>"]/g, '')}</div>` : ''}
            </td>
            <td style="width:50%;padding:12px 0;vertical-align:top;">
              <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:0.5px;">총 금액</div>
              <div style="font-size:15px;font-weight:700;color:#0f172a;">${fmtVoucherMoney(data.totalPrice, data.currency)}</div>
            </td>
          </tr>
        </table>
        ${meetingBlock}
        ${confirmBox}
      </td></tr>
      <tr><td style="padding:18px 28px;text-align:center;">
        <p style="margin:0;font-size:11px;color:#94a3b8;">Boracay Whale Shark &middot; Libertad, Antique, Philippines</p>
      </td></tr>
    </table>
  `;
}

function openVoucherPreview(id) {
  const data = reservationsById[id];
  if (!data) return;
  voucherModalBody.innerHTML = buildVoucherPreviewHtml(data);
  voucherModal.classList.add("open");
}

function closeVoucherPreview() {
  voucherModal.classList.remove("open");
}

voucherModalClose.addEventListener("click", closeVoucherPreview);
voucherModal.querySelector(".voucher-modal-backdrop").addEventListener("click", closeVoucherPreview);

// Action Event Listeners
function attachEventListeners() {
  // Quick confirm button (reservations view)
  document.querySelectorAll(".quick-confirm-btn").forEach(btn => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.id;
      btn.disabled = true; btn.textContent = "처리중...";
      try {
        await updateDoc(doc(db, "reservations", id), { status: "confirmed" });
        notifyReservationConfirmed(reservationsById[id] || {});
        loadReservations();
      } catch(e) { alert("오류: " + e.message); btn.disabled = false; btn.textContent = "✅ 확정"; }
    });
  });

  // Voucher preview
  document.querySelectorAll(".voucher-btn").forEach(btn => {
    btn.addEventListener("click", (e) => {
      openVoucherPreview(e.target.getAttribute("data-id"));
    });
  });

  // Status Change
  const selects = document.querySelectorAll(".status-select");
  selects.forEach(select => {
    select.addEventListener("change", async (e) => {
      const id = e.target.getAttribute("data-id");
      const newStatus = e.target.value;
      const badgeDiv = e.target.parentElement;
      
      // Update badge class visually immediately
      badgeDiv.className = `badge ${newStatus}`;

      try {
        await updateDoc(doc(db, "reservations", id), {
          status: newStatus
        });
        if (newStatus === "confirmed") {
          notifyReservationConfirmed(reservationsById[id] || {});
        }
        // Update stats
        loadReservations();
      } catch (err) {
        console.error("Error updating status: ", err);
        alert("상태 업데이트에 실패했습니다.");
      }
    });
  });

  // Delete
  const deleteBtns = document.querySelectorAll(".delete-btn");
  deleteBtns.forEach(btn => {
    btn.addEventListener("click", async (e) => {
      if (confirm("정말로 이 예약을 삭제하시겠습니까? 복구할 수 없습니다.")) {
        const id = e.target.getAttribute("data-id");
        try {
          await deleteDoc(doc(db, "reservations", id));
          loadReservations();
        } catch (err) {
          console.error("Error deleting reservation: ", err);
          alert("삭제에 실패했습니다.");
        }
      }
    });
  });
}

// =====================================================================
// 에이전시 관리 (B2B) — Cloud Functions 없이, 관리자 브라우저 세션에서
// 직접 처리합니다. 새 에이전시 계정 생성은 "보조 Firebase 앱 인스턴스"를
// 써서 관리자 자신의 로그인 세션이 끊기지 않게 합니다 — 기본 auth 객체로
// createUserWithEmailAndPassword를 호출하면 그 즉시 새로 만든 계정으로
// 로그인되어버려 관리자가 로그아웃되기 때문입니다.
// =====================================================================
function fmtPeso(amount) {
  return `₱${(Number(amount) || 0).toLocaleString('en-US')}`;
}

async function loadAgencies() {
  const tbody = document.getElementById("agency-tbody");
  tbody.innerHTML = "<tr><td colspan='5' style='text-align:center;'>로딩 중...</td></tr>";
  try {
    const [agenciesSnap, reservationsSnap] = await Promise.all([
      getDocs(collection(db, "agencies")),
      getDocs(query(collection(db, "reservations"), orderBy("createdAt", "desc")))
    ]);

    // agencyId -> 정산 필요(depositApplied === false) 건수
    const pendingSettlement = {};
    reservationsSnap.forEach(docSnap => {
      const d = docSnap.data();
      if (d.bookedBy === "agency" && d.depositApplied === false) {
        pendingSettlement[d.agencyId] = (pendingSettlement[d.agencyId] || 0) + 1;
      }
    });

    let totalBalance = 0;
    let totalPending = 0;
    const rows = [];
    agenciesSnap.forEach(docSnap => {
      const a = docSnap.data();
      const uid = docSnap.id;
      const pending = pendingSettlement[uid] || 0;
      totalBalance += a.depositBalance || 0;
      totalPending += pending;
      rows.push(`
        <tr>
          <td style="font-weight:600;">${a.name}</td>
          <td>${a.email}</td>
          <td>${fmtPeso(a.depositBalance)}</td>
          <td>${pending > 0 ? `<span class="badge cancelled">${pending}건</span>` : '-'}</td>
          <td>
            <button class="action-btn topup-btn" data-uid="${uid}" data-name="${a.name}">입금 반영</button>
            <button class="action-btn deduct-btn" data-uid="${uid}" data-name="${a.name}" data-balance="${a.depositBalance || 0}" style="background: var(--admin-danger);">차감</button>
            <button class="action-btn resend-btn" data-email="${a.email}" data-name="${a.name}">비밀번호 재설정 메일</button>
            <button class="action-btn delete-agency-btn" data-uid="${uid}" data-name="${a.name}" style="background: var(--admin-danger);">삭제</button>
          </td>
        </tr>
      `);
    });

    tbody.innerHTML = rows.length
      ? rows.join("")
      : "<tr><td colspan='5' style='text-align:center;'>등록된 에이전시가 없습니다.</td></tr>";

    document.getElementById("agency-stat-count").textContent = agenciesSnap.size;
    document.getElementById("agency-stat-balance").textContent = fmtPeso(totalBalance);
    document.getElementById("agency-stat-pending").textContent = totalPending;

    const dashAgencies = document.getElementById("dash-stat-agencies");
    const dashBalance = document.getElementById("dash-stat-balance");
    const dashSettlement = document.getElementById("dash-stat-settlement");
    if (dashAgencies) dashAgencies.textContent = agenciesSnap.size;
    if (dashBalance) dashBalance.textContent = fmtPeso(totalBalance);
    if (dashSettlement) dashSettlement.textContent = totalPending;

    document.querySelectorAll(".topup-btn").forEach(btn => {
      btn.addEventListener("click", () => handleTopup(btn.dataset.uid, btn.dataset.name));
    });
    document.querySelectorAll(".deduct-btn").forEach(btn => {
      btn.addEventListener("click", () => handleDeduct(btn.dataset.uid, btn.dataset.name, Number(btn.dataset.balance)));
    });
    document.querySelectorAll(".resend-btn").forEach(btn => {
      btn.addEventListener("click", () => handleResendPasswordReset(btn.dataset.email, btn.dataset.name));
    });
    document.querySelectorAll(".delete-agency-btn").forEach(btn => {
      btn.addEventListener("click", () => handleDeleteAgency(btn.dataset.uid, btn.dataset.name));
    });
  } catch (err) {
    console.error("Error loading agencies:", err);
    tbody.innerHTML = "<tr><td colspan='5' style='text-align:center; color:red;'>불러오는 중 오류가 발생했습니다.</td></tr>";
  }
}

async function handleTopup(uid, name) {
  const input = prompt(`${name} 에 반영할 입금액을 입력하세요 (PHP):`);
  if (input === null) return;
  const amount = Number(input);
  if (!Number.isFinite(amount) || amount <= 0) {
    alert("올바른 금액을 입력해주세요.");
    return;
  }
  try {
    await updateDoc(doc(db, "agencies", uid), { depositBalance: increment(amount) });
    await addDoc(collection(db, "agencyTransactions"), {
      agencyId: uid,
      type: "topup",
      amount,
      note: "관리자 입금 반영",
      createdAt: serverTimestamp(),
      createdBy: auth.currentUser.uid
    });
    loadAgencies();
  } catch (err) {
    console.error("Error recording top-up:", err);
    alert("입금 반영에 실패했습니다.");
  }
}

async function handleDeduct(uid, name, currentBalance) {
  const input = prompt(`${name} 에서 차감할 금액을 입력하세요 (PHP)\n현재 잔액: ${fmtPeso(currentBalance)}`);
  if (input === null) return;
  const amount = Number(input);
  if (!Number.isFinite(amount) || amount <= 0) {
    alert("올바른 금액을 입력해주세요.");
    return;
  }
  if (amount > currentBalance) {
    alert(`차감액이 현재 잔액(${fmtPeso(currentBalance)})보다 많습니다.`);
    return;
  }
  const note = prompt("차감 사유를 입력하세요 (예: 정산 오류 조정):", "관리자 차감") || "관리자 차감";
  try {
    await updateDoc(doc(db, "agencies", uid), { depositBalance: increment(-amount) });
    await addDoc(collection(db, "agencyTransactions"), {
      agencyId: uid,
      type: "deduction",
      amount: -amount,
      note,
      createdAt: serverTimestamp(),
      createdBy: auth.currentUser.uid
    });
    loadAgencies();
  } catch (err) {
    console.error("Error recording deduction:", err);
    alert("차감 처리에 실패했습니다.");
  }
}

// 에이전시가 비밀번호를 잊었거나 최초 설정 메일을 못 받았을 때, 계정을 다시
// 만들지 않고 재설정 메일만 다시 보냅니다 (재가입은 "이미 사용 중인
// 이메일" 오류로 막혀 있으므로 이 방법이 유일한 자가 복구 경로입니다).
async function handleResendPasswordReset(email, name) {
  if (!confirm(`${name} (${email}) 에게 비밀번호 재설정 메일을 다시 보낼까요?`)) return;
  try {
    await sendPasswordResetEmail(auth, email);
    alert(`${email} 로 비밀번호 재설정 메일을 보냈습니다.`);
  } catch (err) {
    console.error("Error sending password reset email:", err);
    alert("메일 발송에 실패했습니다.");
  }
}

// Firestore의 agencies 문서만 지웁니다 — 브라우저 SDK로는 다른 사용자의
// Firebase Auth 계정 자체를 지울 수 없습니다(Admin SDK/Cloud Function이
// 필요한데 이 프로젝트는 쓰지 않음). 문서를 지우면 agency-portal.js가
// 로그인 시 "에이전시로 등록되지 않음" 처리를 하므로 앱 상으로는 완전히
// 접근이 막히지만, Firebase Authentication 사용자 목록에는 이메일이 계속
// 남아있을 수 있습니다 — 완전히 지우려면 Firebase 콘솔에서 별도 삭제가
// 필요합니다.
async function handleDeleteAgency(uid, name) {
  if (!confirm(`정말 "${name}" 에이전시를 삭제할까요?\n예치금 잔액과 정산 이력이 모두 사라지며 되돌릴 수 없습니다.`)) return;
  try {
    await deleteDoc(doc(db, "agencies", uid));
    alert(`"${name}" 에이전시를 삭제했습니다.`);
    loadAgencies();
  } catch (err) {
    console.error("Error deleting agency:", err);
    alert("삭제에 실패했습니다.");
  }
}

// 헷갈리기 쉬운 문자(0/O, 1/l/I 등)를 뺀 문자셋으로, 관리자가 전화/카카오로
// 직접 불러주거나 타이핑해도 헷갈리지 않을 정도의 임시 비밀번호를 만듭니다.
function randomReadablePassword() {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => chars[b % chars.length]).join("");
}

document.getElementById("agency-password-generate").addEventListener("click", () => {
  document.getElementById("agency-password-input").value = randomReadablePassword();
});

// 이메일 발송(sendPasswordResetEmail)이 안정적으로 도착하지 않아, 관리자가
// 직접 초기 비밀번호를 정해서 계정을 만들고 화면에 그대로 보여줍니다 —
// 관리자가 호텔 측에 전화/카카오 등으로 직접 전달하는 방식입니다.
document.getElementById("agency-create-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = document.getElementById("agency-name-input").value.trim();
  const email = document.getElementById("agency-email-input").value.trim();
  const password = document.getElementById("agency-password-input").value;
  const msgEl = document.getElementById("agency-create-message");
  msgEl.textContent = "";

  // 보조 앱 인스턴스 — 매번 새로 만들고 끝나면 정리합니다 (관리자 세션 보호).
  const secondaryApp = initializeApp(firebaseConfig, `AgencyCreate-${Date.now()}`);
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const uid = cred.user.uid;
    await signOut(secondaryAuth);

    await setDoc(doc(db, "agencies", uid), {
      name,
      email,
      depositBalance: 0,
      active: true,
      createdAt: serverTimestamp()
    });

    msgEl.style.color = "var(--admin-success)";
    msgEl.innerHTML = `등록 완료 — 이메일: <strong>${email}</strong> / 비밀번호: <strong>${password}</strong> (호텔 측에 직접 전달해주세요)`;
    e.target.reset();
    loadAgencies();
  } catch (err) {
    console.error("Error creating agency:", err);
    msgEl.style.color = "var(--admin-danger)";
    msgEl.textContent = err.code === "auth/email-already-in-use"
      ? "이미 사용 중인 이메일입니다."
      : err.code === "auth/weak-password"
      ? "비밀번호는 6자 이상이어야 합니다."
      : "등록에 실패했습니다.";
  }
});


// =====================================================================
// 입금 신청 승인/거절 — 파트너(에이전시)가 agency-portal.html에서 신청하면
// 여기서 확인하고 승인 시 잔액에 반영합니다.
// =====================================================================
async function loadDepositRequests() {
  const tbody = document.getElementById("deposit-request-tbody");
  tbody.innerHTML = "<tr><td colspan='5' style='text-align:center;'>로딩 중...</td></tr>";
  try {
    const snap = await getDocs(query(collection(db, "depositRequests"), orderBy("requestedAt", "desc")));
    const rows = [];
    snap.forEach(docSnap => {
      const r = docSnap.data();
      if (r.status !== "pending") return;
      const requestedDate = r.requestedAt ? r.requestedAt.toDate().toLocaleDateString("ko-KR") : "-";
      rows.push(`
        <tr>
          <td>${requestedDate}</td>
          <td style="font-weight:600;">${r.agencyName || r.agencyId}</td>
          <td>${fmtPeso(r.amount)}</td>
          <td>${r.note || "-"}</td>
          <td>
            <button class="action-btn" style="background: var(--admin-success);" data-action="approve" data-id="${docSnap.id}" data-uid="${r.agencyId}" data-amount="${r.amount}">승인</button>
            <button class="action-btn delete-btn" data-action="reject" data-id="${docSnap.id}">거절</button>
          </td>
        </tr>
      `);
    });
    tbody.innerHTML = rows.length
      ? rows.join("")
      : "<tr><td colspan='5' style='text-align:center;'>대기 중인 신청이 없습니다.</td></tr>";

    tbody.querySelectorAll("button[data-action='approve']").forEach(btn => {
      btn.addEventListener("click", () => handleDepositRequest(btn.dataset.id, btn.dataset.uid, Number(btn.dataset.amount), "approved"));
    });
    tbody.querySelectorAll("button[data-action='reject']").forEach(btn => {
      btn.addEventListener("click", () => handleDepositRequest(btn.dataset.id, null, 0, "rejected"));
    });
  } catch (err) {
    console.error("Error loading deposit requests:", err);
    tbody.innerHTML = "<tr><td colspan='5' style='text-align:center; color:red;'>불러오는 중 오류가 발생했습니다.</td></tr>";
  }
}

async function handleDepositRequest(requestId, agencyUid, amount, decision) {
  if (decision === "approved" && !confirm(`${fmtPeso(amount)} 입금을 승인하고 잔액에 반영할까요?`)) return;
  if (decision === "rejected" && !confirm("이 입금 신청을 거절할까요?")) return;
  try {
    if (decision === "approved") {
      await updateDoc(doc(db, "agencies", agencyUid), { depositBalance: increment(amount) });
      await addDoc(collection(db, "agencyTransactions"), {
        agencyId: agencyUid,
        type: "topup",
        amount,
        note: "관리자 입금 승인",
        createdAt: serverTimestamp(),
        createdBy: auth.currentUser.uid
      });
    }
    await updateDoc(doc(db, "depositRequests", requestId), {
      status: decision,
      resolvedAt: serverTimestamp(),
      resolvedBy: auth.currentUser.uid
    });
    loadDepositRequests();
    loadAgencies();
  } catch (err) {
    console.error("Error resolving deposit request:", err);
    alert("처리에 실패했습니다.");
  }
}

// =====================================================================
// Dashboard — 예약/에이전시 데이터는 이미 loadReservations()/loadAgencies()가
// 불러오면서 dash-stat-* 요소도 같이 채웁니다. 여기서는 그 두 개를 한 번에
// 트리거만 합니다.
// =====================================================================
function loadDashboard() {
  loadReservations();
  loadAgencies();
  loadWhaleNotice();
}

// =====================================================================
// 오늘 고래상어 안내 팝업 — settings/whalesharkToday 문서 하나를 덮어쓴다.
// 홈페이지(js/whaleshark-notice.js)는 date가 오늘(마닐라)이고 active일 때만 띄운다.
// =====================================================================
const WSN_REF = () => doc(db, "settings", "whalesharkToday");
const WSN_COND = [["", "-"], ["excellent", "매우 좋음"], ["good", "좋음"], ["normal", "보통"], ["bad", "나쁨"], ["verybad", "매우 나쁨"]];
const WSN_STATUS = { searching: "🔍 탐색중", sighted: "🐋 출현", closed: "⛔ 운영 중단" };
const wsnEl = (id) => document.getElementById(id);
const escapeHtml = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const wsnToday = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);

function wsnCondCode(txt) {
  const t = String(txt || "").replace(/\s/g, "");
  if (!t) return "";
  if (/매우(좋|양호)/.test(t)) return "excellent";
  if (/매우(나쁨|나쁘|안좋)/.test(t)) return "verybad";
  if (/(나쁨|나쁘|안좋|높음|강함)/.test(t)) return "bad";
  if (/보통/.test(t)) return "normal";
  if (/(좋|양호)/.test(t)) return "good";
  return "";
}

function wsnParse(text) {
  const out = {};
  const m = text.match(/(\d+)\s*마리/);
  if (m) { out.status = "sighted"; out.count = parseInt(m[1], 10); }
  else if (/(결항|운항\s*중단|운영\s*중단|투어\s*취소|미운영|휴무)/.test(text)) out.status = "closed";
  else if (/탐색/.test(text)) out.status = "searching";
  const pick = (re) => { const x = text.match(re); return x ? wsnCondCode(x[1]) : undefined; };
  const w = pick(/파도\s*[:：]\s*([^\n]+)/); if (w !== undefined) out.waves = w;
  const wi = pick(/바람\s*[:：]\s*([^\n]+)/); if (wi !== undefined) out.wind = wi;
  const v = pick(/시야\s*[:：]\s*([^\n]+)/); if (v !== undefined) out.vis = v;
  const n = text.match(/특이사항\s*[:：]\s*([^\n]*)/);
  if (n) out.note = n[1].trim();
  return out;
}

function wsnRenderCurrent(d) {
  const box = wsnEl("wsn-current");
  if (!box) return;
  const live = d && d.active && d.date === wsnToday();
  wsnEl("wsn-off").style.display = d && d.active ? "" : "none";
  if (!d || !d.date) { box.innerHTML = '<span class="off">● 등록된 안내 없음</span>'; return; }
  const cond = (k) => (WSN_COND.find(c => c[0] === d[k]) || [, "-"])[1];
  const st = d.status === "sighted" ? `🐋 출현 ${d.count || 0}마리` : (WSN_STATUS[d.status] || "-");
  box.innerHTML =
    `${live ? '<span class="on">● 홈페이지에 표시 중</span>' : `<span class="off">● 표시 안 됨${d.active ? " (오늘 날짜 아님)" : " (꺼짐)"}</span>`}<br>` +
    `<b>${escapeHtml(d.date)}</b> · <b>${escapeHtml(st)}</b><br>파도 ${cond("waves")} · 바람 ${cond("wind")} · 시야 ${cond("vis")}` +
    (d.note ? `<br>특이사항: ${escapeHtml(d.note)}` : "");
}

let wsnData = null;
async function loadWhaleNotice() {
  try {
    const snap = await getDoc(WSN_REF());
    wsnData = snap.exists() ? snap.data() : null;
  } catch (e) { console.warn("whale notice", e); }
  wsnRenderCurrent(wsnData);
}

let wsnTab = "search";
const wsnCondLabel = (c) => (WSN_COND.find(x => x[0] === c) || [, "-"])[1];

function wsnBuild() {
  const p = wsnParse(wsnEl("wsn-paste").value);
  const today = wsnToday();
  const base = wsnData && wsnData.date === today ? wsnData : {};
  if (wsnTab === "search") {
    return { ok: !!wsnEl("wsn-paste").value.trim(), d: {
      date: today, status: p.status === "closed" ? "closed" : "searching", count: 0,
      waves: p.waves || "", wind: p.wind || "", vis: p.vis || "",
      note: p.note && !/^(추후|없음)/.test(p.note) ? p.note : "", active: true } };
  }
  if (!p.count) return { ok: false, err: "마리 수를 못 찾았어요 (예: 총 3마리)" };
  return { ok: true, d: {
    date: today, status: "sighted", count: p.count,
    waves: base.waves || "", wind: base.wind || "", vis: base.vis || "",
    note: base.note && !/탐색/.test(base.note) ? base.note : "", active: true } };
}

function wsnShowPreview() {
  const box = wsnEl("wsn-preview");
  if (!wsnEl("wsn-paste").value.trim()) { box.textContent = ""; box.className = "wsn-preview"; return; }
  const r = wsnBuild();
  if (!r.ok) { box.textContent = "⚠️ " + (r.err || ""); box.className = "wsn-preview err"; return; }
  const d = r.d;
  const st = d.status === "sighted" ? `🐋 출현 ${d.count}마리` : WSN_STATUS[d.status];
  box.className = "wsn-preview";
  box.textContent = `인식됨 → ${d.date} · ${st} · 파도 ${wsnCondLabel(d.waves)} · 바람 ${wsnCondLabel(d.wind)} · 시야 ${wsnCondLabel(d.vis)}`;
}

(function bindWhaleNotice() {
  if (!wsnEl("wsn-save")) return;
  document.querySelectorAll(".wsn-tab").forEach(t => t.addEventListener("click", () => {
    wsnTab = t.dataset.tab;
    document.querySelectorAll(".wsn-tab").forEach(x => x.classList.toggle("active", x === t));
    wsnEl("wsn-paste").value = "";
    wsnEl("wsn-paste").placeholder = wsnTab === "search" ? "아침에 온 탐색 안내문을 그대로 붙여넣으세요" : "출현 안내문을 그대로 붙여넣으세요";
    wsnEl("wsn-save").textContent = wsnTab === "search" ? "탐색 안내 등록" : "출현 안내 등록";
    wsnShowPreview();
  }));
  wsnEl("wsn-paste").addEventListener("input", wsnShowPreview);
  const modal = wsnEl("wsn-modal");
  wsnEl("wsn-launch").addEventListener("click", () => { modal.style.display = "flex"; loadWhaleNotice(); wsnEl("wsn-paste").focus(); });
  const hideModal = () => { modal.style.display = "none"; };
  wsnEl("wsn-x").addEventListener("click", hideModal);
  modal.addEventListener("click", (e) => { if (e.target === modal) hideModal(); });
  wsnEl("wsn-save").addEventListener("click", async () => {
    const r = wsnBuild();
    if (!r.ok) { alert(r.err || "안내문을 붙여넣어 주세요."); return; }
    const btn = wsnEl("wsn-save");
    btn.disabled = true;
    try {
      await setDoc(WSN_REF(), { ...r.d, updatedAt: serverTimestamp() });
      wsnData = r.d;
      wsnRenderCurrent(r.d);
      wsnEl("wsn-paste").value = "";
      wsnShowPreview();
    } catch (e) { alert("저장 실패: " + e.message); }
    btn.disabled = false;
  });
  wsnEl("wsn-off").addEventListener("click", async () => {
    if (!confirm("홈페이지 팝업을 끌까요?")) return;
    try {
      await updateDoc(WSN_REF(), { active: false, updatedAt: serverTimestamp() });
      wsnData = { ...wsnData, active: false };
      wsnRenderCurrent(wsnData);
    } catch (e) { alert("실패: " + e.message); }
  });
})();

// =====================================================================
// Settlement — (1) 에이전시 예약인데 잔액 차감이 안 끝난 것(depositApplied
// === false, 네트워크 끊김 등으로 2단계 트랜잭션이 중간에 멈춘 경우),
// (2) Cash @ Office로 예약해서 아직 현금을 못 받은 것(status === 'pending').
// =====================================================================
const TOUR_NAMES_FOR_SETTLEMENT = { VF: "VIP패스트트랙", F: "패스트트랙", R: "레귤러", T: "티켓", H: "호핑투어", L: "랜드투어" };

let settleMonth = null;
// 결제 시각은 따로 저장하지 않는다 — Maya 결제는 예약 생성 직후 바로 진행되므로 예약 생성 시각을 쓴다
function fmtPaidAt(ts) {
  if (!ts || !ts.seconds) return "-";
  const d = new Date(ts.seconds * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
async function loadSettlement() {
  const tbody = document.getElementById("settle-tbody");
  const cards = document.getElementById("settle-cards");
  const sel = document.getElementById("settle-month");
  tbody.innerHTML = "<tr><td colspan='11' style='text-align:center;'>로딩 중...</td></tr>";
  try {
    const snap = await getDocs(collection(db, "reservations"));
    const paid = [];
    snap.forEach(docSnap => {
      const d = docSnap.data();
      if (isMayaPaid(d) && d.date) paid.push({ id: docSnap.id, ...d });
    });

    const months = [...new Set(paid.map(r => r.date.slice(0, 7)))].sort().reverse();
    const cur = localYearMonth();
    if (!months.includes(cur)) months.unshift(cur);
    if (!settleMonth || !months.includes(settleMonth)) settleMonth = cur;
    sel.innerHTML = months.map(m => `<option value="${m}"${m === settleMonth ? " selected" : ""}>${m.replace("-", "년 ")}월</option>`).join("");
    sel.onchange = () => { settleMonth = sel.value; loadSettlement(); };

    const rows = paid.filter(r => r.date.startsWith(settleMonth)).sort((a, b) => a.date.localeCompare(b.date));
    const live = rows.filter(r => r.status !== "cancelled");
    const sum = (arr, f) => round2(arr.reduce((s, r) => s + f(r), 0));
    const gross = sum(live, r => Number(r.totalPrice) || 0);
    const fee = sum(live, mayaCutOf);
    const received = round2(gross - fee);
    const partnerPay = sum(live, r => PAYOUT_PARTNERS.includes(r.referralCode) ? partnerPayoutOf(r) : 0);
    const people = live.reduce((s, r) => s + (Number(r.people) || 0), 0);

    cards.innerHTML = `
      <div><div class="k">결제 건수</div><div class="v">${live.length}건 · ${people}명</div></div>
      <div><div class="k">결제 총액</div><div class="v">${fmtPeso2(gross)}</div></div>
      <div class="fee"><div class="k">Maya 수수료 + 원천세</div><div class="v">− ${fmtPeso2(fee)}</div></div>
      <div class="hl"><div class="k">실수령 (정산완료)</div><div class="v">${fmtPeso2(received)}</div></div>
      <div class="pay"><div class="k">파트너 정산금</div><div class="v">${fmtPeso2(partnerPay)}</div></div>
      <div><div class="k">파트너 지급 후</div><div class="v">${fmtPeso2(round2(received - partnerPay))}</div></div>`;

    tbody.innerHTML = rows.length ? rows.map(r => {
      const cancelled = r.status === "cancelled";
      const f = mayaCutOf(r);
      const isNetPartner = PAYOUT_PARTNERS.includes(r.referralCode);
      const payout = isNetPartner ? partnerPayoutOf(r) : 0;
      return `
        <tr style="${cancelled ? "opacity:.5;" : ""}">
          <td style="font-weight:600;">${r.date}</td>
          <td style="white-space:nowrap;color:var(--admin-text-muted);">${fmtPaidAt(r.createdAt)}</td>
          <td>${r.name || "-"}</td>
          <td>${tourTypeBadge(r.tourType)}${malumpatiBadge(r)}</td>
          <td>${paxLabel(r)}</td>
          <td>${r.referralCode ? `<span style="background:#f3e8ff;color:#7e22ce;font-size:.75rem;font-weight:700;padding:2px 7px;border-radius:4px;">${r.referralCode}</span>` : "-"}</td>
          <td>${fmtPeso2(r.totalPrice)}</td>
          <td style="color:#be123c;">− ${fmtPeso2(f)}</td>
          <td style="font-weight:700;color:#16a34a;">${fmtPeso2(round2((Number(r.totalPrice) || 0) - f))}</td>
          <td style="color:#7e22ce;font-weight:600;" title="${isNetPartner ? payoutBasis(r) : ""}">${isNetPartner && !cancelled ? (r.status === "confirmed" ? fmtPeso2(payout) : "확정 후") : "-"}</td>
          <td>${cancelled ? '<span class="badge cancelled">취소 · 환불확인</span>' : `<span class="badge ${r.status === "confirmed" ? "confirmed" : "pending"}">${STATUS_LABELS[r.status] || r.status}</span>`}</td>
        </tr>`;
    }).join("") : "<tr><td colspan='11' style='text-align:center;color:var(--admin-text-muted);'>이 달 Maya 결제 건이 없습니다.</td></tr>";
  } catch (err) {
    console.error("Error loading settlement data:", err);
    tbody.innerHTML = "<tr><td colspan='11' style='text-align:center; color:red;'>불러오는 중 오류가 발생했습니다.</td></tr>";
  }
}

// ===== REFERRAL CODE MANAGEMENT =====
const BASE_URL = "https://boracaywhaleshark.com/reservation";
const TOUR_LABELS = { VF: "VIP 패스트트랙", F: "패스트트랙", R: "레귤러", T: "티켓만" };
const STATUS_LABELS = { confirmed: "예약확정", pending: "대기중", cancelled: "취소됨" };

let _refDateFrom = null;
let _refDateTo = null;

async function loadReferralCodes() {
  const container = document.getElementById("referral-cards");
  container.innerHTML = `<div style="text-align:center;padding:40px;color:var(--admin-text-muted);">로딩 중...</div>`;
  try {
    const [codesSnap, resSnap] = await Promise.all([
      getDocs(query(collection(db, "referralCodes"), orderBy("createdAt", "desc"))),
      getDocs(query(collection(db, "reservations"), orderBy("createdAt", "desc"))),
    ]);

    if (codesSnap.empty) {
      container.innerHTML = `<div style="text-align:center;padding:60px;color:var(--admin-text-muted);font-size:1rem;">등록된 레퍼럴 코드가 없습니다.<br>위에서 새 코드를 생성하세요.</div>`;
      return;
    }

    // 예약 데이터를 referralCode별로 그룹화
    const resMap = {};
    resSnap.forEach(d => {
      const data = d.data();
      if (!data.referralCode) return;
      if (isAbandonedCardBooking(data)) return;
      const code = data.referralCode;
      if (!resMap[code]) resMap[code] = [];
      // 날짜 필터 적용
      if (_refDateFrom && data.date < _refDateFrom) return;
      if (_refDateTo && data.date > _refDateTo) return;
      resMap[code].push({ id: d.id, ...data });
    });

    container.innerHTML = "";

    // 코드 등록 없이 손님이 직접 입력해 할인을 받은 건도 집계에 들어와야 한다.
    // 등록 목록과 예약에서 발견된 코드를 합치고, 미등록 건은 바로 등록할 수
    // 있는 버튼을 달아 준다.
    const entries = [];
    const registered = new Set();
    codesSnap.forEach(docSnap => {
      const d = docSnap.data();
      registered.add(d.code);
      entries.push({ id: docSnap.id, code: d.code, name: d.name || "", commissionRate: d.commissionRate || 0 });
    });
    Object.keys(resMap).sort().forEach(code => {
      if (registered.has(code)) return;
      entries.push({ id: null, code, name: "", commissionRate: 0 });
    });

    entries.forEach(entry => {
      const d = entry;
      const link = `${BASE_URL}?ref=${encodeURIComponent(d.code)}`;
      const reservations = resMap[d.code] || [];
      const confirmed = reservations.filter(r => r.status === "confirmed");
      const pending = reservations.filter(r => r.status === "pending");
      const cancelled = reservations.filter(r => r.status === "cancelled");
      const revenue = confirmed.reduce((sum, r) => sum + (r.totalPrice || 0), 0);
      const commRate = d.commissionRate || 0;
      // 정산 규칙이 있는 파트너는 파트너 화면·정산 탭과 같은 정산금, 나머지는 매출 × 수수료율
      const hasRule = PAYOUT_PARTNERS.includes(d.code);
      const noPay = DISCOUNT_ONLY_PARTNERS.includes(d.code);   // 할인만, 정산할 돈 없음
      const payoutSum = (rows) => round2(rows.reduce((s, r) => s + partnerPayoutOf(r), 0));
      const commission = hasRule ? payoutSum(confirmed) : Math.round(revenue * commRate / 100);
      const unsettled = noPay ? [] : confirmed.filter(r => !r.refSettled);
      const unsettledRevenue = unsettled.reduce((sum, r) => sum + (r.totalPrice || 0), 0);
      const unsettledCommission = hasRule ? payoutSum(unsettled) : Math.round(unsettledRevenue * commRate / 100);

      const card = document.createElement("div");
      card.style.cssText = "background:var(--admin-bg);border:1px solid var(--admin-border);border-radius:12px;margin-bottom:16px;overflow:hidden;";
      card.innerHTML = `
        <!-- 카드 헤더 -->
        <div style="display:flex;align-items:center;gap:16px;padding:18px 20px;cursor:pointer;user-select:none;" class="ref-card-header" data-code="${d.code}">
          <div style="flex:1;min-width:0;">
            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <span style="background:#dbeafe;color:#1d4ed8;padding:4px 12px;border-radius:8px;font-weight:800;font-size:0.95rem;letter-spacing:1px;">${d.code}</span>
              <span style="font-weight:600;font-size:1rem;color:var(--admin-text);">${d.name || ""}</span>
              ${entry.id ? "" : `<span style="background:#fef3c7;color:#92400e;padding:3px 9px;border-radius:6px;font-size:0.72rem;font-weight:700;">미등록</span>`}
            </div>
            <div style="margin-top:6px;display:flex;gap:6px;align-items:center;flex-wrap:wrap;">
              <input type="text" value="${link}" readonly style="font-size:0.75rem;padding:3px 8px;border:1px solid var(--admin-border);border-radius:6px;background:var(--admin-bg-2);color:var(--admin-text-muted);width:320px;max-width:100%;" onclick="event.stopPropagation()">
              <button onclick="event.stopPropagation();navigator.clipboard.writeText('${link}').then(()=>{this.textContent='✓ 복사됨';setTimeout(()=>{this.textContent='링크 복사';},1500)})" style="padding:3px 10px;background:#10b981;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:0.78rem;white-space:nowrap;">링크 복사</button>
            </div>
          </div>
          <!-- 통계 뱃지 -->
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;" onclick="event.stopPropagation()">
            <div style="text-align:center;background:var(--admin-bg-2);border-radius:10px;padding:8px 14px;min-width:64px;">
              <div style="font-size:1.3rem;font-weight:800;color:var(--admin-text);">${reservations.length}</div>
              <div style="font-size:0.72rem;color:var(--admin-text-muted);">총 예약</div>
            </div>
            <div style="text-align:center;background:#dcfce7;border-radius:10px;padding:8px 14px;min-width:64px;">
              <div style="font-size:1.3rem;font-weight:800;color:#16a34a;">${confirmed.length}</div>
              <div style="font-size:0.72rem;color:#16a34a;">확정</div>
            </div>
            <div style="text-align:center;background:#fef9c3;border-radius:10px;padding:8px 14px;min-width:64px;">
              <div style="font-size:1.3rem;font-weight:800;color:#ca8a04;">${pending.length}</div>
              <div style="font-size:0.72rem;color:#ca8a04;">대기</div>
            </div>
            <div style="text-align:center;background:#f0f9ff;border-radius:10px;padding:8px 14px;min-width:80px;">
              <div style="font-size:1rem;font-weight:800;color:#0369a1;">₱${revenue.toLocaleString()}</div>
              <div style="font-size:0.72rem;color:#0369a1;">확정 매출</div>
            </div>
            ${!noPay && (hasRule || commRate > 0) ? `
            <div style="text-align:center;background:#fdf4ff;border-radius:10px;padding:8px 14px;min-width:80px;">
              <div style="font-size:1rem;font-weight:800;color:#7e22ce;">₱${commission.toLocaleString()}</div>
              <div style="font-size:0.72rem;color:#7e22ce;">${hasRule ? "정산금" : `수수료 ${commRate}%`}</div>
            </div>
            ` : ""}
            ${unsettled.length > 0 ? `
            <div style="text-align:center;background:#fff1f2;border-radius:10px;padding:8px 14px;min-width:80px;border:1px solid #fecdd3;">
              <div style="font-size:1rem;font-weight:800;color:#be123c;">₱${unsettledCommission.toLocaleString()}</div>
              <div style="font-size:0.72rem;color:#be123c;">미정산 ${unsettled.length}건</div>
            </div>
            ` : `
            <div style="text-align:center;background:#f0fdf4;border-radius:10px;padding:8px 14px;min-width:72px;border:1px solid #bbf7d0;">
              <div style="font-size:0.85rem;font-weight:700;color:#15803d;">${noPay ? "할인만" : "✓ 정산완료"}</div>
              <div style="font-size:0.72rem;color:#15803d;">${noPay ? "커미션 없음" : "미정산 없음"}</div>
            </div>
            `}
          </div>
          <!-- 수수료율 편집 + 삭제 -->
          <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;" onclick="event.stopPropagation()">
            ${entry.id ? `
            <div style="display:flex;gap:6px;align-items:center;">
              <input type="number" class="ref-comm-input" data-id="${entry.id}" value="${commRate}" min="0" max="100" step="0.1" placeholder="%" style="width:60px;padding:4px 8px;border:1px solid var(--admin-border);border-radius:6px;font-size:0.85rem;background:var(--admin-bg-2);color:var(--admin-text);text-align:center;">
              <button class="ref-comm-save" data-id="${entry.id}" style="padding:4px 10px;background:#6366f1;color:#fff;border:none;border-radius:6px;cursor:pointer;font-size:0.78rem;white-space:nowrap;">% 저장</button>
            </div>
            ${unsettled.length > 0 ? `<button class="ref-settle-btn action-btn" data-id="${entry.id}" data-code="${d.code}" data-amount="${unsettledCommission}" style="font-size:0.78rem;white-space:nowrap;background:#be123c;">정산 완료 처리</button>` : ""}
            <button class="ref-delete-btn action-btn delete-btn" data-ref-id="${entry.id}" style="font-size:0.78rem;">삭제</button>
            ` : `
            <button class="ref-register-btn action-btn" data-code="${d.code}" style="font-size:0.78rem;white-space:nowrap;background:#f59e0b;">코드 등록</button>
            `}
          </div>
          <div style="font-size:1.2rem;color:var(--admin-text-muted);margin-left:4px;" class="ref-chevron">▼</div>
        </div>

        <!-- 예약 목록 (접혀있음) -->
        <div class="ref-card-body" style="display:none;border-top:1px solid var(--admin-border);overflow-x:auto;">
          ${reservations.length === 0 ? `<div style="padding:24px;text-align:center;color:var(--admin-text-muted);">해당 기간 예약 없음</div>` : `
          <table style="width:100%;font-size:0.85rem;">
            <thead><tr style="background:var(--admin-bg-2);">
              <th style="padding:10px 12px;text-align:left;">날짜</th>
              <th>예약자</th>
              <th>투어</th>
              <th>인원</th>
              <th>금액</th>
              <th>결제</th>
              <th>상태</th>
              <th>정산</th>
            </tr></thead>
            <tbody>
              ${reservations.map(r => `
              <tr style="border-top:1px solid var(--admin-border);">
                <td style="padding:8px 12px;">${r.date}</td>
                <td style="padding:8px 12px;">${r.name}</td>
                <td style="padding:8px 12px;">${TOUR_LABELS[r.tourType] || r.tourType}</td>
                <td style="padding:8px 12px;text-align:center;">${paxLabel(r)}</td>
                <td style="padding:8px 12px;font-weight:700;">₱${(r.totalPrice||0).toLocaleString()}</td>
                <td style="padding:8px 12px;">${r.paymentStatus === 'paid' ? '<span style="color:#16a34a;font-weight:600;">결제완료</span>' : '<span style="color:#ca8a04;">미결제</span>'}</td>
                <td style="padding:8px 12px;"><span style="padding:2px 8px;border-radius:6px;font-size:0.78rem;font-weight:600;background:${r.status==='confirmed'?'#dcfce7':r.status==='pending'?'#fef9c3':'#fee2e2'};color:${r.status==='confirmed'?'#16a34a':r.status==='pending'?'#ca8a04':'#dc2626'}">${STATUS_LABELS[r.status]||r.status}</span></td>
                <td style="padding:8px 12px;">${r.refSettled ? '<span style="color:#16a34a;font-weight:600;">✓ 정산</span>' : '<span style="color:#9ca3af;">미정산</span>'}</td>
              </tr>`).join("")}
            </tbody>
            <tfoot>
              <tr style="background:var(--admin-bg-2);font-weight:700;border-top:2px solid var(--admin-border);">
                <td colspan="4" style="padding:10px 12px;">합계</td>
                <td style="padding:10px 12px;">₱${revenue.toLocaleString()}</td>
                <td colspan="2" style="padding:10px 12px;color:#7e22ce;">${commRate>0?`수수료 ₱${commission.toLocaleString()}`:""}</td>
                <td style="padding:10px 12px;color:#be123c;">${unsettled.length>0?`미정산 ₱${unsettledCommission.toLocaleString()}`:'완료'}</td>
              </tr>
            </tfoot>
          </table>`}
        </div>
      `;
      container.appendChild(card);
    });

    // 이벤트 바인딩
    container.querySelectorAll(".ref-card-header").forEach(hdr => {
      hdr.addEventListener("click", () => {
        const body = hdr.nextElementSibling;
        const chevron = hdr.querySelector(".ref-chevron");
        const open = body.style.display !== "none";
        body.style.display = open ? "none" : "block";
        chevron.textContent = open ? "▼" : "▲";
      });
    });

    container.querySelectorAll(".ref-comm-save").forEach(btn => {
      btn.addEventListener("click", async () => {
        const rate = Number(btn.parentElement.querySelector(".ref-comm-input").value) || 0;
        await updateDoc(doc(db, "referralCodes", btn.dataset.id), { commissionRate: rate });
        btn.textContent = "✓ 저장됨";
        setTimeout(() => { btn.textContent = "% 저장"; loadReferralCodes(); }, 1000);
      });
    });

    container.querySelectorAll(".ref-settle-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        const { code, amount } = btn.dataset;
        if (!confirm(`${code} 미정산 예약을 정산 완료 처리할까요?\n수수료 금액: ₱${Number(amount).toLocaleString()}`)) return;
        // 해당 코드의 미정산 예약에 refSettled: true 표시
        const q = query(collection(db, "reservations"), where("referralCode", "==", code), where("status", "==", "confirmed"));
        const snap = await getDocs(q);
        const updates = [];
        snap.forEach(d => { if (!d.data().refSettled) updates.push(updateDoc(d.ref, { refSettled: true, refSettledAt: serverTimestamp() })); });
        await Promise.all(updates);
        loadReferralCodes();
      });
    });

    container.querySelectorAll(".ref-delete-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm("이 레퍼럴 코드를 삭제할까요?")) return;
        await deleteDoc(doc(db, "referralCodes", btn.dataset.refId));
        loadReferralCodes();
      });
    });

    // 예약에서 발견된 미등록 코드를 정식 등록해 수수료율·정산을 쓸 수 있게 한다
    container.querySelectorAll(".ref-register-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        const code = btn.dataset.code;
        const name = prompt(`"${code}" 코드의 이름(제휴처)을 입력하세요.`, "");
        if (name === null) return;
        const rate = Number(prompt("수수료율(%)을 입력하세요.", "0"));
        if (Number.isNaN(rate)) { alert("수수료율은 숫자로 입력해 주세요."); return; }
        btn.disabled = true;
        try {
          await addDoc(collection(db, "referralCodes"), {
            code, name: name.trim(), commissionRate: rate, usageCount: 0, createdAt: serverTimestamp()
          });
          loadReferralCodes();
        } catch (err) {
          console.error(err);
          alert("등록에 실패했습니다.");
          btn.disabled = false;
        }
      });
    });

  } catch (err) {
    console.error("Error loading referral codes:", err);
    container.innerHTML = `<div style="text-align:center;padding:40px;color:red;">오류가 발생했습니다.</div>`;
  }
}

document.getElementById("ref-create-btn")?.addEventListener("click", async () => {
  const codeInput = document.getElementById("ref-code-input");
  const nameInput = document.getElementById("ref-name-input");
  const commInput = document.getElementById("ref-commission-input");
  const code = codeInput.value.trim().toUpperCase().replace(/\s+/g, '_');
  const name = nameInput.value.trim();
  const commissionRate = Number(commInput.value) || 0;
  if (!code) { alert("코드명을 입력하세요."); return; }
  try {
    await addDoc(collection(db, "referralCodes"), { code, name, commissionRate, usageCount: 0, createdAt: serverTimestamp() });
    codeInput.value = ""; nameInput.value = ""; commInput.value = "";
    loadReferralCodes();
  } catch (err) {
    console.error("Error creating referral code:", err);
    alert("생성에 실패했습니다.");
  }
});

document.getElementById("ref-filter-btn")?.addEventListener("click", () => {
  _refDateFrom = document.getElementById("ref-date-from").value || null;
  _refDateTo = document.getElementById("ref-date-to").value || null;
  loadReferralCodes();
});

document.getElementById("ref-filter-clear")?.addEventListener("click", () => {
  _refDateFrom = null; _refDateTo = null;
  document.getElementById("ref-date-from").value = "";
  document.getElementById("ref-date-to").value = "";
  loadReferralCodes();
});

// ===== ADMIN ACCOUNT MANAGEMENT =====
async function loadAdminAccounts() {
  const tbody = document.getElementById("accounts-tbody");
  tbody.innerHTML = "<tr><td colspan='4' style='text-align:center;'>로딩 중...</td></tr>";
  try {
    const snap = await getDocs(query(collection(db, "adminAccounts"), orderBy("createdAt", "desc")));
    tbody.innerHTML = "";

    // 슈퍼어드민 고정 행
    const superRow = document.createElement("tr");
    superRow.innerHTML = `
      <td><strong>${SUPERADMIN_EMAIL}</strong></td>
      <td>슈퍼어드민</td>
      <td><span style="background:#dcfce7;color:#16a34a;padding:2px 8px;border-radius:6px;font-size:0.8rem;font-weight:600;">활성</span></td>
      <td><span style="color:var(--admin-text-muted);font-size:0.8rem;">변경 불가</span></td>
    `;
    tbody.appendChild(superRow);

    if (snap.empty) {
      const emptyRow = document.createElement("tr");
      emptyRow.innerHTML = `<td colspan='4' style='text-align:center;color:var(--admin-text-muted);padding:16px;'>추가 관리자 계정 없음</td>`;
      tbody.appendChild(emptyRow);
      return;
    }

    snap.forEach(docSnap => {
      const d = docSnap.data();
      const createdDate = d.createdAt?.toDate ? d.createdAt.toDate().toLocaleDateString('ko-KR') : "-";
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${d.email}</td>
        <td>${d.name || "-"}</td>
        <td>
          <span style="background:${d.active ? '#dcfce7' : '#fee2e2'};color:${d.active ? '#16a34a' : '#dc2626'};padding:2px 8px;border-radius:6px;font-size:0.8rem;font-weight:600;">
            ${d.active ? '활성' : '비활성'}
          </span>
        </td>
        <td style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="action-btn acc-toggle-btn" data-id="${docSnap.id}" data-active="${d.active}" style="background:${d.active ? '#f59e0b' : '#10b981'};">
            ${d.active ? '비활성화' : '활성화'}
          </button>
          <button class="action-btn acc-reset-btn" data-email="${d.email}" style="background:#6366f1;">비번 재설정</button>
          <button class="action-btn delete-btn acc-delete-btn" data-id="${docSnap.id}" data-email="${d.email}">삭제</button>
        </td>
      `;
      tbody.appendChild(tr);
    });

    tbody.querySelectorAll(".acc-toggle-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        const active = btn.dataset.active === "true";
        await updateDoc(doc(db, "adminAccounts", btn.dataset.id), { active: !active });
        loadAdminAccounts();
      });
    });

    tbody.querySelectorAll(".acc-reset-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm(`${btn.dataset.email} 계정으로 비밀번호 재설정 이메일을 보낼까요?`)) return;
        try {
          await sendPasswordResetEmail(auth, btn.dataset.email);
          alert("비밀번호 재설정 이메일을 발송했습니다.");
        } catch (err) {
          alert("발송 실패: " + (err.message || err.code));
        }
      });
    });

    tbody.querySelectorAll(".acc-delete-btn").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (!confirm(`${btn.dataset.email} 관리자 계정을 삭제할까요?\nFirebase 로그인 계정은 유지되지만 어드민 접근이 차단됩니다.`)) return;
        await deleteDoc(doc(db, "adminAccounts", btn.dataset.id));
        loadAdminAccounts();
      });
    });

  } catch (err) {
    console.error("Error loading admin accounts:", err);
    tbody.innerHTML = "<tr><td colspan='4' style='text-align:center;color:red;'>오류가 발생했습니다.</td></tr>";
  }
}

document.getElementById("acc-create-btn")?.addEventListener("click", async () => {
  const emailInput = document.getElementById("acc-email-input");
  const pwInput = document.getElementById("acc-pw-input");
  const nameInput = document.getElementById("acc-name-input");
  const email = emailInput.value.trim();
  const pw = pwInput.value;
  const name = nameInput.value.trim();

  if (!email || !pw) { alert("이메일과 비밀번호를 입력하세요."); return; }
  if (pw.length < 6) { alert("비밀번호는 6자 이상이어야 합니다."); return; }

  const btn = document.getElementById("acc-create-btn");
  btn.disabled = true;
  btn.textContent = "생성 중...";

  try {
    // 2차 앱으로 계정 생성 — 현재 로그인 세션 유지됨
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, pw);
    await signOut(secondaryAuth);

    // Firestore에 어드민 계정 기록
    await setDoc(doc(db, "adminAccounts", cred.user.uid), {
      email,
      name,
      active: true,
      createdAt: serverTimestamp(),
      createdBy: auth.currentUser?.email || "admin",
    });

    emailInput.value = ""; pwInput.value = ""; nameInput.value = "";
    alert(`✓ ${email} 계정이 생성됐습니다.`);
    loadAdminAccounts();
  } catch (err) {
    console.error("Error creating admin account:", err);
    const msg = err.code === 'auth/email-already-in-use'
      ? "이미 등록된 이메일입니다."
      : err.code === 'auth/invalid-email'
      ? "유효하지 않은 이메일 형식입니다."
      : (err.message || "계정 생성에 실패했습니다.");
    alert(msg);
  } finally {
    btn.disabled = false;
    btn.textContent = "+ 계정 생성";
  }
});

// ===== 파트너 제휴 (YEBO · HABAGAT) =====
const NAT_LABELS = { PH: '필리핀', FOREIGN: '외국인', CN: '중국인', KR: '한국인' };

// 파트너 제휴 뷰(YEBO·Habagat)는 마크업만 다르고 로직이 같다. 어느 파트너를
// 보고 있는지만 바꿔가며 같은 구현을 재사용한다.
let _partnerCode = 'YEBO';
let _partnerPrefix = 'yebo';
let _yeboFrom = null, _yeboTo = null;
let _yeboTab = 'list'; // 'list' | 'month'

function showPartnerView(code, prefix) {
  _partnerCode = code;
  _partnerPrefix = prefix;
  _yeboFrom = null;
  _yeboTo = null;
  _yeboTab = 'list';
  const from = document.getElementById(`${prefix}-date-from`);
  const to = document.getElementById(`${prefix}-date-to`);
  if (from) from.value = '';
  if (to) to.value = '';
  partnerSetTab('list');
  renderPartnerLink();
}

function partnerSetTab(tab) {
  _yeboTab = tab;
  document.getElementById(`${_partnerPrefix}-tab-list`).style.background = tab === 'list' ? 'var(--admin-accent)' : 'transparent';
  document.getElementById(`${_partnerPrefix}-tab-list`).style.color = tab === 'list' ? '#fff' : 'var(--admin-text-muted)';
  document.getElementById(`${_partnerPrefix}-tab-month`).style.background = tab === 'month' ? 'var(--admin-accent)' : 'transparent';
  document.getElementById(`${_partnerPrefix}-tab-month`).style.color = tab === 'month' ? '#fff' : 'var(--admin-text-muted)';
  document.getElementById(`${_partnerPrefix}-view-list`).style.display = tab === 'list' ? '' : 'none';
  document.getElementById(`${_partnerPrefix}-view-month`).style.display = tab === 'month' ? '' : 'none';
  loadPartner();
}
window.partnerSetTab = partnerSetTab;

async function loadPartner() {
  const tbody = document.getElementById(`${_partnerPrefix}-tbody`);
  const statsEl = document.getElementById(`${_partnerPrefix}-stats`);
  const monthContent = document.getElementById(`${_partnerPrefix}-month-content`);
  if (_yeboTab === 'list') tbody.innerHTML = "<tr><td colspan='10' style='text-align:center;'>로딩 중...</td></tr>";
  else if (monthContent) monthContent.innerHTML = "<div style='text-align:center;padding:40px;color:var(--admin-text-muted);'>로딩 중...</div>";
  statsEl.innerHTML = "";

  try {
    const snap = await getDocs(query(collection(db, "reservations"), where("referralCode", "==", _partnerCode)));

    let allRows = [];
    snap.forEach(d => {
      const data = d.data();
      if (isAbandonedCardBooking(data)) return;
      allRows.push({ id: d.id, ...data });
    });
    allRows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

    // 날짜 필터 적용 (목록 탭에서만)
    const rows = allRows.filter(r => {
      if (_yeboFrom && r.date < _yeboFrom) return false;
      if (_yeboTo && r.date > _yeboTo) return false;
      return true;
    });

    // 통계 (전체 기준)
    const confirmedAll = allRows.filter(r => r.status === 'confirmed');
    const revenueAll = confirmedAll.reduce((s, r) => s + (r.totalPrice || 0), 0);
    const unsettledAll = confirmedAll.filter(r => !r.refSettled);
    const unsettledRev = unsettledAll.reduce((s, r) => s + (r.totalPrice || 0), 0);
    const pendingAll = allRows.filter(r => r.status === 'pending');
    // 예보: 결제금액 − Maya 수수료 − 넷가×인원 / 하바갓: 판매가 × 10%
    const usesNet = PAYOUT_PARTNERS.includes(_partnerCode);
    const payoutAll = round2(confirmedAll.reduce((s, r) => s + partnerPayoutOf(r), 0));
    const unsettledPay = round2(unsettledAll.reduce((s, r) => s + partnerPayoutOf(r), 0));
    const payoutLine = r => usesNet && r.status === 'confirmed'
      ? `<div style="font-size:0.72rem;font-weight:600;color:#7e22ce;" title="${payoutBasis(r)}">정산금 ${fmtPeso2(partnerPayoutOf(r))}</div>`
      : '';

    statsEl.innerHTML = `
      <div style="background:var(--admin-bg-2);border-radius:10px;padding:10px 18px;text-align:center;">
        <div style="font-size:1.4rem;font-weight:800;">${allRows.length}</div><div style="font-size:0.75rem;color:var(--admin-text-muted);">총 예약</div>
      </div>
      ${pendingAll.length > 0 ? `
      <div style="background:#fef9c3;border:1px solid #fde68a;border-radius:10px;padding:10px 18px;text-align:center;">
        <div style="font-size:1.4rem;font-weight:800;color:#ca8a04;">${pendingAll.length}</div><div style="font-size:0.75rem;color:#ca8a04;">대기중</div>
      </div>` : ''}
      <div style="background:#dcfce7;border-radius:10px;padding:10px 18px;text-align:center;">
        <div style="font-size:1.4rem;font-weight:800;color:#16a34a;">${confirmedAll.length}</div><div style="font-size:0.75rem;color:#16a34a;">확정</div>
      </div>
      <div style="background:#f0f9ff;border-radius:10px;padding:10px 18px;text-align:center;">
        <div style="font-size:1.1rem;font-weight:800;color:#0369a1;">₱${revenueAll.toLocaleString()}</div><div style="font-size:0.75rem;color:#0369a1;">확정 매출</div>
      </div>
      ${usesNet ? `
      <div style="background:#faf5ff;border:1px solid #e9d5ff;border-radius:10px;padding:10px 18px;text-align:center;">
        <div style="font-size:1.1rem;font-weight:800;color:#7e22ce;">${fmtPeso2(payoutAll)}</div><div style="font-size:0.75rem;color:#7e22ce;">정산금 합계</div>
      </div>` : ''}
      ${unsettledAll.length > 0 ? `
      <div style="background:#fff1f2;border:1px solid #fecdd3;border-radius:10px;padding:10px 18px;text-align:center;">
        <div style="font-size:1.1rem;font-weight:800;color:#be123c;">${usesNet ? fmtPeso2(unsettledPay) : '₱' + unsettledRev.toLocaleString()}</div><div style="font-size:0.75rem;color:#be123c;">미정산 ${usesNet ? '정산금 ' : ''}${unsettledAll.length}건</div>
      </div>
      <button id="${_partnerPrefix}-settle-btn" style="padding:8px 16px;background:#be123c;color:#fff;border:none;border-radius:8px;font-size:0.85rem;font-weight:600;cursor:pointer;">정산 완료 처리</button>
      ` : `
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:10px 18px;text-align:center;">
        <div style="font-size:0.9rem;font-weight:700;color:#15803d;">✓ 전체 정산완료</div>
      </div>`}
    `;

    document.getElementById(`${_partnerPrefix}-settle-btn`)?.addEventListener("click", async () => {
      if (!confirm(`${_partnerCode} 미정산 ${unsettledAll.length}건을 정산 완료 처리할까요?`)) return;
      await Promise.all(unsettledAll.map(r => updateDoc(doc(db, "reservations", r.id), { refSettled: true, refSettledAt: serverTimestamp() })));
      loadPartner();
    });

    // ── 예약 목록 탭 ──
    if (_yeboTab === 'list') {
      if (rows.length === 0) {
        tbody.innerHTML = `<tr><td colspan='10' style='text-align:center;color:var(--admin-text-muted);'>${_partnerCode} 예약이 없습니다.</td></tr>`;
      } else {
        tbody.innerHTML = rows.map(r => `
          <tr data-id="${r.id}">
            <td style="padding:8px 12px;font-weight:600;">${r.date}</td>
            <td style="padding:8px 12px;">${r.name}<div style="font-size:0.75rem;color:var(--admin-text-muted);">${r.email||''}</div></td>
            <td style="padding:8px 12px;text-align:center;">${paxLabel(r)}</td>
            <td style="padding:8px 12px;">${natLabel(r)}</td>
            <td style="padding:8px 12px;font-weight:700;">₱${(r.totalPrice||0).toLocaleString()}${payoutLine(r)}</td>
            <td style="padding:8px 12px;">${r.paymentStatus==='paid'?'<span style="color:#16a34a;font-weight:600;">결제완료</span>':'<span style="color:#ca8a04;">미결제</span>'}</td>
            <td style="padding:8px 12px;">${r.referralCode ? `<span style="background:#f3e8ff;color:#7e22ce;font-size:.75rem;font-weight:700;padding:2px 7px;border-radius:4px;">${r.referralCode}</span>` : '<span style="color:var(--admin-text-muted);font-size:.75rem;">-</span>'}</td>
            <td style="padding:8px 12px;"><span style="padding:2px 8px;border-radius:6px;font-size:0.78rem;font-weight:600;background:${r.status==='confirmed'?'#dcfce7':r.status==='pending'?'#fef9c3':'#fee2e2'};color:${r.status==='confirmed'?'#16a34a':r.status==='pending'?'#ca8a04':'#dc2626'}">${STATUS_LABELS[r.status]||r.status}</span></td>
            <td style="padding:8px 12px;">${r.refSettled?'<span style="color:#16a34a;font-weight:600;">✓ 정산</span>':'<span style="color:#9ca3af;">미정산</span>'}</td>
            <td style="padding:8px 4px;white-space:nowrap;">
              ${r.status==='pending' ? `
                <button class="action-btn yebo-confirm-btn" data-id="${r.id}" style="background:#16a34a;padding:4px 10px;font-size:0.78rem;">✅ 확정</button>
                <button class="action-btn yebo-cancel-btn" data-id="${r.id}" style="background:var(--admin-danger);padding:4px 10px;font-size:0.78rem;">✕ 취소</button>
              ` : r.status==='confirmed' ? `
                <button class="action-btn yebo-cancel-btn" data-id="${r.id}" style="background:var(--admin-danger);padding:4px 10px;font-size:0.78rem;">✕ 취소</button>
                ${!r.refSettled ? `<button class="action-btn yebo-settle-one-btn" data-id="${r.id}" style="background:#0369a1;padding:4px 10px;font-size:0.78rem;margin-top:4px;">💰 정산</button>` : ''}
              ` : '<span style="color:var(--admin-text-muted);font-size:0.78rem;">-</span>'}
            </td>
          </tr>`).join('');

        // 행 이벤트
        tbody.querySelectorAll(".yebo-confirm-btn").forEach(btn => {
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
              await updateDoc(doc(db, "reservations", btn.dataset.id), { status: "confirmed" });
              loadPartner();
            } catch(e) { alert("오류: "+e.message); btn.disabled=false; }
          });
        });
        tbody.querySelectorAll(".yebo-cancel-btn").forEach(btn => {
          btn.addEventListener("click", async () => {
            if (!confirm("이 예약을 취소 처리하시겠습니까?")) return;
            btn.disabled = true;
            try {
              await updateDoc(doc(db, "reservations", btn.dataset.id), { status: "cancelled" });
              loadPartner();
            } catch(e) { alert("오류: "+e.message); btn.disabled=false; }
          });
        });
        tbody.querySelectorAll(".yebo-settle-one-btn").forEach(btn => {
          btn.addEventListener("click", async () => {
            btn.disabled = true;
            try {
              await updateDoc(doc(db, "reservations", btn.dataset.id), { refSettled: true, refSettledAt: serverTimestamp() });
              loadPartner();
            } catch(e) { alert("오류: "+e.message); btn.disabled=false; }
          });
        });
      }
    }

    // ── 월별 정산 탭 ──
    if (_yeboTab === 'month' && monthContent) {
      // 월별 그룹화 (전체 행 기준)
      const byMonth = {};
      allRows.forEach(r => {
        if (!r.date) return;
        const m = r.date.slice(0, 7); // "YYYY-MM"
        if (!byMonth[m]) byMonth[m] = [];
        byMonth[m].push(r);
      });
      const months = Object.keys(byMonth).sort().reverse();
      if (months.length === 0) {
        monthContent.innerHTML = "<div style='text-align:center;padding:40px;color:var(--admin-text-muted);'>데이터가 없습니다.</div>";
        return;
      }

      monthContent.innerHTML = months.map(m => {
        const mRows = byMonth[m];
        const mConf = mRows.filter(r => r.status === 'confirmed');
        const mPend = mRows.filter(r => r.status === 'pending');
        const mRev = mConf.reduce((s, r) => s + (r.totalPrice || 0), 0);
        const mUnsettled = mConf.filter(r => !r.refSettled);
        const mUnsettledRev = usesNet
          ? round2(mUnsettled.reduce((s, r) => s + partnerPayoutOf(r), 0))
          : mUnsettled.reduce((s, r) => s + (r.totalPrice || 0), 0);
        const mPayout = round2(mConf.reduce((s, r) => s + partnerPayoutOf(r), 0));
        const [yr, mo] = m.split('-');
        return `
          <div style="background:var(--admin-bg-2);border-radius:12px;margin-bottom:16px;overflow:hidden;">
            <div style="display:flex;justify-content:space-between;align-items:center;padding:14px 20px;border-bottom:1px solid var(--admin-border);cursor:pointer;" onclick="this.nextElementSibling.style.display=this.nextElementSibling.style.display==='none'?'block':'none'">
              <div>
                <span style="font-size:1.1rem;font-weight:800;">${yr}년 ${parseInt(mo)}월</span>
                <span style="margin-left:12px;font-size:0.82rem;color:var(--admin-text-muted);">총 ${mRows.length}건 / 확정 ${mConf.length}건</span>
                ${mPend.length > 0 ? `<span style="margin-left:8px;background:#fef9c3;color:#92400e;padding:2px 8px;border-radius:6px;font-size:0.75rem;font-weight:700;">대기중 ${mPend.length}건</span>` : ''}
              </div>
              <div style="text-align:right;">
                <div style="font-size:1rem;font-weight:800;color:#0369a1;">₱${mRev.toLocaleString()}</div>
                ${usesNet ? `<div style="font-size:0.8rem;font-weight:700;color:#7e22ce;">정산금 ${fmtPeso2(mPayout)}</div>` : ''}
                ${mUnsettled.length > 0
                  ? `<div style="font-size:0.75rem;color:#be123c;font-weight:600;">미정산 ${fmtPeso2(mUnsettledRev)} (${mUnsettled.length}건)
                       <button class="action-btn yebo-month-settle-btn" data-month="${m}" style="margin-left:8px;background:#be123c;padding:3px 8px;font-size:0.72rem;">정산처리</button>
                     </div>`
                  : `<div style="font-size:0.75rem;color:#15803d;font-weight:600;">✓ 정산완료</div>`
                }
              </div>
            </div>
            <div style="display:none;overflow-x:auto;">
              <table style="width:100%;">
                <thead><tr style="background:var(--admin-bg);">
                  <th style="padding:8px 12px;font-size:0.78rem;">날짜</th>
                  <th style="padding:8px 12px;font-size:0.78rem;">예약자</th>
                  <th style="padding:8px 12px;font-size:0.78rem;">인원</th>
                  <th style="padding:8px 12px;font-size:0.78rem;">금액</th>
                  <th style="padding:8px 12px;font-size:0.78rem;">결제</th>
                  <th style="padding:8px 12px;font-size:0.78rem;">상태</th>
                  <th style="padding:8px 12px;font-size:0.78rem;">정산</th>
                </tr></thead>
                <tbody>
                  ${mRows.map(r => `
                    <tr>
                      <td style="padding:7px 12px;">${r.date}</td>
                      <td style="padding:7px 12px;">${r.name}</td>
                      <td style="padding:7px 12px;text-align:center;">${paxLabel(r)}</td>
                      <td style="padding:7px 12px;font-weight:700;">₱${(r.totalPrice||0).toLocaleString()}${payoutLine(r)}</td>
                      <td style="padding:7px 12px;">${r.paymentStatus==='paid'?'<span style="color:#16a34a;font-weight:600;">완료</span>':'<span style="color:#ca8a04;">미결제</span>'}</td>
                      <td style="padding:7px 12px;"><span style="padding:2px 7px;border-radius:5px;font-size:0.75rem;font-weight:600;background:${r.status==='confirmed'?'#dcfce7':r.status==='pending'?'#fef9c3':'#fee2e2'};color:${r.status==='confirmed'?'#16a34a':r.status==='pending'?'#ca8a04':'#dc2626'}">${STATUS_LABELS[r.status]||r.status}</span></td>
                      <td style="padding:7px 12px;">${r.refSettled?'<span style="color:#16a34a;font-weight:600;">✓</span>':'<span style="color:#9ca3af;">-</span>'}</td>
                    </tr>`).join('')}
                </tbody>
              </table>
            </div>
          </div>`;
      }).join('');

      // 월별 정산처리 버튼
      monthContent.querySelectorAll(".yebo-month-settle-btn").forEach(btn => {
        btn.addEventListener("click", async (e) => {
          e.stopPropagation();
          const m = btn.dataset.month;
          const targets = allRows.filter(r => r.date && r.date.startsWith(m) && r.status==='confirmed' && !r.refSettled);
          if (!confirm(`${m} 미정산 ${targets.length}건을 정산 완료 처리할까요?`)) return;
          btn.disabled = true;
          await Promise.all(targets.map(r => updateDoc(doc(db, "reservations", r.id), { refSettled: true, refSettledAt: serverTimestamp() })));
          loadPartner();
        });
      });
    }

  } catch (err) {
    console.error(`Error loading ${_partnerCode} reservations:`, err);
    if (document.getElementById(`${_partnerPrefix}-tbody`))
      document.getElementById(`${_partnerPrefix}-tbody`).innerHTML = "<tr><td colspan='10' style='text-align:center;color:red;'>오류가 발생했습니다.</td></tr>";
  }
}

// 파트너마다 자기 뷰의 버튼이 따로 있으므로 접두사별로 모두 묶는다. 모듈이
// 로드되는 시점의 _partnerPrefix 하나에만 걸면 나머지 파트너는 조회가 먹지 않는다.
['yebo', 'habagat', 'azalea', 'bojamussa'].forEach((prefix) => {
  document.getElementById(`${prefix}-filter-btn`)?.addEventListener("click", () => {
    _yeboFrom = document.getElementById(`${prefix}-date-from`).value || null;
    _yeboTo = document.getElementById(`${prefix}-date-to`).value || null;
    loadPartner();
  });

  document.getElementById(`${prefix}-filter-clear`)?.addEventListener("click", () => {
    _yeboFrom = null; _yeboTo = null;
    document.getElementById(`${prefix}-date-from`).value = "";
    document.getElementById(`${prefix}-date-to`).value = "";
    loadPartner();
  });
});
