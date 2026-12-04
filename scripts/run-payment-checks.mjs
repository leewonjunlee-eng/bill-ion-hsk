// Runs attack and failure cases against the real payment code and reports what it returned. --write saves it for the evidence page.
// No funds move: wallets are throwaway and the HSP gateway is a stub. Usage: node scripts/run-payment-checks.mjs [--write]
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const R = new URL('../', import.meta.url), src = (p) => import(new URL(`src/${p}`, R));
const { Wallet } = createRequire(new URL('package.json', R))('ethers');
const { createApp } = await src('app.mjs'), { MemoryStore } = await src('store/memory.mjs');
const { coversDecrease, snapshotHash } = await src('payments/hsp-demo.mjs');
const { validateHspSigningRequest } = await src('payments/hsp-signing-policy.mjs');
const { describeHspQaApproval, verifyHspQaApproval } = await src('payments/hsp-qa-approval.mjs');
const { createHspQaOrder, openHspQaOrders } = await src('payments/hsp-qa-order.mjs');
const { submitHspQaPayment } = await src('payments/hsp-qa-submit.mjs');

const results = [];
// sent: how many orders or payments really went out, so the page can count duplicates
const record = (group, name, expected, actual, sent) => results.push({ group, name, expected: String(expected), actual: String(actual), pass: String(actual) === String(expected), sent });
const reason = (fn) => { try { fn(); return 'ALLOWED'; } catch (e) { return e.message; } };

// 1. HTTP server
let orders = 0;
const server = createApp({ store: new MemoryStore(), env: { DEV_SEED: '1', BILLION_HSP_DEMO: '1' }, createMockOrder: async ({ id }) => { orders++; return { id: `mock-${id}` }; } });
server.listen(0, '127.0.0.1'); await once(server, 'listening');
const room = '/api/hsp-demo/rooms/shared-receipt';
const req = async (path, uid, body) => {
  const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-demo-user': uid, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  return { status: r.status, data: await r.json() };
};
const pay = (s, uid = 'b', extra = {}) => req(`${room}/payments`, uid, { snapshotId: s.id, snapshotHash: s.hash, edgeId: 'b-to-a', ...extra });
const code = ({ status, data }) => `${status} ${data.error ?? data.status}`;
const v1 = (await req(room, 'b')).data.current;
await req(`${room}/snapshots/v1/decrease-consent`, 'b', { snapshotHash: v1.hash });
const v2 = (await req(`${room}/revise`, 'b', { snapshotId: v1.id, snapshotHash: v1.hash })).data.current;
await req(`${room}/snapshots/v2/propose`, 'a', { snapshotHash: v2.hash });
const state = (await req(room, 'b')).data;
const consent = (automatic) => (automatic ? 'Approved by B’s policy' : 'Needs direct approval');
record('consent', 'B pays less', consent(true), consent(state.approvalSources.b === 'decrease'));
record('consent', 'C pays more', consent(false), consent(state.approvals.includes('c')));
record('blocked', 'Pay with the old version', '409 STALE_SNAPSHOT', code(await pay(v1)));
record('blocked', 'Pay before C approves', '409 APPROVALS_MISSING', code(await pay(v2)));
record('blocked', 'Changed split contents', '409 HASH_MISMATCH', code(await pay({ ...v2, hash: v1.hash })));
record('blocked', 'Own amount added to the request', '400 INVALID_FIELDS', code(await pay(v2, 'b', { amount: '999' })));
record('blocked', 'Someone other than B pays', '403 PAYER_REQUIRED', code(await pay(v2, 'a')));
record('blocked', 'C approves the old version', '409 STALE_SNAPSHOT', code(await req(`${room}/snapshots/v1/approvals`, 'c', { snapshotHash: v1.hash })));
record('blocked', 'Pay with someone else’s payment line', '409 EDGE_NOT_PAYABLE', code(await pay(v2, 'b', { edgeId: 'c-to-a' })));
record('blocked', 'B sends the new split in A’s place', '403 PROPOSER_REQUIRED', code(await req(`${room}/snapshots/v2/propose`, 'b', { snapshotHash: v2.hash })));
record('blocked', 'Split changed again after it was sent', '409 REVISION_LOCKED', code(await req(`${room}/revise`, 'b', { snapshotId: v2.id, snapshotHash: v2.hash })));
record('blocked', 'Outsider tries to pay', '404 ROOM_NOT_FOUND', code(await pay(v2, 'outsider')));
record('control', 'Orders created by blocked attempts', 0, orders);
const { hash: _, ...edited } = structuredClone(v2);
edited.mediation.evidence[1].detail = 'B left at 21:00';
record('consent', 'Evidence changed after it was shown', '409 HASH_MISMATCH', code(await req(`${room}/snapshots/v2/approvals`, 'c', { snapshotHash: snapshotHash(edited) })));
await req(`${room}/snapshots/v2/approvals`, 'c', { snapshotHash: v2.hash });
const many = await Promise.all(Array.from({ length: 20 }, () => pay(v2)));
record('recovery', '20 identical payment requests at once', '20 answered, 1 order created', `${many.filter((r) => r.status < 300).length} answered, ${orders} order created`, orders);
server.close(); server.closeAllConnections();

// 2. Policy scope
const change = (fn) => { const s = structuredClone(v2); fn(s); return coversDecrease(v1, s, 'b'); };
record('consent', 'New item added to the bill', consent(false), consent(change((s) => s.lines.push({ ...s.lines[0], id: 'new' }))));
record('consent', 'Payee changed', consent(false), consent(change((s) => { s.payment.payee = 'c'; })));
record('consent', 'Change sent without evidence', consent(false), consent(change((s) => { s.mediation.evidence = []; })));
record('consent', 'Currency changed', consent(false), consent(change((s) => { s.payment.token = 'OTHER'; })));
record('consent', 'Item price changed', consent(false), consent(change((s) => { s.lines[0].halfUnits += 2; })));
record('consent', 'Deadline extended', consent(false), consent(change((s) => { s.expiresAt = '2099-01-01T00:00:00.000Z'; })));
record('consent', 'Rule used on another receipt', consent(false), consent(change((s) => { s.roomId = 'other'; })));

// 3. Signing request, missing signature, lost replies (throwaway wallets, stub gateway)
const now = Date.now() - (Date.now() % 1000), [A, B, C] = [0, 1, 2].map(() => Wallet.createRandom());
const addr = (d) => '0x' + d.repeat(40), rev = '0x' + 'a'.repeat(64);
const terms = { payer: B.address, payee: A.address, token: addr('3'), chainId: 133, domainName: 'USDC', domainVersion: '2', atomicAmount: '20000', validUntil: new Date(now + 600000).toISOString(), paymentRequestId: 'order-a' };
const f = (l) => l.map(([name, type]) => ({ name, type }));
const fixture = () => {
  const message = { from: B.address, to: A.address, value: '20000', validAfter: '0', validBefore: String(now / 1000 + 450), nonce: '0x' + 'a'.repeat(64) };
  const payment_payload = { x402Version: 2, accepted: { scheme: 'exact', network: 'eip155:133', amount: '20000', asset: terms.token, payTo: A.address, extra: { protocol: 'eip3009', name: 'USDC', version: '2' } }, payload: { signature: '', authorization: { ...message } } };
  return { payment_request_id: 'order-a', payer: B.address, pay_to: A.address, token_total_raw: '20000', quote_expires_at: new Date(now + 200000).toISOString(), cart_hash: 'b'.repeat(64),
    eip712: { primaryType: 'TransferWithAuthorization', domain: { name: 'USDC', version: '2', chainId: '0x85', verifyingContract: terms.token }, message,
      types: { EIP712Domain: f([['name', 'string'], ['version', 'string'], ['chainId', 'uint256'], ['verifyingContract', 'address']]), TransferWithAuthorization: f([['from', 'address'], ['to', 'address'], ['value', 'uint256'], ['validAfter', 'uint256'], ['validBefore', 'uint256'], ['nonce', 'bytes32']]) } },
    payment_payload, payment_mandate_contents: { payment_response: { request_id: 'order-a', details: { payment_payload: Buffer.from(JSON.stringify(payment_payload)).toString('base64') } } } };
};
const tamper = (fn) => { const p = fixture(); fn(p.eip712.message, p); return reason(() => validateHspSigningRequest(p, terms, now)); };
record('control', 'Untouched payment request is allowed', 'ALLOWED', tamper(() => {}));
record('blocked', 'Amount changed before signing', 'HSP_SIGNING_TERMS_MISMATCH', tamper((m) => { m.value = '30000'; }));
record('blocked', 'Payee changed before signing', 'HSP_SIGNING_TERMS_MISMATCH', tamper((m) => { m.to = C.address; }));
record('blocked', 'Chain changed before signing', 'HSP_SIGNING_DOMAIN_MISMATCH', tamper((m, p) => { p.eip712.domain.chainId = '0x1'; }));
record('blocked', 'Token contract changed before signing', 'HSP_SIGNING_DOMAIN_MISMATCH', tamper((m, p) => { p.eip712.domain.verifyingContract = addr('9'); }));
record('blocked', 'Validity period extended before signing', 'HSP_SIGNING_WINDOW_MISMATCH', tamper((m) => { m.validBefore = String(now / 1000 + 86400); }));
record('blocked', 'Quote amount changed', 'HSP_QUOTE_MISMATCH', tamper((m, p) => { p.token_total_raw = '30000'; }));
record('blocked', 'Hidden payload differs from what is shown', 'HSP_ENCODED_PAYLOAD_MISMATCH', tamper((m, p) => { p.payment_mandate_contents.payment_response.details.payment_payload = Buffer.from('{"x402Version":2}').toString('base64'); }));
const manifest = { roomId: 'run', version: 2, snapshotCommitment: rev, participants: [A, B, C].map((w) => w.address), chainId: 133, payer: B.address, payee: A.address, token: terms.token, merchantName: 'Bill:ION', atomicAmount: '20000', validUntil: terms.validUntil };
const { message } = describeHspQaApproval(manifest), sigs = await Promise.all([A, B, C].map((w) => w.signMessage(message)));
record('control', 'Three signatures are accepted', 'ALLOWED', reason(() => verifyHspQaApproval(manifest, sigs, now)));
record('blocked', 'Only two of three signatures', 'HSP_ALL_APPROVALS_REQUIRED', reason(() => verifyHspQaApproval(manifest, sigs.slice(0, 2), now)));

const verify = (m, s, t = now) => reason(() => verifyHspQaApproval(m, s, t));
record('blocked', 'One person signs twice', 'HSP_ALL_APPROVALS_REQUIRED', verify(manifest, [sigs[0], sigs[0], sigs[1]]));
record('blocked', 'Signatures reused for another amount', 'HSP_ALL_APPROVALS_REQUIRED', verify({ ...manifest, atomicAmount: '30000' }, sigs));
record('blocked', 'Signatures reused for another version', 'HSP_ALL_APPROVALS_REQUIRED', verify({ ...manifest, version: 3 }, sigs));
record('blocked', 'Expired signatures', 'HSP_APPROVAL_MANIFEST_EXPIRED', verify(manifest, sigs, now + 600000));

const store = openHspQaOrders(':memory:'); let creates = 0;
const approval = { chainId: 133, payer: B.address, payee: A.address, token: terms.token, revisionCommitment: '0x' + 'd'.repeat(64), merchantName: 'Bill:ION', atomicAmount: '20000', validUntil: terms.validUntil };
const call = async (m) => { if (m === 'get_chain_config') return { networks: [{ chain_id: 133, name: 'hashkey-testnet', is_testnet: true }], tokens: [{ address: terms.token, chain_id: 133, symbol: 'USDC', payment_protocol: 'eip3009', decimals: 6 }] }; creates++; throw new Error('reply lost'); };
const opt = { call, rpc: async (m) => (m === 'eth_chainId' ? '0x85' : '0x20'), store, approval, clock: () => now };
let last; for (let i = 0; i < 3; i++) last = await createHspQaOrder(opt);
record('recovery', 'Order reply lost, then tried 3 times', '1 order sent (UNKNOWN)', `${creates} order sent (${last.status})`, creates);
const order = { ...terms, flowId: 'flow-a', merchantName: 'Bill:ION', revisionCommitment: rev, status: 'ORDER_CREATED' }, prepared = fixture();
store.reserve({ ...order, status: 'CREATING' }); store.transition(order, 'CREATING');
const typed = validateHspSigningRequest(prepared, order, now);
const signature = await B.signTypedData(typed.domain, { [typed.primaryType]: typed.types[typed.primaryType] }, typed.message);
let submits = 0;
const gateway = async (m) => {
  if (m === 'finalize_payment') { const p = structuredClone(prepared.payment_payload); p.payload.signature = signature; return { payment_mandate_json: JSON.stringify({ payment_mandate: { payment_mandate_contents: { payment_response: { request_id: 'order-a', details: { payment_payload: Buffer.from(JSON.stringify(p)).toString('base64') } } } } }) }; }
  submits++; throw new Error('reply lost');
};
for (let i = 0; i < 3; i++) last = await submitHspQaPayment({ call: gateway, store, revision: rev, prepared, signature, clock: () => now });
record('recovery', 'Payment reply lost, then tried 3 times', '1 payment sent (SUBMISSION_UNRESOLVED)', `${submits} payment sent (${last.status})`, submits);
store.close();

if (process.argv.includes('--write')) writeFileSync(new URL('public/demo/payment-checks.json', R), JSON.stringify({ ranAt: new Date().toISOString(), note: 'Local run of the real code. Wallets are throwaway, the HSP gateway is a stub, no funds moved.', results }, null, 2));
console.log(JSON.stringify(results, null, 2));
process.exitCode = results.every((r) => r.pass) ? 0 : 1;
