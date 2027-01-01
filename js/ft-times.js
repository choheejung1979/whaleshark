// 패스트트랙 소개 글의 "07:30 / 09:00" (사장님 2027-01-01): ERP 슬롯에서 앞으로 2주 안에 09:00 이 한 번도 안 열려 있으면 7:30 만 보이게 고친다.
// 다시 열면 원래 글이 그대로 나온다. 시간표 줄의 "09:00 AM 리버타드로 이동"은 건드리지 않는다.
// 페이지 글을 고치면 아래 문장도 같이 고칠 것 (habagat·feliz·azalea·sample·bojamussa·reservationyebo·f-details 5개 언어, js/partner-landing.js)
(async () => {
  const day = (d, i) => new Date(Date.parse(d) + i * 864e5).toISOString().slice(0, 10);
  let only = false;
  try {
    const s = await (await fetch('/api/slots', { cache: 'no-store' })).json();
    if (!s.ok || !s.base || !s.today) throw 0;
    const open = (h) => Array.from({ length: 14 }, (_, i) => ((s.days || {})[day(s.today, i)] || s.base).F[h]).some((n) => n !== 0);
    only = open('07:30') && !open('09:00');
  } catch (_) { only = new Date(Date.now() + 288e5).toISOString().slice(0, 10) >= '2027-01-15'; }   // ERP 가 답하지 않으면 날짜로
  if (!only) return;
  const TX = [
    ['07:30 / 09:00 AM', '07:30 AM'],
    ['Depart 7:30 or 9:00 AM', 'Depart 7:30 AM'],
    ['The times above are for the 7:30 AM departure. The 9:00 AM departure runs 1 hour 30 minutes later.', ''],
    ['오전 7:30·9:00 중 선택', '오전 7:30 출발'], ['07:30·09:00 중 선택 출발', '07:30 출발'],
    ['위 시간표는 7:30 출발 기준이에요. 9:00 출발은 1시간 30분씩 늦춰집니다.', ''],
    ['上午 7:30 或 9:00 出发', '上午 7:30 出发'], ['7:30或9:00出发', '7:30出发'],
    ['以上为7:30出发的时间表，9:00出发则顺延1小时30分钟。', ''],
    ['午前7:30・9:00から選択', '午前7:30出発'], ['7:30・9:00から選んで出発', '7:30出発'],
    ['上記は7:30出発の場合です。9:00出発は1時間30分ずつ遅くなります。', ''],
    ['Отправление в 7:30 или 9:00', 'Отправление в 7:30'], ['Отправление на выбор: 7:30 или 9:00', 'Отправление в 7:30'],
    ['Время указано для отправления в 7:30. При отправлении в 9:00 всё на 1 час 30 минут позже.', ''],
  ];
  const fix = (t) => TX.reduce((a, [x, y]) => a.split(y ? x : x + ' ').join(y).split(x).join(y), t);
  const text = (n) => { if (!/9:00/.test(n.data)) return; const t = fix(n.data); if (t === n.data) return; n.data = t;
    if (!t.trim() && n.nextSibling && n.nextSibling.nodeName === 'BR') n.nextSibling.remove(); };   // 문장이 통째로 빠지면 빈 줄도 없앰
  const walk = (el) => {
    if (el.nodeType === 3) return text(el);
    if (el.nodeType !== 1 || /^(SCRIPT|STYLE)$/.test(el.nodeName)) return;
    for (const e of [el, ...el.querySelectorAll('[data-en]')]) for (const a of ['data-en', 'data-ko']) { const v = e.getAttribute(a); if (v && /9:00/.test(v) && fix(v) !== v) e.setAttribute(a, fix(v)); }
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), L = []; while (w.nextNode()) if (!/^(SCRIPT|STYLE)$/.test(w.currentNode.parentNode.nodeName)) L.push(w.currentNode);
    L.forEach(text);
  };
  walk(document.body);
  // 언어·상품을 바꾸면 글을 다시 그리는 페이지가 있어 계속 지켜본다
  new MutationObserver((ms) => ms.forEach((m) => (m.type === 'characterData' ? text(m.target) : m.addedNodes.forEach(walk)))).observe(document.body, { childList: true, subtree: true, characterData: true });
})();
