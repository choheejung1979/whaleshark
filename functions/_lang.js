// 한국어 주소(메인·투어 상세)로 들어온 손님을 언어에 맞는 페이지로 보낸다.
// 고른 언어(쿠키 ws_lang)가 먼저, 없으면 브라우저의 첫 번째 언어.
// 언어를 안 밝히는 구글 로봇과 검색·미리보기 로봇은 한국어 페이지를 그대로 본다.
const BOT = /bot|crawl|spider|slurp|yeti|daum|facebookexternalhit|kakaotalk-scrap|whatsapp|telegram|preview|lighthouse/i;
const LANGS = ['ko', 'en', 'ja', 'zh', 'ru'];

export async function byLanguage({ request, next }) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return next();
  if (BOT.test(request.headers.get('User-Agent') || '')) return next();
  const picked = (/(?:^|;\s*)ws_lang=(\w+)/.exec(request.headers.get('Cookie') || '') || [])[1];
  const first = (request.headers.get('Accept-Language') || '').trim().slice(0, 2).toLowerCase();
  let lang = LANGS.includes(picked) ? picked : first;
  if (!/^[a-z]{2}$/.test(lang) || lang === 'ko') return next();
  if (!LANGS.includes(lang)) lang = 'en';
  const u = new URL(request.url);
  return new Response(null, {
    status: 302,
    headers: { Location: '/' + lang + u.pathname + u.search, 'Cache-Control': 'private, no-store', Vary: 'Accept-Language, Cookie' }
  });
}
