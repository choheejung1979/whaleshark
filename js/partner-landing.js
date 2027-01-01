// 제휴 리조트 랜딩(habagat·azalea·feliz·sample) — 투어 종류를 골라 예약폼으로 넘긴다.
// 외국인·필리핀인 인원은 예약폼에서 따로 받는다(한 예약에 섞을 수 있음).
// 가격은 reservation.html의 PRICES와 같아야 한다. 펠리즈는 data-discount로 10% 할인.
(function () {
  const me = document.currentScript;
  const FORM = me.dataset.form;                       // 예: 'habagat-form'
  const RATE = Number(me.dataset.discount || 0);      // 예: 0.10
  // 첫 화면만 보고 나갔다가 나중에 메인 사이트에서 예약해도 이 리조트 코드가 붙게 7일간 기억한다
  const CODE = (me.dataset.code || '').toUpperCase();
  if (CODE) {
    try { sessionStorage.setItem('ws_ref', CODE); localStorage.setItem('ws_ref_keep', JSON.stringify({ code: CODE, at: Date.now() })); } catch (_) {}
  }
  const PRICES = {
    PH:      { VF: 5820, F: 3300, R: 2520, T: 1620 },
    FOREIGN: { VF: 5820, F: 3600, R: 2820, T: 1920 }
  };
  const CHILD = { VF: [4820, 4820], F: [3000, 2700] };   // 소인(만 3~5세) [외국인, 필리핀인] — 예약폼 CHILD_PRICES 와 같아야 함
  // 언어 — 메인 사이트·예약폼과 같은 방식: 고른 언어(ws_lang)가 있으면 그것, 없으면 폰 언어
  const LANGS = ['ko', 'en', 'zh', 'ja', 'ru'];
  let LANG = null;
  try { LANG = localStorage.getItem('ws_lang'); } catch (_) {}
  const qLang = new URLSearchParams(location.search).get('lang');
  if (LANGS.includes(qLang)) { LANG = qLang; try { localStorage.setItem('ws_lang', qLang); } catch (_) {} }
  if (!LANGS.includes(LANG)) {
    const nav = (navigator.language || '').toLowerCase().slice(0, 2);
    LANG = LANGS.includes(nav) ? nav : 'en';
  }
  document.documentElement.lang = LANG;

  const JT = (meet, transfer, arrive, brief, watch, rinse, back, drop, h1, m30) => [['07:30 AM', meet, ''], ['09:00 AM', transfer, h1],
    ['09:30 AM', arrive, brief], ['10:00 AM', watch, m30], ['10:30 AM', rinse, ''], ['11:30 AM', back, h1], ['12:30 PM', drop, '']];
  const VT = (pick, pickN, transfer, arrive, brief, watch, rinse, back, drop, dropN, h1, m30) => [['Start', pick, pickN],
    ['+1h 30m', transfer, h1], ['+2h', arrive, brief], ['+2h 30m', watch, m30], ['+3h', rinse, ''], ['+4h', back, h1], ['+5h', drop, dropN]];

  const I18N = {
    en: {
      note: 'Your discount is applied automatically &mdash; nothing to enter.',
      h1: 'Whale Shark', sub: 'Swim with whale sharks in Libertad, Antique.<br>No feeding, no cages &mdash; wild encounters only.',
      per: 'Per person', off: (n) => `10% off for ${n} guests`, incH: 'What&rsquo;s included', infoH: 'Tour information', ttH: 'Timetable', cta: 'Book Now',
      choose: 'Choose your tour', filipino: 'Filipino', perUnit: '/ person', best: 'BEST',
      phNote: (p) => `Filipino guests: &#8369;${p} / person &middot; mixed groups welcome`, same: 'Same price for all guests', kid: (f, p) => `Children ages 3&ndash;5: &#8369;${f}${p !== f ? ` (Filipino &#8369;${p})` : ''}`,
      ttNote: 'Times may vary with sea and weather conditions.',
      pay: [['Payment', 'Online (Card &middot; GCash &middot; Maya &middot; QR Ph)'], ['Confirmation', 'E-voucher emailed right after payment']],
      VF: { name: 'VIP Fast Track', tag: 'Private vehicle · Photographer',
        inc: ['Entrance, viewing and environmental fees', 'Private vehicle pickup from your resort', 'Life vest, fins and snorkel mask', 'Luggage storage and drinking water', 'Professional underwater photographer', 'Fast Track &mdash; minimal waiting time'],
        info: [['Meeting point', 'Your resort lobby (private pickup)'], ['Pickup time', '06:30 / 08:30 AM'], ['Duration', 'About 5&ndash;6 hours<small>*May vary with sea and weather conditions</small>'], ['Group size', 'Minimum 2 guests']],
        ttHead: 'Pickup at 6:30 or 8:30 AM &middot; about 5 hours' },
      F: { name: 'Fast Track', tag: 'Most popular · All-inclusive',
        inc: ['Entrance, viewing and environmental fees', 'Round-trip land transfer', 'Life vest and fins', 'Luggage storage and drinking water', 'Underwater photos and video', 'Fast Track &mdash; minimal waiting time'],
        info: [['Meeting point', 'Jollibee Main Road, Boracay'], ['Meeting time', '07:30 / 09:00 AM'], ['Duration', 'About 5&ndash;6 hours<small>*May vary with sea and weather conditions</small>']] },
      R: { name: 'Regular Tour', tag: 'The essentials',
        inc: ['Entrance, viewing and environmental fees', 'Round-trip shared vehicle', 'Local guide', 'Life vest (fins not included)'],
        info: [['Meeting point', 'TGH The Grillhouse, Station 3<small>Next to 7-Eleven</small>'], ['Meeting time', '08:00 AM'], ['Not included', 'Underwater photos, Fast Track entry']],
        ttHead: '08:00 &ndash; 12:30 &middot; about 4.5 hours', meet: 'Meet at TGH The Grillhouse, Station 3', drop: 'Drop-off at TGH The Grillhouse, Station 3' },
      jHead: 'Depart 7:30 or 9:00 AM &middot; about 5 hours', jLate: 'The times above are for the 7:30 AM departure. The 9:00 AM departure runs 1 hour 30 minutes later.',
      jt: JT('Meet at Jollibee, Main Road', 'Transfer to Libertad', 'Arrive in Libertad', 'Briefing &amp; safety instructions', 'Whale shark watching', 'Quick freshwater rinse', 'Return to Boracay', 'Drop-off at Jollibee, Main Road', 'About 1 hour', 'About 20–30 minutes, may vary with conditions that day'),
      vt: VT('Hotel pickup', 'Private vehicle at your chosen time', 'Transfer to Libertad', 'Arrive in Libertad', 'Briefing &amp; safety instructions', 'Whale shark watching', 'Quick freshwater rinse', 'Return to Boracay', 'Hotel drop-off', 'Private vehicle back to your hotel', 'About 1 hour', 'About 20–30 minutes, may vary with conditions that day')
    },
    ko: {
      note: '할인은 자동으로 적용돼요 &mdash; 따로 입력할 필요 없어요.',
      h1: '고래상어', sub: '안티케 리베르타드에서 고래상어와 함께 수영하세요.<br>먹이 주기·가두리 없는 야생 그대로의 만남.',
      per: '1인 요금', off: (n) => `${n} 투숙객 10% 할인`, incH: '포함 사항', infoH: '투어 정보', ttH: '타임테이블', cta: '예약하기',
      choose: '투어 선택', filipino: '필리핀인', perUnit: '/ 1인', best: 'BEST',
      phNote: (p) => `필리핀인 손님: 1인 &#8369;${p} &middot; 외국인과 함께 예약 가능`, same: '모든 손님 같은 요금', kid: (f, p) => `소인 (만 3~5세): &#8369;${f}${p !== f ? ` (필리핀인 &#8369;${p})` : ''}`,
      ttNote: '바다·기상 상황에 따라 시간이 달라질 수 있습니다.',
      pay: [['결제 방식', '온라인 결제 (카드 &middot; GCash &middot; Maya &middot; QR Ph)'], ['예약 확정', '결제 즉시 이메일로 바우처 발송']],
      VF: { name: 'VIP 패스트트랙', tag: '단독 차량 · 전문 촬영',
        inc: ['입장료 · 관람료 · 환경보호세', '리조트 단독 차량 픽업', '구명조끼 · 오리발 · 스노클 마스크', '짐 보관 · 생수 제공', '전문 수중 포토그래퍼', 'Fast Track &mdash; 고래상어 대기 최소화'],
        info: [['미팅 장소', '리조트 로비 (단독 픽업)'], ['픽업 시간', '06:30 / 08:30 AM'], ['소요 시간', '약 5~6시간<small>*현장 상황에 따라 소요 시간이 달라질 수 있습니다</small>'], ['인원', '최소 2인']],
        ttHead: '오전 6:30·8:30 픽업 &middot; 약 5시간' },
      F: { name: '패스트트랙', tag: '가장 인기 · 올인클루시브',
        inc: ['입장료 · 관람료 · 환경보호세', '왕복 차량', '구명조끼 · 오리발 대여', '짐 보관 · 생수 제공', '수중 촬영 포함', 'Fast Track &mdash; 고래상어 대기 최소화'],
        info: [['미팅 장소', '졸리비 메인로드, 보라카이'], ['미팅 시간', '07:30 / 09:00 AM'], ['소요 시간', '약 5~6시간<small>*현장 상황에 따라 소요 시간이 달라질 수 있습니다</small>']] },
      R: { name: '레귤러 투어', tag: '기본 구성',
        inc: ['입장료 · 관람료 · 환경보호세', '왕복 공유 차량', '현지 가이드', '구명조끼 (오리발 불포함)'],
        info: [['미팅 장소', 'TGH 그릴하우스, 스테이션 3<small>세븐일레븐 옆</small>'], ['미팅 시간', '08:00 AM'], ['불포함', '수중 촬영, 패스트트랙 입장']],
        ttHead: '08:00 &ndash; 12:30 &middot; 약 4시간 30분', meet: '스테이션 3 TGH 그릴하우스 미팅', drop: '스테이션 3 TGH 그릴하우스 도착' },
      jHead: '오전 7:30·9:00 중 선택 &middot; 약 5시간', jLate: '위 시간표는 7:30 출발 기준이에요. 9:00 출발은 1시간 30분씩 늦춰집니다.',
      jt: JT('졸리비 메인로드 미팅', '리베르타드로 이동', '리베르타드 도착', '브리핑 · 안전 교육', '고래상어 관람', '간단한 샤워', '보라카이로 복귀', '졸리비 메인로드 도착', '약 1시간', '약 20분 ~ 약 30분 · 당일 현장 상황에 따라 달라질 수 있어요'),
      vt: VT('호텔 픽업', '선택한 시간에 단독 차량', '리베르타드로 이동', '리베르타드 도착', '브리핑 · 안전 교육', '고래상어 관람', '간단한 샤워', '보라카이로 복귀', '호텔 도착', '단독 차량으로 호텔까지', '약 1시간', '약 20분 ~ 약 30분 · 당일 현장 상황에 따라 달라질 수 있어요')
    },
    zh: {
      note: '折扣自动生效 &mdash; 无需输入任何代码。',
      h1: '鲸鲨', sub: '在安蒂克省利伯塔德与鲸鲨同游。<br>不投喂、无围栏 &mdash; 纯野生相遇。',
      per: '每人价格', off: (n) => `${n} 住客享 9 折`, incH: '费用包含', infoH: '行程信息', ttH: '时间安排', cta: '立即预订',
      choose: '选择行程', filipino: '菲律宾人', perUnit: '/ 人', best: '热门',
      phNote: (p) => `菲律宾籍客人：每人 &#8369;${p} &middot; 可与外国人同单预订`, same: '所有客人同价', kid: (f, p) => `儿童（3&ndash;5岁）：&#8369;${f}${p !== f ? `（菲律宾籍 &#8369;${p}）` : ''}`,
      ttNote: '时间可能因海况和天气而变化。',
      pay: [['付款方式', '在线支付（银行卡 &middot; GCash &middot; Maya &middot; QR Ph）'], ['预订确认', '付款后立即通过邮件发送电子凭证']],
      VF: { name: 'VIP 快速通道', tag: '专车 · 专业摄影',
        inc: ['门票、观赏费及环保费', '度假村专车接送', '救生衣、脚蹼和浮潜面镜', '行李寄存及饮用水', '专业水下摄影师', '快速通道 &mdash; 减少排队等候'],
        info: [['集合地点', '您的度假村大堂（专车接送）'], ['接送时间', '06:30 / 08:30 AM'], ['行程时长', '约 5&ndash;6 小时<small>*可能因海况和天气而变化</small>'], ['人数', '最少 2 人']],
        ttHead: '上午 6:30 或 8:30 接送 &middot; 约 5 小时' },
      F: { name: '快速通道', tag: '最受欢迎 · 全包',
        inc: ['门票、观赏费及环保费', '往返陆路接送', '救生衣和脚蹼', '行李寄存及饮用水', '水下照片和视频', '快速通道 &mdash; 减少排队等候'],
        info: [['集合地点', '长滩岛主路 Jollibee'], ['集合时间', '07:30 / 09:00 AM'], ['行程时长', '约 5&ndash;6 小时<small>*可能因海况和天气而变化</small>']] },
      R: { name: '普通行程', tag: '基础套餐',
        inc: ['门票、观赏费及环保费', '往返拼车', '当地导游', '救生衣（不含脚蹼）'],
        info: [['集合地点', 'TGH The Grillhouse，S3<small>7-Eleven 旁</small>'], ['集合时间', '08:00 AM'], ['不包含', '水下摄影、快速通道入场']],
        ttHead: '08:00 &ndash; 12:30 &middot; 约 4.5 小时', meet: 'S3 TGH The Grillhouse 集合', drop: '抵达 S3 TGH The Grillhouse' },
      jHead: '上午 7:30 或 9:00 出发 &middot; 约 5 小时', jLate: '以上为7:30出发的时间表，9:00出发则顺延1小时30分钟。',
      jt: JT('主路 Jollibee 集合', '前往利伯塔德', '抵达利伯塔德', '说明及安全须知', '观赏鲸鲨', '简单冲洗', '返回长滩岛', '抵达主路 Jollibee', '约 1 小时', '约20–30分钟，视当天现场情况而定'),
      vt: VT('酒店接人', '在您选择的时间专车接送', '前往利伯塔德', '抵达利伯塔德', '说明及安全须知', '观赏鲸鲨', '简单冲洗', '返回长滩岛', '送回酒店', '专车送回您的酒店', '约 1 小时', '约20–30分钟，视当天现场情况而定')
    },
    ja: {
      note: '割引は自動で適用されます &mdash; 入力は不要です。',
      h1: 'ジンベエザメ', sub: 'アンティーケ州リベルタッドでジンベエザメと泳ごう。<br>餌付けなし・囲いなし &mdash; 野生そのままの出会い。',
      per: 'お一人様料金', off: (n) => `${n} ご宿泊の方 10% オフ`, incH: '料金に含まれるもの', infoH: 'ツアー情報', ttH: 'タイムテーブル', cta: '予約する',
      choose: 'ツアーを選択', filipino: 'フィリピン人', perUnit: '/ 名', best: '人気',
      phNote: (p) => `フィリピン国籍のお客様：お一人様 &#8369;${p} &middot; 外国人と一緒に予約可`, same: '全員同一料金', kid: (f, p) => `お子様（3〜5歳）：&#8369;${f}${p !== f ? `（フィリピン国籍 &#8369;${p}）` : ''}`,
      ttNote: '海況や天候により時間が変わる場合があります。',
      pay: [['お支払い', 'オンライン決済（カード &middot; GCash &middot; Maya &middot; QR Ph）'], ['予約確定', 'お支払い後すぐにEバウチャーをメール送信']],
      VF: { name: 'VIP ファストトラック', tag: '専用車 · 専属カメラマン',
        inc: ['入場料・観覧料・環境税', 'リゾートから専用車送迎', 'ライフジャケット・フィン・シュノーケルマスク', '荷物預かり・飲料水', 'プロの水中カメラマン', 'ファストトラック &mdash; 待ち時間を最小限に'],
        info: [['集合場所', 'ご宿泊リゾートのロビー（専用送迎）'], ['お迎え時間', '06:30 / 08:30 AM'], ['所要時間', '約5〜6時間<small>*海況や天候により変わる場合があります</small>'], ['人数', '2名様から']],
        ttHead: '午前6:30・8:30お迎え &middot; 約5時間' },
      F: { name: 'ファストトラック', tag: '一番人気 · オールインクルーシブ',
        inc: ['入場料・観覧料・環境税', '往復送迎', 'ライフジャケット・フィン', '荷物預かり・飲料水', '水中写真・動画', 'ファストトラック &mdash; 待ち時間を最小限に'],
        info: [['集合場所', 'ボラカイ メインロードのジョリビー'], ['集合時間', '07:30 / 09:00 AM'], ['所要時間', '約5〜6時間<small>*海況や天候により変わる場合があります</small>']] },
      R: { name: 'レギュラーツアー', tag: '基本プラン',
        inc: ['入場料・観覧料・環境税', '往復乗合車', '現地ガイド', 'ライフジャケット（フィンは別）'],
        info: [['集合場所', 'TGH The Grillhouse、ステーション3<small>セブンイレブン隣</small>'], ['集合時間', '08:00 AM'], ['含まれないもの', '水中撮影、ファストトラック入場']],
        ttHead: '08:00 &ndash; 12:30 &middot; 約4時間30分', meet: 'ステーション3 TGH The Grillhouseに集合', drop: 'ステーション3 TGH The Grillhouse到着' },
      jHead: '午前7:30・9:00から選択 &middot; 約5時間', jLate: '上記は7:30出発の場合です。9:00出発は1時間30分ずつ遅くなります。',
      jt: JT('メインロードのジョリビーに集合', 'リベルタッドへ移動', 'リベルタッド到着', '説明・安全講習', 'ジンベエザメ観賞', '簡単なシャワー', 'ボラカイへ戻る', 'メインロードのジョリビー到着', '約1時間', '約20〜30分・当日の状況により変わることがあります'),
      vt: VT('ホテルお迎え', 'ご希望の時間に専用車で', 'リベルタッドへ移動', 'リベルタッド到着', '説明・安全講習', 'ジンベエザメ観賞', '簡単なシャワー', 'ボラカイへ戻る', 'ホテル到着', '専用車でホテルまで', '約1時間', '約20〜30分・当日の状況により変わることがあります')
    },
    ru: {
      note: 'Скидка применяется автоматически &mdash; ничего вводить не нужно.',
      h1: 'Китовые акулы', sub: 'Плавание с китовыми акулами в Либертаде (Антике).<br>Без кормления и клеток &mdash; только дикая природа.',
      per: 'Цена за человека', off: (n) => `Гостям ${n} скидка 10%`, incH: 'Что включено', infoH: 'Информация о туре', ttH: 'Расписание', cta: 'Забронировать',
      choose: 'Выберите тур', filipino: 'Филиппинцы', perUnit: '/ чел.', best: 'ХИТ',
      phNote: (p) => `Для граждан Филиппин: &#8369;${p} / чел. &middot; смешанные группы — можно`, same: 'Одна цена для всех', kid: (f, p) => `Дети 3&ndash;5 лет: &#8369;${f}${p !== f ? ` (граждане Филиппин &#8369;${p})` : ''}`,
      ttNote: 'Время может меняться в зависимости от моря и погоды.',
      pay: [['Оплата', 'Онлайн (карта &middot; GCash &middot; Maya &middot; QR Ph)'], ['Подтверждение', 'Электронный ваучер на почту сразу после оплаты']],
      VF: { name: 'VIP Fast Track', tag: 'Личный транспорт · Фотограф',
        inc: ['Входные, смотровые и экологические сборы', 'Личный трансфер от вашего отеля', 'Спасжилет, ласты и маска', 'Хранение багажа и питьевая вода', 'Профессиональный подводный фотограф', 'Fast Track &mdash; минимум ожидания'],
        info: [['Место встречи', 'Лобби вашего отеля (личный трансфер)'], ['Время трансфера', '06:30 / 08:30 AM'], ['Длительность', 'Около 5&ndash;6 часов<small>*Зависит от моря и погоды</small>'], ['Группа', 'Минимум 2 человека']],
        ttHead: 'Трансфер в 6:30 или 8:30 &middot; около 5 часов' },
      F: { name: 'Fast Track', tag: 'Самый популярный · Всё включено',
        inc: ['Входные, смотровые и экологические сборы', 'Трансфер туда и обратно', 'Спасжилет и ласты', 'Хранение багажа и питьевая вода', 'Подводные фото и видео', 'Fast Track &mdash; минимум ожидания'],
        info: [['Место встречи', 'Jollibee, Main Road, Боракай'], ['Время встречи', '07:30 / 09:00 AM'], ['Длительность', 'Около 5&ndash;6 часов<small>*Зависит от моря и погоды</small>']] },
      R: { name: 'Обычный тур', tag: 'Базовый вариант',
        inc: ['Входные, смотровые и экологические сборы', 'Общий трансфер туда и обратно', 'Местный гид', 'Спасжилет (ласты не включены)'],
        info: [['Место встречи', 'TGH The Grillhouse, Station 3<small>Рядом с 7-Eleven</small>'], ['Время встречи', '08:00 AM'], ['Не включено', 'Подводная съёмка, вход Fast Track']],
        ttHead: '08:00 &ndash; 12:30 &middot; около 4,5 часов', meet: 'Встреча у TGH The Grillhouse, Station 3', drop: 'Высадка у TGH The Grillhouse, Station 3' },
      jHead: 'Отправление в 7:30 или 9:00 &middot; около 5 часов', jLate: 'Время указано для отправления в 7:30. При отправлении в 9:00 всё на 1 час 30 минут позже.',
      jt: JT('Встреча у Jollibee, Main Road', 'Переезд в Либертад', 'Прибытие в Либертад', 'Брифинг и инструктаж', 'Наблюдение за китовыми акулами', 'Быстрый душ', 'Возвращение на Боракай', 'Высадка у Jollibee, Main Road', 'Около 1 часа', 'Около 20–30 минут, зависит от условий в этот день'),
      vt: VT('Забор из отеля', 'Личный транспорт в выбранное время', 'Переезд в Либертад', 'Прибытие в Либертад', 'Брифинг и инструктаж', 'Наблюдение за китовыми акулами', 'Быстрый душ', 'Возвращение на Боракай', 'Возвращение в отель', 'Личный транспорт до вашего отеля', 'Около 1 часа', 'Около 20–30 минут, зависит от условий в этот день')
    }
  };
  const L = I18N[LANG];
  const ORDER = ['VF', 'F', 'R'];

  const h1em = document.querySelector('.masthead h1 em');
  const priceBlock = document.querySelector('.price-block');
  const incList = document.querySelector('.inc-list');
  const infoList = document.querySelector('.info-list');
  const cta = document.querySelector('.cta-btn');
  if (!priceBlock || !cta) return;

  const css = document.createElement('style');
  css.textContent = `
    .pl-pick { padding: 26px 0 0; }
    .pl-tours { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-bottom: 6px; }
    @media (max-width: 480px) { .pl-tours { grid-template-columns: 1fr; } .pl-tour { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 10px; } .pl-tour em { grid-row: 1 / span 2; grid-column: 2; margin-top: 0; text-align: right; } }
    .pl-tour { text-align: left; padding: 12px; border: 1.5px solid #e5e7eb; border-radius: 12px; background: #fff; cursor: pointer; font: inherit; color: #111; }
    .pl-tour b { display: block; font-size: .92rem; }
    .pl-tour { position: relative; }
    .pl-tour .pl-best { display: inline-block; margin: 0; position: absolute; top: -9px; right: 10px; background: #f59e0b; color: #fff; font-size: .62rem; font-weight: 800; letter-spacing: .8px; padding: 3px 8px; border-radius: 99px; box-shadow: 0 2px 6px rgba(245,158,11,.35); }
    .pl-tour span { display: block; font-size: .72rem; color: #999; margin-top: 2px; }
    .pl-tour em { display: block; font-style: normal; font-weight: 800; font-size: .9rem; margin-top: 6px; color: var(--pl-accent); }
    .pl-tour em small { display: block; font-weight: 600; font-size: .7rem; color: #999; }
    .pl-tt { margin-bottom: 32px; }
    .pl-tt-head { font-size: .86rem; font-weight: 700; color: #111; margin-bottom: 12px; }
    .pl-tt-row { display: grid; grid-template-columns: 74px 1fr; gap: 12px; position: relative; padding: 0 0 14px; }
    .pl-tt-row::before { content: ''; position: absolute; left: 85px; top: 6px; bottom: -6px; width: 2px; background: #eef0f3; }
    .pl-tt-row:last-child::before { display: none; }
    .pl-tt-row .t { font-size: .8rem; font-weight: 800; color: var(--pl-accent); padding-top: 1px; white-space: nowrap; }
    .pl-tt-row .d { padding-left: 14px; position: relative; font-size: .9rem; font-weight: 600; color: #222; }
    .pl-tt-row .d::before { content: ''; position: absolute; left: -7px; top: 5px; width: 10px; height: 10px; border-radius: 50%; background: #fff; border: 2px solid var(--pl-accent); }
    .pl-tt-row .d small { display: block; font-size: .76rem; color: #999; font-weight: 400; margin-top: 2px; }
    .pl-tt-note { font-size: .74rem; color: #aaa; margin-top: 2px; }
    .price-block .ph { margin-top: 6px; font-size: .86rem; color: #666; font-weight: 600; }
    .pl-tour.on { border-color: var(--pl-accent); box-shadow: 0 0 0 1px var(--pl-accent) inset; background: color-mix(in srgb, var(--pl-accent) 6%, #fff); }
    .pl-label { font-size: .7rem; font-weight: 700; color: #bbb; text-transform: uppercase; letter-spacing: 1.2px; margin: 0 0 10px; }
    .price-block .num s { font-size: 1.2rem; font-weight: 700; color: #bbb; margin-right: 10px; letter-spacing: 0; }`;
  document.head.appendChild(css);
  const accent = getComputedStyle(priceBlock.querySelector('.num') || priceBlock).color;
  document.documentElement.style.setProperty('--pl-accent', accent);

  // 고정 문구(HTML에 영어로 적힌 부분)도 언어에 맞춘다
  const $ = (s) => document.querySelector(s);
  const h1 = $('.masthead h1');
  if (h1 && h1.firstChild && h1.firstChild.nodeType === 3) h1.firstChild.textContent = L.h1;
  if ($('.masthead .sub')) $('.masthead .sub').innerHTML = L.sub;
  const perEl = $('.price-block .per');
  if (perEl) {
    const offEl = perEl.querySelector('.off');
    perEl.firstChild.textContent = L.per + ' ';
    if (offEl && me.dataset.name) offEl.textContent = L.off(me.dataset.name);
  }
  const shs = document.querySelectorAll('p.sh');
  if (shs[0]) shs[0].innerHTML = L.incH;
  if (shs[1]) shs[1].innerHTML = L.infoH;
  cta.textContent = L.cta;
  if ($('.price-block .note')) $('.price-block .note').innerHTML = L.note;

  const fmt = (n) => n.toLocaleString('en-US');
  const sale = (base) => (RATE ? Math.round(base * (1 - RATE)) : base);

  const pick = document.createElement('div');
  pick.className = 'pl-pick';
  pick.innerHTML = `
    <p class="pl-label">${L.choose}</p>
    <div class="pl-tours">${ORDER.map((k) => `<button type="button" class="pl-tour" data-tour="${k}">${k === 'F' ? `<span class="pl-best">${L.best}</span>` : ''}<b>${L[k].name}</b><span>${L[k].tag}</span><em></em></button>`).join('')}</div>`;
  priceBlock.parentNode.insertBefore(pick, priceBlock);

  const q = new URLSearchParams(location.search);
  let tour = ORDER.includes((q.get('tour') || '').toUpperCase()) ? q.get('tour').toUpperCase() : 'F';
  // 타임테이블 칸 — 'Tour information' 아래
  const tt = document.createElement('div');
  if (infoList) {
    const h = document.createElement('p');
    h.className = 'sh';
    h.textContent = L.ttH;
    infoList.insertAdjacentElement('afterend', h);
    tt.className = 'pl-tt';
    h.insertAdjacentElement('afterend', tt);
  }
  // 레귤러 미팅 장소 사진 — 'Tour information' 바로 위
  let tgh = null;
  if (infoList) {
    tgh = document.createElement('a');
    tgh.href = 'https://maps.app.goo.gl/etUbeCRerXFciSaD6';
    tgh.target = '_blank';
    tgh.rel = 'noopener';
    tgh.style.cssText = 'display:none;margin:0 0 12px;';
    tgh.innerHTML = '<img src="/assets/tgh-meeting.webp" alt="TGH The Grillhouse Sportsbar, Station 3, Boracay" width="1200" height="570" loading="lazy" style="display:block;width:100%;height:auto;border-radius:12px;">';
    infoList.insertAdjacentElement('beforebegin', tgh);
  }
  const ph = document.createElement('div');
  ph.className = 'ph';
  priceBlock.querySelector('.num').insertAdjacentElement('afterend', ph);

  function render() {
    const t = L[tour];
    const base = PRICES.FOREIGN[tour];
    const basePH = PRICES.PH[tour];
    if (h1em) h1em.textContent = t.name;
    pick.querySelectorAll('.pl-tour').forEach((b) => {
      const k = b.dataset.tour;
      b.classList.toggle('on', k === tour);
      b.querySelector('em').innerHTML = '₱' + fmt(sale(PRICES.FOREIGN[k])) +
        (PRICES.PH[k] !== PRICES.FOREIGN[k] ? `<small>${L.filipino} ₱${fmt(sale(PRICES.PH[k]))}</small>` : '');
    });
    priceBlock.querySelector('.num').innerHTML = (RATE ? `<s>&#8369;${fmt(base)}</s>` : '') + `<sup>&#8369;</sup>${fmt(sale(base))}<sub>${L.perUnit}</sub>`;
    ph.innerHTML = (basePH !== base ? L.phNote(fmt(sale(basePH))) : L.same) + (CHILD[tour] ? '<br>' + L.kid(...CHILD[tour].map((n) => fmt(sale(n)))) : '');
    if (incList) incList.innerHTML = t.inc.map((s) => `<li><span class="dot"></span>${s}</li>`).join('');
    if (tgh) tgh.style.display = tour === 'R' ? '' : 'none';
    if (infoList) infoList.innerHTML = [...t.info, ...L.pay].map(([k, v]) => `<div class="info-row"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('');
    const T = tour === 'VF' ? { head: L.VF.ttHead, rows: L.vt }
      : tour === 'R' ? { head: L.R.ttHead, rows: [['08:00 AM', L.R.meet, ''], ...L.jt.slice(1, -1), ['12:30 PM', L.R.drop, '']] }   // 레귤러는 TGH 그릴하우스 08:00 미팅, 해산도 TGH
      : { head: L.jHead, rows: L.jt, late: L.jLate };
    tt.innerHTML = `<div class="pl-tt-head">${T.head}</div>` +
      T.rows.map(([t, d, n]) => `<div class="pl-tt-row"><span class="t">${t}</span><span class="d">${d}${n ? `<small>${n}</small>` : ''}</span></div>`).join('') +
      `<div class="pl-tt-note">${T.late ? T.late + '<br>' : ''}${L.ttNote}</div>`;
    cta.href = `${FORM}?tour=${tour}`;
  }
  pick.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !b.dataset.tour) return;
    tour = b.dataset.tour;
    render();
  });
  render();
})();
