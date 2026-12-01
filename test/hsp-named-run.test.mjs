import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openHspDemoStore } from '../src/payments/hsp-demo-store.mjs';

test('named live rehearsals preserve prior receipts and reopen the selected run', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'bill-ion-runs-'));
  const file = path.join(dir, 'receipts.sqlite');
  const stores = [];
  const open = name => {
    const store = openHspDemoStore(file, name);
    stores.push(store);
    return store;
  };
  try {
    const original = open();
    const first = open('dec01-first');
    const second = open('dec01-second');
    for (const store of [original, first, second]) {
      assert.equal(store.read(), null);
      store.change(() => ({}), state => { state.label = store.qaRoomId; });
    }
    assert.equal(open().read().label, 'shared-receipt');
    assert.equal(open('dec01-first').read().label, 'shared-receipt-dec01-first');
    assert.equal(open('dec01-second').read().label, 'shared-receipt-dec01-second');
    assert.throws(() => open('../dec01'), /INVALID_HSP_RUN_NAME/);
  } finally {
    for (const store of stores) store.close();
    await rm(dir, { recursive: true });
  }
});
