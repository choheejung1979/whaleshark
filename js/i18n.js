document.addEventListener('DOMContentLoaded', () => {
  const langSelect = document.getElementById('lang-select');
  if (!langSelect) return;

  const trigger = langSelect.querySelector('.lang-select-trigger');
  const menu = langSelect.querySelector('.lang-select-menu');
  const currentLabel = langSelect.querySelector('.lang-select-current');

  const STORAGE_KEY = 'ws_lang';
  const LANG_NAMES = { ko: '한국어', en: 'English', zh: '中文', ja: '日本語', ru: 'Русский' };
  const LANG_PREFIX = { ko: '', en: '/en', zh: '/zh', ja: '/ja', ru: '/ru' };

  // 서버(functions/)는 localStorage를 못 읽으므로 고른 언어를 쿠키에도 적어 둔다
  function rememberLang(l) {
    try { document.cookie = STORAGE_KEY + '=' + l + '; path=/; max-age=31536000; SameSite=Lax'; } catch (_) {}
  }

  const path = window.location.pathname;
  let currentLang;
  if (path.startsWith('/en/') || path === '/en') currentLang = 'en';
  else if (path.startsWith('/zh/') || path === '/zh') currentLang = 'zh';
  else if (path.startsWith('/ja/') || path === '/ja') currentLang = 'ja';
  else if (path.startsWith('/ru/') || path === '/ru') currentLang = 'ru';
  else {
    let saved = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch (_) {}
    if (/^\/((f|r|t|vf)-details(\.html)?|index(\.html)?)?$/.test(path)) {
      // 메인·투어 상세의 한국어 주소. 본문이 한국어로 들어 있고 여기서는 영어로 바꾸지 않는다
      // (구글 로봇은 영어 브라우저라, 바꾸면 한국어 페이지가 영어로 읽힌다).
      // 처음 온 영어 손님은 서버(functions/)가 /en/ 으로 보낸다. 여기서는 언어를 고른 적이
      // 있는 손님과 일본어·중국어·러시아어 브라우저만 해당 언어판으로 보낸다.
      const nav = (navigator.language || '').toLowerCase().slice(0, 2);
      const go = saved || (['ja', 'zh', 'ru'].includes(nav) ? nav : 'ko');
      if (['en', 'ja', 'zh', 'ru'].includes(go)) {
        rememberLang(go);
        window.location.replace('/' + go + path + window.location.search + window.location.hash);
        return;
      }
      currentLang = 'ko';
    } else if (saved === 'ko' || saved === 'en') {
      currentLang = saved;
    } else {
      currentLang = (navigator.language || '').toLowerCase().startsWith('ko') ? 'ko' : 'en';
    }
  }

  // 예전에 한국어를 골라 둔(쿠키가 없던 때) 손님이 서버에서 /en/ 으로 보내졌으면 한 번만 되돌린다
  if (currentLang === 'en' && !/^ko/i.test(navigator.language || '') && !/(^|; )ws_lang=/.test(document.cookie)) {
    let old = null;
    try { old = localStorage.getItem(STORAGE_KEY); } catch (_) {}
    if (old === 'ko') {
      rememberLang('ko');
      if (/(^|; )ws_lang=ko/.test(document.cookie)) {
        window.location.replace(path.replace(/^\/en\/?/, '/') + window.location.search + window.location.hash);
        return;
      }
    }
  }

  // zh/ja/ru 페이지로 들어온 손님은 공용 예약 페이지도 같은 언어로 열리게 기억해 둔다
  if (currentLang === 'zh' || currentLang === 'ja' || currentLang === 'ru') {
    try { localStorage.setItem(STORAGE_KEY, currentLang); } catch (_) {}
    rememberLang(currentLang);
  }

  currentLabel.textContent = LANG_NAMES[currentLang];

  // Highlight the active language and wire up navigation to each language's
  // equivalent URL for the current page.
  menu.querySelectorAll('a').forEach(a => {
    const lang = a.getAttribute('data-lang');
    if (lang === currentLang) a.classList.add('active');
    a.addEventListener('click', (e) => {
      e.preventDefault();
      menu.classList.remove('open');
      if (lang === currentLang) return;

      // success.html still only understands ko/en (falls back to en for zh/ja),
      // but reservation.html now understands all four languages directly.
      localStorage.setItem(STORAGE_KEY, lang);
      rememberLang(lang);

      let bare = path;
      if (currentLang !== 'ko') {
        bare = path.replace(new RegExp('^/' + currentLang + '/?'), '/');
      }
      const target = (lang === 'ko') ? bare : (LANG_PREFIX[lang] + bare);
      window.location.href = target + window.location.search;
    });
  });

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.classList.toggle('open');
  });
  document.addEventListener('click', () => menu.classList.remove('open'));

  // The ko/en pages carry both languages as data-en/data-ko attributes and
  // swap between them here. zh/ja pages ship their translated text as the
  // actual static content, so no attribute lookup/swap runs for them.
  if (currentLang === 'ko' || currentLang === 'en') {
    const elements = document.querySelectorAll('[data-en][data-ko]');
    elements.forEach(el => {
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        el.placeholder = el.getAttribute(`data-${currentLang}`);
      } else {
        el.innerHTML = el.getAttribute(`data-${currentLang}`);
      }
    });
    document.documentElement.lang = currentLang;
    document.body.classList.toggle('lang-ko', currentLang === 'ko');
  }
});

// 광고나 제휴 링크로 들어온 레퍼럴 코드는 예약 페이지에서만 읽힌다. 홈이나
// 상세 페이지를 먼저 거치면 주소에서 사라지므로, 탭이 살아있는 동안 들고 다닌다.
(function () {
  try {
    const ref = new URLSearchParams(location.search).get('ref');
    if (ref) sessionStorage.setItem('ws_ref', ref.trim().toUpperCase());
  } catch (_) {}
})();
