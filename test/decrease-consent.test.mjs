import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/store/memory.mjs';
import { createOrchestrator } from '../src/agents/orchestrator.mjs';
import { invoiceScope, isCoveredInvoice } from '../src/agents/decrease-consent.mjs';

const members = ['a', 'b', 'c'];
const room = { id: 'dinner', host: 'a', version: 1, members: members.map((uid) => ({ uid, name: uid.toUpperCase() })) };
const item = (id, unit, time) => ({ id, name: id, unit, qty: 1, time, tags: ['나눠 먹는 안주'] });
const expense = {
  id: 'receipt', roomId: room.id, payer: 'a', currency: 'KRW', title: 'Dinner', method: 'card',
  date: '2026-11-30', time: '22:00', present: members, split: 'equal',
  items: [item('meal', 6000, '19:00'), item('extra', 3000, '21:00')],
};

test('ordinary room asks only the member with a higher bill after a scoped dispute', async () => {
  const store = new MemoryStore();
  await store.put('rooms', room);
  await store.put('expenses', expense);
  await store.put('agents', { id: 'a', rules: { onDispute: 'ask' } });
  await store.put('agents', { id: 'c', rules: { autoAccept: 10000 } });
  const orchestrator = createOrchestrator({ store, evidenceFor: async () => [] });
  await orchestrator.sendInvoices(room.id, 'a');
  const invoice = (v, uid) => store.get('invoices', `dinner:v${v}:${uid}`);
  assert.equal((await invoice(1, 'b')).status, 'asked');
  assert.equal((await invoice(1, 'c')).status, 'accepted');
  await orchestrator.answerInvoice(room.id, 'dinner:v1:b', 'b', {
    decision: 'dispute', expenseId: expense.id, claim: 'I missed the last order', allowDecrease: true,
  });
  const [dispute] = await store.list('disputes', { roomId: room.id });
  await orchestrator.mediate(room.id, dispute.id, 'a');
  const result = await orchestrator.revise(room.id, dispute.id, 'a', {
    rev: 0, alloc: { meal: members, extra: ['a', 'c'] },
  });
  assert.equal(result.status, 'resolved');
  assert.deepEqual(result.agreedBy, ['a', 'b']);
  assert.equal((await invoice(2, 'a')).status, 'accepted');
  assert.equal((await invoice(2, 'b')).owed, 2000);
  assert.equal((await invoice(2, 'b')).status, 'accepted');
  assert.match((await invoice(2, 'b')).reasons[0], /lower share/);
  assert.equal((await invoice(2, 'c')).owed, 3500);
  assert.equal((await invoice(2, 'c')).status, 'asked');
  assert.deepEqual(await store.list('transfers', { roomId: room.id }), []);
  await orchestrator.answerInvoice(room.id, 'dinner:v2:c', 'c', { decision: 'accept' });
  assert.deepEqual((await store.list('transfers', { roomId: room.id })).map((t) => t.amount).sort(), [2000, 3500]);
});

test('same-receipt permission excludes changed identity, any new personal line, a new recipient and later versions', () => {
  const source = invoiceScope(room, [expense], 'b');
  const revised = { ...expense, split: 'items', alloc: { meal: { consumers: members }, extra: { consumers: ['a', 'c'] } } };
  const next = invoiceScope({ ...room, version: 2 }, [revised], 'b');
  assert.equal(isCoveredInvoice(source, next), true);
  for (const mismatch of [
    { roomId: 'other' }, { uid: 'c' }, { version: 3 }, { owed: source.owed },
    { receipt: invoiceScope(room, [{ ...expense, payer: 'c' }], 'b').receipt },
    { lines: [...next.lines, 'new'] }, { payments: [{ to: 'c', amount: 1 }] },
    { payments: [{ to: 'a', amount: 3001 }] },
  ]) assert.equal(isCoveredInvoice(source, { ...next, ...mismatch }), false);
});
