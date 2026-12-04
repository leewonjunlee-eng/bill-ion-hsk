// 공개 데모(public/demo/hsp.html)의 중재를 Gemini에 묻는 Vercel 함수. 키는 서버에만 있다.
// 입력을 받지 않고 데모의 고정된 샘플만 보낸다. 실패하면 화면이 규칙으로 중재한다.
import { createGemini } from '../src/gemini.mjs';
import { createHspBrowserServer } from '../public/demo/hsp-server.js';

const MODELS = ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];
const ROOM = '/api/hsp-demo/rooms/shared-receipt';

async function revisedShares(gemini) {
  const handle = createHspBrowserServer({ gemini });
  const { current } = (await handle('GET', ROOM, 'b')).body;
  const revised = await handle('POST', `${ROOM}/revise`, 'b', JSON.stringify({ snapshotId: current.id, snapshotHash: current.hash }));
  return JSON.stringify(revised.body.current?.shares);
}

// → { model, raw }. 응답이 없거나 분담이 규칙과 다르면 null
export async function mediateSample(gemini) {
  let raw = null;
  const shares = await revisedShares({ model: gemini.model, generate: async (args) => (raw = await gemini.generate(args)) });
  return raw && shares === await revisedShares(null) ? { model: gemini.model, raw } : null;
}

export async function GET(request) {
  const fail = (status, error) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });
  if (new URL(request.url, 'http://localhost').search) return fail(400, 'NO_QUERY'); // 쿼리로 캐시를 피해 호출 한도를 쓰지 못하게
  const key = process.env.GEMINI_API_KEY;
  if (!key) return fail(503, 'NO_KEY');
  for (const model of MODELS) {
    const out = await mediateSample(createGemini({ key, model }));
    if (out) return Response.json(out, { headers: { 'cache-control': 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400, stale-if-error=86400' } });
  }
  return fail(502, 'MEDIATION_UNAVAILABLE');
}
