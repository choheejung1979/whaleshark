// 홈 화면 "투어 사진 및 영상 받기".
// 날짜를 고르면 그날의 구글 드라이브 폴더를 바로 연다 — 중간에 썸네일을
// 보여주는 단계는 두지 않는다.
// PC는 펼쳐둔 달력, 모바일은 OS 기본 날짜 선택기를 쓴다(CSS에서 전환).
(function () {
  const root = document.getElementById('tour-calendar');
  const btn = document.getElementById('tour-photos-go');
  if (!root || !btn) return;

  const ENDPOINT = 'https://script.google.com/macros/s/AKfycbzTPR3kwrarZUs7_H8Eta094STF_xmIN7BVyF-6JLhg7KMTQgG4DUbbRBwFVqxa3F0k/exec';

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // 첫 화면(/)은 i18n.js가 나중에 언어를 바꾸므로, 문구는 쓸 때마다 지금 언어로 고른다
  const LOCALES = { ko: 'ko-KR', en: 'en-US', zh: 'zh-CN', ja: 'ja-JP', ru: 'ru-RU' };
  const curLang = () => { const l = (document.documentElement.lang || 'en').slice(0, 2); return LOCALES[l] ? l : 'en'; };

  const TEXT = {
    ko: { pick: '날짜를 선택해 주세요.', loading: '여는 중...', none: '해당 날짜의 사진이 아직 없습니다.', error: '불러오지 못했습니다. 잠시 후 다시 시도해 주세요.', prev: '이전 달', next: '다음 달', which: '몇 시 투어였나요? 시간을 누르면 사진이 열려요.', other: '기타' },
    en: { pick: 'Please choose a date.', loading: 'Opening...', none: 'No photos for that date yet.', error: 'Could not load. Please try again shortly.', prev: 'Previous month', next: 'Next month', which: 'What time was your tour? Tap it to open your photos.', other: 'Other' },
    zh: { pick: '请选择日期。', loading: '正在打开...', none: '该日期的内容尚未上传。', error: '无法载入，请稍后再试。', prev: '上个月', next: '下个月', which: '您参加的是几点的行程？点击时间即可打开照片。', other: '其他' },
    ja: { pick: '日付を選択してください。', loading: '開いています...', none: 'その日付のデータはまだありません。', error: '読み込めませんでした。しばらくしてからお試しください。', prev: '前の月', next: '次の月', which: '何時のツアーでしたか？時間を押すと写真が開きます。', other: 'その他' },
    ru: { pick: 'Выберите дату.', loading: 'Открываем...', none: 'Фото за эту дату пока нет.', error: 'Не удалось загрузить. Попробуйте чуть позже.', prev: 'Предыдущий месяц', next: 'Следующий месяц', which: 'Во сколько был ваш тур? Нажмите на время, чтобы открыть фото.', other: 'Другое' }
  };
  const T = new Proxy({}, { get: (_, k) => TEXT[curLang()][k] });
  const fmt = (o) => new Intl.DateTimeFormat(LOCALES[curLang()], o);

  const statusEl = document.getElementById('tour-photos-status');
  const dateInput = document.getElementById('tour-photos-date');

  let view = new Date(today.getFullYear(), today.getMonth(), 1);
  let selected = null;

  function ymd(d) {
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  function say(msg) {
    if (statusEl) statusEl.textContent = msg || '';
  }

  // 하루에 팀이 여럿이면 드라이브 폴더가 시간별로 나뉜다(261228 7:30, 261228 9:00) → 시간 버튼을 보여준다
  const cache = {};
  function lookup(date) {
    if (!cache[date]) {
      cache[date] = fetch(`${ENDPOINT}?action=listTourPhotos&date=${encodeURIComponent(date)}`)
        .then(r => r.json())
        .then(d => { if (!d.ok) throw new Error(d.error || 'failed'); return d; });
      cache[date].catch(() => { delete cache[date]; });
    }
    return cache[date];
  }
  const folderUrl = (id) => 'https://drive.google.com/drive/folders/' + id;
  const timesEl = document.createElement('div');
  timesEl.id = 'tour-photos-times';
  if (statusEl) statusEl.parentNode.insertBefore(timesEl, statusEl);
  function showTimes(data) {
    timesEl.textContent = '';
    const list = (data && data.folders) || [];
    if (list.length < 2) return false;
    const q = document.createElement('p');
    q.textContent = T.which;
    q.style.cssText = 'margin:14px 0 10px;font-weight:700';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;justify-content:center';
    list.forEach(f => {
      const a = document.createElement('a');
      a.href = folderUrl(f.id); a.target = '_blank'; a.rel = 'noopener';
      a.textContent = f.label || T.other;
      a.style.cssText = 'background:#fff;color:#1d4ed8;font-weight:800;font-size:1.05rem;padding:12px 22px;border-radius:999px;text-decoration:none';
      row.appendChild(a);
    });
    timesEl.append(q, row);
    return true;
  }
  // 날짜를 고르는 순간 미리 찾아 둔다. 시간별 폴더면 버튼을 바로 보여준다
  function preload(date) {
    showTimes(null);
    if (date) lookup(date).then(d => { if (selected === date) showTimes(d); }).catch(() => {});
  }

  function weekdayNames() {
    // 2024-01-07은 일요일 — 로케일과 무관하게 일요일 시작으로 7칸을 만든다
    const base = new Date(2024, 0, 7);
    const dowFmt = fmt({ weekday: 'short' });
    return Array.from({ length: 7 }, (_, i) =>
      dowFmt.format(new Date(base.getFullYear(), base.getMonth(), base.getDate() + i)));
  }

  function render() {
    const first = new Date(view.getFullYear(), view.getMonth(), 1);
    const daysInMonth = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
    const atCurrentMonth =
      view.getFullYear() === today.getFullYear() && view.getMonth() === today.getMonth();

    let html = '<div class="cal-head">' +
      `<button type="button" class="cal-nav" data-step="-1" aria-label="${T.prev}">‹</button>` +
      `<span class="cal-title">${fmt({ year: 'numeric', month: 'long' }).format(first)}</span>` +
      `<button type="button" class="cal-nav" data-step="1" aria-label="${T.next}"` +
      (atCurrentMonth ? ' disabled' : '') + '>›</button>' +
      '</div><div class="cal-grid">';

    for (const n of weekdayNames()) html += `<span class="cal-dow">${n}</span>`;
    for (let i = 0; i < first.getDay(); i++) html += '<span class="cal-pad"></span>';

    // 달마다 5주·6주로 높이가 달라지면 아래 버튼이 따라 움직이므로 6주로 맞춘다
    const trailing = 42 - first.getDay() - daysInMonth;

    for (let d = 1; d <= daysInMonth; d++) {
      const date = new Date(view.getFullYear(), view.getMonth(), d);
      const key = ymd(date);
      const cls = ['cal-day'];
      if (date.getTime() === today.getTime()) cls.push('is-today');
      if (key === selected) cls.push('is-selected');
      html += `<button type="button" class="${cls.join(' ')}" data-date="${key}"` +
        (date > today ? ' disabled' : '') + `>${d}</button>`;
    }

    for (let i = 0; i < trailing; i++) html += '<span class="cal-pad"></span>';

    root.innerHTML = html + '</div>';
  }

  root.addEventListener('click', (e) => {
    const nav = e.target.closest('.cal-nav');
    if (nav) {
      view = new Date(view.getFullYear(), view.getMonth() + Number(nav.dataset.step), 1);
      render();
      return;
    }
    const day = e.target.closest('.cal-day');
    if (day && !day.disabled) {
      selected = day.dataset.date;
      if (dateInput) { dateInput.value = selected; markDateValue(); }
      say('');
      render();
      preload(selected);
    }
  });

  // 빈 날짜 칸은 CSS가 "날짜 선택" 안내를 얹고, 값이 생기면 날짜를 보여준다
  function markDateValue() {
    if (!dateInput) return;
    const on = !!dateInput.value;
    dateInput.classList.toggle('has-value', on);
    dateInput.parentElement && dateInput.parentElement.classList.toggle('has-value', on);
  }
  if (dateInput) {
    dateInput.max = ymd(today);
    markDateValue();
    dateInput.addEventListener('input', markDateValue);
    dateInput.addEventListener('change', markDateValue);
    dateInput.addEventListener('change', () => {
      selected = dateInput.value || null;
      say('');
      render();
      preload(selected);
    });
  }

  btn.addEventListener('click', async () => {
    const date = selected || (dateInput && dateInput.value);
    if (!date) { say(T.pick); return; }

    if (timesEl.firstChild) { timesEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }

    // 팝업 차단을 피하려면 클릭과 같은 흐름에서 창을 먼저 열어야 한다.
    // 주소는 폴더를 확인한 뒤에 넣는다.
    const win = window.open('', '_blank');

    const btnLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = T.loading;
    say('');

    try {
      const data = await lookup(date);
      if (showTimes(data)) { if (win) win.close(); return; }
      if (!data.folderId) {
        delete cache[date];
        if (win) win.close();
        say(T.none);
        return;
      }

      const url = folderUrl(data.folderId);
      if (win) win.location = url; else location.href = url;
    } catch (err) {
      console.error(err);
      if (win) win.close();
      say(T.error);
    } finally {
      btn.disabled = false;
      btn.textContent = btnLabel;
    }
  });

  render();
  new MutationObserver(() => {
    render();
    say('');
    const q = timesEl.querySelector('p');
    if (q) q.textContent = T.which;
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
})();
