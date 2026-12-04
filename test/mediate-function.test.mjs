// 공개 데모의 Gemini 중재 함수(api/mediate.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { GET, mediateSample } from '../api/mediate.mjs';

test('returns the model answer only when its split matches the rules', async () => {
  let prompt;
  const good = await mediateSample({ model: 'm', generate: async (args) => { prompt = args; return { summary: 'ok', lines: [] }; } });
  assert.equal(good.model, 'm');
  assert.equal(good.raw.summary, 'ok');
  const { id, consumers } = prompt.schema.properties.lines.items.properties;
  const lines = id.enum.map((line) => ({ id: line, consumers: [consumers.items.enum[0]], reason: 'r', confidence: 0.9 }));
  const odd = await mediateSample({ model: 'm', generate: async () => ({ summary: 'x', lines }) });
  assert.equal(odd, null);
});

test('returns null when the model fails, and refuses query strings', async () => {
  assert.equal(await mediateSample({ model: 'm', generate: async () => { throw new Error('busy'); } }), null);
  const res = await GET(new Request('https://x.test/api/mediate?x=1'));
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('public demo page shows the model when the function answers, and rules when it does not', async () => {
  const realFetch = globalThis.fetch;
  let reply = () => new Response('not found', { status: 404 });
  globalThis.location = { href: 'https://x.test/demo/hsp.html', origin: 'https://x.test' };
  globalThis.fetch = async (url) => (assert.equal(url, '/api/mediate'), reply());
  try {
    const revise = async (file) => {
      await import(file);
      const room = '/api/hsp-demo/rooms/shared-receipt';
      const call = async (path, init) => (await fetch(path, { ...init, headers: { 'x-demo-user': 'b' } })).json();
      const { current } = await call(room);
      const body = JSON.stringify({ snapshotId: current.id, snapshotHash: current.hash });
      return (await call(`${room}/revise`, { method: 'POST', body })).current.mediation.source;
    };
    const stub = globalThis.fetch;
    assert.equal(await revise('../public/demo/hsp-boot.js'), 'rules');
    globalThis.fetch = stub;
    reply = () => Response.json({ model: 'gemini-3.5-flash', raw: { summary: 'ok', lines: [] } });
    assert.equal(await revise('../public/demo/hsp-boot.js?again'), 'gemini-3.5-flash');
  } finally {
    globalThis.fetch = realFetch;
    delete globalThis.location;
  }
});
