import { db } from "./firebase-config.js";
import { isClosedDate, isClosedDay, isClosedProduct, closedDatesFor, slotTime, slotList, slotLeft, loadSlots, holdSlot } from "./closed-dates.js?v=2026123002";
import {
  collection,
  addDoc,
  doc,
  query,
  where,
  getDocs,
  updateDoc,
  increment,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const form = document.getElementById("reservation-form");
const allPayBtns = document.querySelectorAll('.pay-now-btn');
const statusEl = document.getElementById("form-status");

const referralCode = new URLSearchParams(window.location.search).get('ref') || '';

const VOUCHER_ENDPOINT = "https://script.google.com/macros/s/AKfycbzTPR3kwrarZUs7_H8Eta094STF_xmIN7BVyF-6JLhg7KMTQgG4DUbbRBwFVqxa3F0k/exec";
const VOUCHER_SECRET = "lA6grkC0pujbOn5B5ooSip3z9N-Wvwre";
const MAYA_PUBLIC_KEY = "pk-Mg5rAp2ihXYPPBDNXxrqhdGwTCGUV3hjEcOC3hNHRis";
const MAYA_CHECKOUT_URL = "https://pg.paymaya.com/checkout/v1/checkouts";

const MSG = {
  en: {
    timeFull: "That departure time is fully booked on {d}. Please choose another time or date.",
    seatsLeft: "Only {n} seats are left at that time on {d}. Please choose another time or date.",
    onlyRegular: "Only the Regular Tour is open for booking right now. Other packages are closed, so this form is now set to the Regular Tour. Please check the price, meeting place and time before you pay.",
    fillFields: "Please fill in all required fields.",
    dateClosed: "Bookings for {d} are closed. Please choose another date.",
    vipClosed: "VIP Fast Track is fully booked on {d}. Please choose another date or another package.",
    vfMin: "VIP Fast Track can be booked for 2 or more people.",
    payRetry: "Your payment was not completed, so you have not been charged. Your details are saved — please tap Pay Now to try again. If your card keeps failing, try another card or GCash / Maya wallet.",
    inApp: "Tip: if payment fails inside Facebook / Instagram / KakaoTalk, open this page in Chrome or Safari and pay there.",
    mayaError: "Could not start Maya payment. Please try again."
  },
  ko: {
    timeFull: "{d} 그 시간은 자리가 모두 찼습니다. 다른 시간이나 날짜를 골라 주세요.",
    seatsLeft: "{d} 그 시간은 {n}자리만 남았습니다. 다른 시간이나 날짜를 골라 주세요.",
    onlyRegular: "지금은 레귤러 투어만 예약을 받고 있습니다. 다른 상품은 마감되어 레귤러 투어로 바꿔 드렸습니다. 결제 전에 금액과 미팅 장소·시간을 확인해 주세요.",
    fillFields: "필수 항목을 모두 입력해주세요.",
    dateClosed: "{d}은 예약이 마감되었습니다. 다른 날짜를 선택해 주세요.",
    vipClosed: "{d}은 VIP 패스트트랙 예약이 마감되었습니다. 다른 날짜를 고르거나 다른 상품을 선택해 주세요.",
    vfMin: "VIP 패스트트랙은 2인 이상부터 예약 가능합니다.",
    payRetry: "결제가 완료되지 않아 요금은 청구되지 않았습니다. 입력하신 내용은 그대로 남아 있으니 결제하기를 다시 눌러주세요. 카드가 계속 안 되면 다른 카드나 GCash·Maya 지갑으로 결제해 주세요.",
    inApp: "안내: 페이스북·인스타그램·카카오톡 안에서 결제가 안 되면 크롬이나 사파리로 이 페이지를 열어 결제해 주세요.",
    mayaError: "Maya 결제를 시작하지 못했습니다. 다시 시도해주세요."
  },
  zh: {
    timeFull: "{d} 该出发时间已约满，请选择其他时间或日期。",
    seatsLeft: "{d} 该出发时间仅剩 {n} 个名额，请选择其他时间或日期。",
    onlyRegular: "目前仅开放常规（Regular）行程预订，其他套餐已截止，因此已为您切换为常规行程。付款前请确认价格、集合地点和时间。",
    fillFields: "请填写所有必填项。",
    dateClosed: "{d} 的预订已截止，请选择其他日期。",
    vipClosed: "{d} 的VIP快速通道已约满，请选择其他日期或其他套餐。",
    vfMin: "VIP快速通道需2人及以上方可预订。",
    payRetry: "支付未完成，未产生扣款。您填写的信息已保留，请再次点击立即支付。如银行卡多次失败，请换一张卡或使用 GCash / Maya 钱包。",
    inApp: "提示：如在 Facebook / Instagram / KakaoTalk 内无法支付，请用 Chrome 或 Safari 打开本页面再支付。",
    mayaError: "无法启动Maya支付，请重试。"
  },
  ja: {
    timeFull: "{d} のその出発時間は満席です。別の時間または日付をお選びください。",
    seatsLeft: "{d} のその出発時間は残り{n}席です。別の時間または日付をお選びください。",
    onlyRegular: "現在ご予約いただけるのはレギュラーツアーのみです。他のプランは受付を終了したため、レギュラーツアーに切り替えました。お支払い前に料金・集合場所・時間をご確認ください。",
    fillFields: "必須項目をすべて入力してください。",
    dateClosed: "{d}の予約受付は終了しました。別の日付をお選びください。",
    vipClosed: "{d} のVIPファストトラックは受付を終了しました。別の日付または別のプランをお選びください。",
    vfMin: "VIPファストトラックは2名様からご予約いただけます。",
    payRetry: "お支払いが完了しなかったため、料金は請求されていません。入力内容は保存されていますので、もう一度「お支払いへ」を押してください。カードが通らない場合は別のカード、または GCash / Maya ウォレットをお試しください。",
    inApp: "ヒント：Facebook・Instagram・KakaoTalk 内で決済できない場合は、Chrome または Safari でこのページを開いてお支払いください。",
    mayaError: "Maya決済を開始できませんでした。再度お試しください。"
  },
  ru: {
    timeFull: "На {d} это время отправления полностью занято. Пожалуйста, выберите другое время или дату.",
    seatsLeft: "На {d} на это время осталось мест: {n}. Пожалуйста, выберите другое время или дату.",
    onlyRegular: "Сейчас доступно бронирование только тура Regular. Остальные пакеты закрыты, поэтому форма переключена на тур Regular. Перед оплатой проверьте цену, место и время встречи.",
    fillFields: "Пожалуйста, заполните все обязательные поля.",
    dateClosed: "Бронирование на {d} закрыто. Пожалуйста, выберите другую дату.",
    vipClosed: "VIP Fast Track на {d} полностью забронирован. Пожалуйста, выберите другую дату или другой пакет.",
    vfMin: "VIP Fast Track можно забронировать от 2 человек.",
    payRetry: "Оплата не завершена, деньги не списаны. Ваши данные сохранены — нажмите «Перейти к оплате» ещё раз. Если карта не проходит, попробуйте другую карту или кошелёк GCash / Maya.",
    inApp: "Совет: если оплата не проходит внутри Facebook / Instagram / KakaoTalk, откройте страницу в Chrome или Safari.",
    mayaError: "Не удалось начать оплату через Maya. Попробуйте ещё раз."
  }
};

// VIP 패스트트랙은 전용 차량·전담 촬영이라 1인 예약은 받지 않는다.
// 투어를 VIP로 고르면 인원 칸의 최소값을 2로 올리고, 1로 되어 있으면 2로 맞춘다.
const VF_MIN_PEOPLE = 2;
function syncVfMinPeople() {
  const peopleEl = document.getElementById("people");
  const checked = document.querySelector('input[name="tourType"]:checked') ||
    document.querySelector('[name="tourType"]');
  if (!peopleEl || !checked) return;
  const isVF = (checked.value || "").trim() === "VF";
  // 외국인·필리핀인 인원을 따로 받는 폼: 모자란 인원을 지금 고른 쪽(둘 다 0이면 외국인)에 더한다
  const pf = document.getElementById("paxForeign"), pp = document.getElementById("paxPH");
  if (pf && pp) {
    const num = (id) => Number((document.getElementById(id) || {}).value) || 0;   // 소인도 인원에 넣는다
    const sum = (Number(pf.value) || 0) + (Number(pp.value) || 0) + num("childForeign") + num("childPH");
    if (isVF && sum < VF_MIN_PEOPLE) {
      const tgt = (Number(pp.value) > 0 && !(Number(pf.value) > 0)) ? pp : pf;
      tgt.value = (Number(tgt.value) || 0) + (VF_MIN_PEOPLE - sum);
      tgt.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return;
  }
  peopleEl.min = isVF ? VF_MIN_PEOPLE : 1;
  if (isVF && Number(peopleEl.value) < VF_MIN_PEOPLE) {
    peopleEl.value = VF_MIN_PEOPLE;
    peopleEl.dispatchEvent(new Event("input", { bubbles: true }));
    peopleEl.dispatchEvent(new Event("change", { bubbles: true }));
  }
}
document.querySelectorAll('[name="tourType"]').forEach(el => el.addEventListener("change", syncVfMinPeople));
document.getElementById("people")?.addEventListener("change", syncVfMinPeople);
syncVfMinPeople();
// ?tour=VF 로 들어오면 페이지 스크립트가 DOMContentLoaded에서 라디오를 고르므로 그 뒤에 한 번 더 맞춘다
document.addEventListener("DOMContentLoaded", syncVfMinPeople);

// ── 결제 실패·취소 후 되돌아오기 ──
// 예전에는 실패하면 무조건 메인 예약 페이지로 보내 입력 내용과 파트너(YEBO·FELIZ 등)
// 페이지가 사라졌다. 이제는 손님이 있던 페이지로 그대로 돌려보내고, 입력값을 복원한 뒤
// 결제 단계에서 다시 결제하도록 안내한다.
const RETRY_KEY = "ws_pay_retry";
// 유입 경로 — track.js가 손님 브라우저에 담아둔 값 (이번 방문 첫 페이지 / 7일 안 첫 방문)
const MALUMPATI_PRICE = 3600;
function readSource() {
  const get = (store, key) => { try { return JSON.parse(store.getItem(key) || "null"); } catch (_) { return null; } };
  const out = {};
  const last = get(sessionStorage, "ws_src");
  const first = get(localStorage, "ws_src_first");
  if (last) out.last = last;
  if (first && (!last || first.at !== last.at)) out.first = first;
  return out;
}
function returnUrl(result) {
  const u = new URL(window.location.href);
  u.hash = "";
  u.searchParams.set("payment", result);
  return u.toString();
}
function saveFormForRetry() {
  try {
    const values = {};
    form.querySelectorAll("input, select, textarea").forEach(el => {
      if (!el.name || el.type === "hidden" || el.type === "submit") return;
      if (el.type === "radio") { if (el.checked) values[el.name] = el.value; return; }
      if (el.type === "checkbox") { values[el.name] = el.checked; return; }
      values[el.name] = el.value;
    });
    localStorage.setItem(RETRY_KEY, JSON.stringify({ path: location.pathname, at: Date.now(), values }));
  } catch (_) {}
}
// 리마인드 메일의 "예약 마저 하기" 링크(?tour=VF&date=…&people=…)로 들어오면 값을 채워둔다
function prefillFromUrl() {
  const q = new URLSearchParams(location.search);
  const date = q.get("date"), people = q.get("people");
  const dateEl = document.getElementById("date"), peopleEl = document.getElementById("people");
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && dateEl && !dateEl.value) {
    dateEl.value = date;
    if (dateEl._flatpickr) dateEl._flatpickr.setDate(date, true);
    dateEl.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const pf = document.getElementById("paxForeign");
  if (people && /^\d{1,2}$/.test(people) && pf) {
    // 인원을 국적별로 받는 폼 — 링크에는 국적이 없으니 외국인으로 채운다
    if (!q.get("nationality") && !q.has("foreign") && !q.has("ph")) {
      pf.value = people;
      document.getElementById("paxPH").value = 0;
      pf.dispatchEvent(new Event("change", { bubbles: true }));
    }
  } else if (people && /^\d{1,2}$/.test(people) && peopleEl) {
    peopleEl.value = people;
    peopleEl.dispatchEvent(new Event("change", { bubbles: true }));
  }
}
function restoreAfterFailedPayment() {
  const result = new URLSearchParams(location.search).get("payment");
  if (result !== "failed" && result !== "cancelled") return;
  const lang = localStorage.getItem("ws_lang") || "ko";
  const t = MSG[lang] || MSG.en;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(RETRY_KEY) || "null"); } catch (_) {}
  const fresh = saved && saved.path === location.pathname && Date.now() - saved.at < 3 * 60 * 60 * 1000;
  if (fresh) {
    wantTime = saved.values.meetingTime || "";
    Object.entries(saved.values).forEach(([name, val]) => {
      form.querySelectorAll(`[name="${CSS.escape(name)}"]`).forEach(el => {
        if (el.type === "radio") el.checked = (el.value === val);
        else if (el.type === "checkbox") el.checked = !!val;
        else el.value = val;
      });
    });
    form.querySelectorAll("input, select").forEach(el => el.dispatchEvent(new Event("change", { bubbles: true })));
    if (window.goToStep) { try { window.goToStep(4); } catch (_) {} }
  }
  // 날짜 선택기(flatpickr)가 값을 다시 그리도록
  const dateEl = document.getElementById("date");
  if (fresh && dateEl && dateEl._flatpickr && dateEl.value) dateEl._flatpickr.setDate(dateEl.value, true);
  syncVfMinPeople();

  const banner = document.createElement("div");
  banner.className = "pay-retry-banner";
  banner.setAttribute("role", "alert");
  banner.style.cssText = "margin:0 0 16px;padding:14px 16px;border-radius:12px;background:#fff7ed;border:1px solid #fdba74;color:#9a3412;font-size:.92rem;line-height:1.55;font-weight:600;";
  banner.textContent = t.payRetry;
  form.prepend(banner);
  if (statusEl) { statusEl.textContent = t.payRetry; statusEl.className = "form-status error"; }
  banner.scrollIntoView({ block: "center" });
}
// 페이스북·인스타그램·카카오톡 등 앱 안 브라우저는 카드 본인인증 창이 막히는 경우가 많다
function showInAppBrowserTip() {
  const ua = navigator.userAgent || "";
  if (!/FBAN|FBAV|FB_IAB|Instagram|KAKAOTALK|Line\/|NAVER\(inapp|; wv\)/i.test(ua)) return;
  const lang = localStorage.getItem("ws_lang") || "ko";
  const t = MSG[lang] || MSG.en;
  const row = document.querySelector(".pay-btn-row") || (statusEl && statusEl.parentNode);
  if (!row) return;
  const tip = document.createElement("p");
  tip.style.cssText = "margin:10px 0 0;font-size:.85rem;color:#b45309;line-height:1.5;";
  tip.textContent = t.inApp;
  row.after(tip);
}
// 마감된 날짜(js/closed-dates.js)는 달력에서 못 고르게 하고, 링크·홈 화면에서 그 날짜로 들어오면 비우고 알려준다
// 상품만 마감된 날(예: VIP만 마감)은 그 상품을 골랐을 때만 막는다
const closedMsg = (t, d, tour) => (!isClosedDay(d) && tour === "VF" ? t.vipClosed : t.dateClosed).replace("{d}", d);
const currentTour = () => ((document.querySelector('input[name="tourType"]:checked') || document.querySelector('select[name="tourType"], input[type="hidden"][name="tourType"]') || {}).value || "").trim();
// 상품 전체 마감(js/closed-dates.js CLOSED_PRODUCTS): 그 상품은 못 고르게 하고, 링크로 그 상품을 열었으면 열려 있는 상품으로 바꾸고 알려준다
function applyClosedProducts() {
  const radios = [...document.querySelectorAll('input[type="radio"][name="tourType"]')];
  if (!radios.some(r => isClosedProduct(r.value))) return;
  radios.filter(r => isClosedProduct(r.value)).forEach(r => {
    r.disabled = true;
    const card = r.closest("label");
    if (card) { card.style.opacity = ".4"; card.style.pointerEvents = "none"; }
  });
  const cur = radios.find(r => r.checked), open = radios.find(r => !isClosedProduct(r.value));
  if (cur && !isClosedProduct(cur.value)) return;
  if (open) { open.checked = true; open.dispatchEvent(new Event("change", { bubbles: true })); }
  if (document.getElementById("only-regular-note")) return;
  const note = document.createElement("p");
  note.id = "only-regular-note";
  note.setAttribute("role", "alert");
  note.style.cssText = "margin:0 0 16px;padding:14px 16px;border-radius:12px;background:#fff7ed;border:1px solid #fdba74;color:#9a3412;font-size:.92rem;line-height:1.55;font-weight:600;";
  const say = () => { note.textContent = (MSG[localStorage.getItem("ws_lang") || "ko"] || MSG.en).onlyRegular; };
  say();
  document.addEventListener("click", () => setTimeout(say, 50));   // 언어를 바꾸면 안내도 그 언어로
  form.prepend(note);
}
let refreshClosed = () => {};
function applyClosedDates() {
  const dateEl = document.getElementById("date");
  if (!dateEl) return;
  const wanted = dateEl.value;
  const lockCalendar = () => { if (dateEl._flatpickr) dateEl._flatpickr.set("disable", closedDatesFor(currentTour())); };
  lockCalendar();
  const check = (d) => {
    let note = document.getElementById("date-closed-note");
    const tour = currentTour();
    if (!isClosedDate(d, tour)) { if (note && d) note.remove(); return; }
    if (dateEl._flatpickr) dateEl._flatpickr.clear(); else dateEl.value = "";
    if (!note) {
      note = document.createElement("p");
      note.id = "date-closed-note";
      note.setAttribute("role", "alert");
      note.style.cssText = "margin:8px 0 0;font-size:.88rem;font-weight:600;color:#dc2626;line-height:1.5;";
      dateEl.parentNode.append(note);
    }
    note.textContent = closedMsg(MSG[localStorage.getItem("ws_lang") || "ko"] || MSG.en, d, tour);
  };
  check(isClosedDate(wanted, currentTour()) ? wanted : new URLSearchParams(location.search).get("date"));
  // 슬롯(ERP)이 도착하면 달력과 이미 고른 날짜를 한 번 더 확인한다
  refreshClosed = () => { lockCalendar(); if (isClosedDate(dateEl.value, currentTour())) check(dateEl.value); };
  dateEl.addEventListener("change", () => check(dateEl.value));
  // 상품을 바꾸면 달력에서 막을 날짜도 바뀐다. 이미 고른 날짜가 그 상품은 마감이면 비우고 알려준다
  document.querySelectorAll('[name="tourType"]').forEach(el => el.addEventListener("change", () => {
    const d = dateEl.value;
    lockCalendar();
    if (isClosedDate(d, currentTour())) check(d); else document.getElementById("date-closed-note")?.remove();
  }));
}
// 그날만 시간이 다른 상품(js/closed-dates.js SLOT_TIMES): 폼이 "Meeting Time: 07:30 AM"을 적을 때마다 그날 시간으로 바꿔 준다
function applySlotTime() {
  const note = document.getElementById("meeting-fixed-note"), sel = document.getElementById("meetingTime");
  if (!note || !sel) return;
  const fix = () => {
    const st = slotTime((document.getElementById("date") || {}).value, currentTour());
    if (!st) return;
    if (![...sel.options].some(o => o.value === st)) { const o = new Option(st + " AM", st); o.hidden = true; sel.add(o); }
    const txt = "Meeting Time: " + st + " AM";
    if (note.textContent !== txt) note.textContent = txt;
    sel.value = st;
  };
  new MutationObserver(fix).observe(note, { childList: true, characterData: true, subtree: true });
  fix();
}
// 출발 시간 목록: ERP 슬롯에서 열려 있는 시간만. 패스트트랙은 열린 시간이 둘 이상일 때만 고르게 하고, 하나면 예전처럼 안내 글만 보여준다
const TIME_FULL = { en: " (fully booked)", ko: " (마감)", zh: "（已满）", ja: "（満席）", ru: " (мест нет)" };
const timeText = (h) => { const s = h.replace(/^0/, ""); return { en: h + " AM", ko: "오전 " + h, zh: "上午" + s, ja: "午前" + s, ru: h }; };
let wantTime = "", painting = false;
function paintTimes() {
  const sel = document.getElementById("meetingTime"), block = document.getElementById("meeting-select-block"), note = document.getElementById("meeting-fixed-note");
  const tour = currentTour(), d = (document.getElementById("date") || {}).value || "", list = slotList(d, tour);
  if (!sel || !block || !note || !list || (tour !== "VF" && tour !== "F") || painting) return;
  painting = true;
  const open = list.filter(([, n]) => n !== 0).map(([h]) => h), pick = tour === "VF" || open.length > 1;
  const shown = tour === "VF" ? list.map(([h]) => h) : open.length ? open : ["07:30"];
  const lang = typeof currentLang !== "undefined" ? currentLang : (localStorage.getItem("ws_lang") || "en");
  const now = sel.value;
  sel.replaceChildren(...shown.map(h => {
    const o = new Option("", h), full = tour === "VF" && !open.includes(h), L = timeText(h);
    Object.keys(L).forEach(k => o.setAttribute("data-" + k, L[k] + (full ? TIME_FULL[k] : "")));
    o.textContent = o.getAttribute("data-" + lang) || o.getAttribute("data-en");
    o.disabled = full;
    return o;
  }));
  const ok = (h) => shown.includes(h) && (open.includes(h) || !open.length);
  sel.value = ok(wantTime) ? wantTime : ok(now) ? now : tour === "VF" && ok("08:30") ? "08:30" : open[0] || shown[0];
  block.style.display = pick ? "block" : "none";
  note.style.display = pick ? "none" : "block";
  const txt = "Meeting Time: " + sel.value + " AM";
  if (!pick && note.textContent !== txt) note.textContent = txt;
  sel.dataset.slots = tour;   // 폼의 updateMeetingTime 이 시간을 다시 적지 않게
  painting = false;
}
function applySlots() {
  const sel = document.getElementById("meetingTime"), note = document.getElementById("meeting-fixed-note");
  if (!sel || !note) return;
  sel.addEventListener("change", (e) => { if (e.isTrusted) wantTime = sel.value; });
  const soon = () => setTimeout(paintTimes, 0);
  document.querySelectorAll('[name="tourType"], #date').forEach(el => el.addEventListener("change", soon));
  new MutationObserver(soon).observe(note, { childList: true });   // 폼이 시간을 다시 적으면 그 뒤에 한 번 더
  loadSlots().then((ok) => { if (ok) { refreshClosed(); paintTimes(); } });
  // 오래 열어 둔 화면으로 돌아오면 남은 자리를 새로 읽는다
  let at = Date.now();
  document.addEventListener("visibilitychange", () => { if (document.hidden || Date.now() - at < 60000) return; at = Date.now(); loadSlots().then((ok) => { if (ok) { refreshClosed(); paintTimes(); } }); });
}
document.addEventListener("DOMContentLoaded", () => {
  // 페이지 자체 스크립트(언어·투어 선택)가 끝난 뒤에 복원해야 덮어쓰이지 않는다
  setTimeout(() => { applyClosedProducts(); prefillFromUrl(); syncVfMinPeople(); restoreAfterFailedPayment(); applyClosedProducts(); showInAppBrowserTip(); applyClosedDates(); applySlotTime(); applySlots(); }, 0);
});

async function callVoucherEndpoint(payload) {
  const body = JSON.stringify({ secret: VOUCHER_SECRET, ...payload });
  const opts = { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body };
  const res = await fetch(VOUCHER_ENDPOINT, opts);
  const text = await res.text();
  if (text.trim().startsWith('<') && res.url && res.url !== VOUCHER_ENDPOINT) {
    const res2 = await fetch(res.url, opts);
    return res2.json();
  }
  return JSON.parse(text);
}

function getReservationData() {
  const lang = localStorage.getItem('ws_lang') || 'ko';
  const t = MSG[lang] || MSG.en;
  const formData = new FormData(form);
  const tourType = formData.get("tourType").trim();
  const refCodeVal = (formData.get("referralCode") || "").trim() || referralCode;
  // 외국인·필리핀인을 한 예약에 섞을 수 있는 폼은 국적별 인원 × 국적별 요금으로 계산한다.
  // 화면의 updateSummary와 같은 식이어야 표시 금액과 결제 금액이 같다.
  const hasPax = formData.has("paxForeign") && formData.has("paxPH");
  // 소인(만 3~5세): 국적별 인원에 더하고, 금액만 소인 요금으로 계산한다 (요금이 없는 투어면 성인 요금)
  const kids = { FOREIGN: hasPax ? Number(formData.get("childForeign")) || 0 : 0, PH: hasPax ? Number(formData.get("childPH")) || 0 : 0 };
  const kidsSum = kids.FOREIGN + kids.PH;
  const pax = hasPax ? { FOREIGN: (Number(formData.get("paxForeign")) || 0) + kids.FOREIGN, PH: (Number(formData.get("paxPH")) || 0) + kids.PH } : null;
  const people = hasPax ? pax.FOREIGN + pax.PH : Number(formData.get("people"));
  const nationality = hasPax ? (pax.FOREIGN && pax.PH ? "MIXED" : (pax.PH ? "PH" : "FOREIGN")) : formData.get("nationality");
  const discOf = (nat) => (window.getDiscountPerPerson ? window.getDiscountPerPerson(refCodeVal, tourType, nat) : 0);
  let tourSubtotal = null;
  if (hasPax) {
    let sum = 0, ok = people > 0;
    for (const nat of ["FOREIGN", "PH"]) {
      if (!pax[nat]) continue;
      const base = window.PRICES && window.PRICES[nat] ? window.PRICES[nat][tourType] : null;
      if (!base) { ok = false; break; }
      const childBase = window.wsChildPrice ? window.wsChildPrice(nat, tourType) : 0, k = childBase ? kids[nat] : 0;
      const childDisc = k && window.getDiscountPerPerson ? window.getDiscountPerPerson(refCodeVal, tourType, nat, true) : 0;
      sum += (base - discOf(nat)) * (pax[nat] - k) + (childBase - childDisc) * k;
    }
    tourSubtotal = ok ? sum : null;
  } else {
    const basePricePerPerson = window.PRICES && window.PRICES[nationality] ? window.PRICES[nationality][tourType] : null;
    tourSubtotal = basePricePerPerson ? (basePricePerPerson - discOf(nationality)) * people : null;
  }
  const pricePerPerson = tourSubtotal && people ? Math.round(tourSubtotal / people) : null;
  // 옵션: 고래상어 + 말룸파티 원데이 (패스트트랙·VIP만, 1인 3,600 PHP, 할인 없음) — js/addon.js와 같은 값
  const malumpati = (tourType === "F" || tourType === "VF") && formData.get("addonMalumpati") === "1";
  const addonPP = malumpati ? MALUMPATI_PRICE : 0;
  const totalPrice = tourSubtotal ? tourSubtotal + addonPP * people : null;

  const reservation = {
    tourType,
    date: formData.get("date"),
    people,
    // VIP는 리조트로 픽업 → 미팅 장소 = 리조트. 패스트트랙은 졸리비 집합이라 리조트를 받지 않는다.
    pickup: tourType === "VF" ? ((formData.get("pickupResort") || "").trim() || formData.get("pickup")) : formData.get("pickup"),
    resort: tourType !== "VF" ? "" : (formData.get("pickupResort") || "").trim(),
    meetingTime: (tourType === "R" || tourType === "F" || tourType === "VF") ? (slotTime(formData.get("date"), tourType) || formData.get("meetingTime") || "") : "",
    nationality,
    ...(hasPax ? { paxForeign: pax.FOREIGN, paxPH: pax.PH } : {}),
    ...(kidsSum ? { adults: people - kidsSum, children: kidsSum, childForeign: kids.FOREIGN, childPH: kids.PH } : {}),   // people 은 소인 포함 합계
    pricePerPerson,
    totalPrice,
    currency: "PHP",
    name: formData.get("name").trim(),
    email: formData.get("email").trim(),
    emergencyContact: (formData.get("emergencyContact") || "").trim(),
    referralCode: (formData.get("referralCode") || "").trim() || referralCode,
    source: readSource(),
    ...(malumpati ? { malumpati: true, malumpatiPrice: MALUMPATI_PRICE } : {}),
    status: "pending",
    createdAt: serverTimestamp()
  };

  const valid = !!(reservation.tourType && reservation.date && reservation.pickup && reservation.nationality && reservation.name && reservation.email &&
    reservation.people >= 1 && reservation.people > kidsSum && reservation.totalPrice > 0 &&
    (reservation.tourType !== "VF" || reservation.resort));
  return { reservation, lang, t, valid };
}

// 결제 금액 점검용 (읽기 전용 — 저장·결제는 하지 않는다)
window.wsPreviewReservation = () => { const { reservation, valid } = getReservationData(); return { ...reservation, createdAt: null, valid }; };

// 카드(Maya) 결제
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { reservation, lang, t, valid } = getReservationData();
  statusEl.textContent = "";
  statusEl.className = "form-status";

  if (isClosedDate(reservation.date, reservation.tourType)) {
    statusEl.textContent = closedMsg(t, reservation.date, reservation.tourType);
    statusEl.classList.add("error");
    return;
  }
  if (!valid) {
    statusEl.textContent = t.fillFields;
    statusEl.classList.add("error");
    return;
  }
  if (reservation.tourType === "VF" && reservation.people < VF_MIN_PEOPLE) {
    statusEl.textContent = t.vfMin;
    statusEl.classList.add("error");
    return;
  }

  const slotMsg = (n) => (n > 0 ? t.seatsLeft : t.timeFull).replace("{d}", reservation.date).replace("{n}", n);
  if (reservation.tourType !== "T" && slotLeft(reservation.date, reservation.tourType, reservation.meetingTime) === 0) {
    statusEl.textContent = slotMsg(0);
    statusEl.classList.add("error");
    paintTimes();
    return;
  }

  // 예보 폼은 결제 버튼 클래스가 달라 allPayBtns에 잡히지 않는다. 누른 버튼을
  // 따로 잠가야 두 번 눌러 예약이 중복 생성되는 일을 막을 수 있다.
  const clickedBtn = e.submitter;
  allPayBtns.forEach(b => { b.disabled = true; });
  if (clickedBtn) {
    clickedBtn.disabled = true;
    clickedBtn.classList.add('loading');
  }

  try {
    // 결제하는 동안 다른 손님이 같은 자리를 못 잡게 30분 맡아 둔다. 그새 찼으면 결제로 넘어가지 않는다
    const held = await holdSlot({ date: reservation.date, tour: reservation.tourType, time: reservation.meetingTime, people: reservation.people, name: reservation.name });
    if (held.ok === false) { paintTimes(); refreshClosed(); throw new Error(slotMsg(held.left || 0)); }
    reservation.paymentStatus = 'pending';
    reservation.paymentMethod = 'Maya';
    reservation.selectedPaymentMethod = 'card';
    const docRef = await addDoc(collection(db, "reservations"), reservation);

    if (reservation.referralCode) {
      try {
        const refSnap = await getDocs(query(collection(db, "referralCodes"), where("code", "==", reservation.referralCode)));
        if (!refSnap.empty) await updateDoc(refSnap.docs[0].ref, { usageCount: increment(1) });
      } catch (_) {}
    }

    const parts = reservation.name.trim().split(' ');
    const mayaRes = await fetch(MAYA_CHECKOUT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Basic " + btoa(MAYA_PUBLIC_KEY + ":")
      },
      body: JSON.stringify({
        totalAmount: { value: reservation.totalPrice, currency: "PHP" },
        buyer: {
          firstName: parts[0],
          lastName: parts.slice(1).join(' ') || '-',
          contact: { email: reservation.email, phone: reservation.emergencyContact || '' }
        },
        items: [{
          name: `${reservation.tourType} tour - ${reservation.date}`,
          quantity: 1,
          totalAmount: { value: reservation.totalPrice, currency: "PHP" }
        }],
        redirectUrl: {
          success: "https://boracaywhaleshark.com/success?maya=1",
          failure: returnUrl("failed"),
          cancel:  returnUrl("cancelled")
        },
        requestReferenceNumber: docRef.id,
        // 웹훅(functions/webhook/maya.js)이 success 페이지 없이도 바우처를 보낼 수 있게
        metadata: { ws: {
          tourType: reservation.tourType, date: reservation.date, people: reservation.people,
          pickup: reservation.pickup || '', meetingTime: reservation.meetingTime || '',
          nationality: reservation.nationality || '', totalPrice: reservation.totalPrice,
          paxForeign: reservation.paxForeign, paxPH: reservation.paxPH,
          ...(reservation.children ? { adults: reservation.adults, children: reservation.children } : {}),
          currency: reservation.currency || 'PHP', lang: localStorage.getItem('ws_lang') || lang || 'en',
          malumpati: !!reservation.malumpati,
          path: location.pathname
        } }
      })
    });
    const maya = await mayaRes.json();
    if (!maya.checkoutId) throw new Error("Maya: " + (maya.message || JSON.stringify(maya)));

    try { await updateDoc(doc(db, "reservations", docRef.id), { checkoutId: maya.checkoutId }); } catch (_) {}

    localStorage.setItem('maya_pending', JSON.stringify({
      checkoutId: maya.checkoutId,
      reservationId: docRef.id,
      nationality: reservation.nationality,
      reservation: { ...reservation, createdAt: null }
    }));

    saveFormForRetry();
    if (window.wsTrack) {
      window.wsTrack('checkout', { tour: reservation.tourType, value: reservation.totalPrice });
      if (window.wsTrackEnabled) await new Promise(r => setTimeout(r, 300)); // 전송될 시간
    }
    window.location.href = maya.redirectUrl;
  } catch (err) {
    console.error(err);
    statusEl.textContent = String(err.message || err || t.mayaError);
    statusEl.classList.add("error");
    allPayBtns.forEach(b => { b.disabled = false; });
    if (clickedBtn) {
      clickedBtn.disabled = false;
      clickedBtn.classList.remove('loading');
    }
  }
});
