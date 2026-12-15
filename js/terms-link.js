// 파트너 페이지·예약폼 맨 아래 "이용약관 · 환불 규정" 링크 — 손님 언어의 약관으로 연결
(function () {
  const LANGS = ['ko', 'en', 'zh', 'ja', 'ru'];
  const TXT = { ko: '이용약관 · 환불 규정', en: 'Terms & Refund Policy', zh: '服务条款 · 退款政策', ja: '利用規約・返金ポリシー', ru: 'Условия и возврат средств' };
  const lang = () => {
    let l = (document.documentElement.lang || '').slice(0, 2);
    if (!LANGS.includes(l)) { try { l = localStorage.getItem('ws_lang'); } catch (_) {} }
    return LANGS.includes(l) ? l : 'en';
  };
  const href = (l) => (l === 'ko' ? '/terms?lang=ko' : `/${l}/terms`);

  const box = document.createElement('div');
  box.className = 'ws-terms-foot';
  box.innerHTML = '<a target="_blank" rel="noopener"></a>';
  const a = box.querySelector('a');
  const paint = () => { const l = lang(); a.textContent = TXT[l]; a.href = href(l); };
  const css = document.createElement('style');
  css.textContent = '.ws-terms-foot{position:relative;z-index:5;text-align:center;padding:22px 16px 28px;font-size:.8rem}.ws-terms-foot a{color:#94a3b8;text-decoration:underline;text-underline-offset:3px}';
  document.head.appendChild(css);

  const spacer = document.querySelector('.wrap > .spacer');
  if (spacer) spacer.parentNode.insertBefore(box, spacer);
  else document.body.appendChild(box);
  paint();
  // 예약폼은 언어를 바꾸면 html lang이 바뀐다 — 링크도 따라 바꾼다
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  a.addEventListener('click', paint);
})();
