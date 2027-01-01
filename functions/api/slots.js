// 고래상어 슬롯: 남은 자리는 회사 ERP(고래상어 관리 → 슬롯 설정)가 셈. 여기는 그대로 전달만 한다 (사장님 2026-12-30)
const API = (env) => env.SLOTS_API || 'https://boracay-erp.pages.dev/api/ws-slots';
const out = (o) => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
async function ask(url, init) {
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error('ERP ' + r.status);
  return r.json();
}
export async function onRequestGet({ request, env }) {
  try { return out(await ask(API(env) + '/open?k=' + encodeURIComponent((new URL(request.url).searchParams.get('k') || '').slice(0, 40)))); } catch (e) { return out({ error: 'unavailable' }); }
}
export async function onRequestPost({ request, env }) {
  try {
    const b = await request.json();
    const body = JSON.stringify({ k: b.k, date: b.date, tour: b.tour, time: b.time, pax: b.pax, name: b.name });
    return out(await ask(API(env) + '/hold', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }));
  } catch (e) { return out({ error: 'unavailable' }); }
}
