// hsp-demo.js보다 먼저 돌며 /api/hsp-demo 요청을 브라우저 안의 데모 서버로 돌린다.
import { createHspBrowserServer } from './hsp-server.js';

const realFetch = globalThis.fetch.bind(globalThis);
// 중재만 서버의 Gemini에 묻는다(api/mediate.mjs). 함수가 없거나 늦으면 던져서 규칙으로 중재하게 한다
const gemini = {
  model: null,
  async generate() {
    const res = await realFetch('/api/mediate', { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`mediate HTTP ${res.status}`);
    const { model, raw } = await res.json();
    gemini.model = model;
    return raw;
  },
};
const handle = createHspBrowserServer({ gemini });
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/hsp-demo/')) return realFetch(input, init);
  const out = await handle(init.method ?? 'GET', url.pathname, init.headers?.['x-demo-user'], init.body);
  return new Response(JSON.stringify(out.body), { status: out.status, headers: { 'content-type': 'application/json' } });
};
