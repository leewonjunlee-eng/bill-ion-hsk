const endpoint = '/api/hsp-demo/rooms/shared-receipt';
const get = (id) => document.getElementById(id);
const messages = {
  STALE_SNAPSHOT: 'Blocked. The old draft can no longer create an order.',
  APPROVALS_MISSING: 'Blocked. Someone has not approved the current split yet.',
  DISPUTE_OPEN: 'Review B’s dispute before preparing an order.',
  SNAPSHOT_EXPIRED: 'This split has expired.',
  MEDIATION_UNUSABLE: 'The agent’s proposal could not be applied. The draft is still current.',
  ROOM_NOT_FOUND: 'The local mock payment feature is turned off.',
};
// Display only: one receipt unit reads as $10. Hashes and payment terms keep the original values.
const usd = (halfUnits) => '$' + halfUnits * 5;
let state;
let busy = false;

function node(tag, text) {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

async function request(path, actor, body) {
  const response = await fetch(endpoint + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-demo-user': actor, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const value = await response.json();
  if (body) {
    const row = document.createElement('li');
    row.append(node('code', actor.toUpperCase() + ' · POST ' + path), node('strong', response.status + ' ' + (response.ok ? 'Accepted' : value.error)));
    row.dataset.result = response.ok ? 'ok' : 'blocked';
    get('log').prepend(row);
    get('empty-log').hidden = true;
  }
  if (!response.ok) throw new Error(value.error ?? 'REQUEST_FAILED');
  return value;
}

const evidenceRows = (mediation) => (mediation?.evidence ?? []).map(({ source, detail }) => {
  const row = document.createElement('div');
  row.append(node('dt', source), node('dd', detail));
  return row;
});

function approvalRow(actor) {
  const { current, previous, approvalSources, approvals, payment } = state;
  const row = document.createElement('li');
  const who = actor.toUpperCase();
  const source = approvalSources?.[actor];
  const approved = approvals.includes(actor);
  const labels = { proposal: 'Accepted when A sent v2', decrease: 'Accepted by B’s decrease rule', manual: 'Approved this evidence and split' };
  row.append(node('strong', who));
  if (approved) {
    row.append(node('span', labels[source] ?? 'Approved this split'));
    row.className = 'accepted';
  } else if (actor === 'a') {
    row.append(node('span', 'Review the revised amounts'));
    const button = node('button', 'Send A’s proposal');
    button.id = 'propose';
    button.type = 'button';
    button.disabled = busy || !previous || Boolean(payment);
    button.onclick = () => act(() => request('/snapshots/' + current.id + '/propose', actor, { snapshotHash: current.hash }), 'A proposed this exact split and approved it.');
    row.append(button);
  } else {
    const delta = current.shares[actor] - previous.shares[actor];
    if (delta > 0 && current.mediation) {
      const reasons = document.createElement('dl');
      reasons.append(...evidenceRows(current.mediation));
      row.append(node('span', 'Share increases by ' + usd(delta) + '. Here is why:'), reasons);
    } else row.append(node('span', delta > 0 ? 'Share increases by ' + usd(delta) : 'Manual review'));
    const button = node('button', delta > 0 ? 'Approve evidence and +' + usd(delta) : 'Approve ' + who + '’s share');
    button.id = 'approve-' + actor;
    button.type = 'button';
    button.disabled = busy || Boolean(payment);
    button.onclick = () => act(() => request('/snapshots/' + current.id + '/approvals', actor, { snapshotHash: current.hash }), who + ' approved ' + current.id.toUpperCase() + '.');
    row.append(button);
  }
  return row;
}

function render() {
  const { current, previous, requiredApprovers, approvals, payment, decreaseConsent } = state;
  const before = previous ?? current;
  const optedIn = decreaseConsent?.includes('b');
  get('version').textContent = current.id.toUpperCase() + (previous ? ' · Revised' : ' · Draft');
  const { mediation } = current;
  get('mediation').hidden = !mediation;
  for (const key of ['claim', 'counter', 'summary']) get(key).textContent = mediation?.[key] ?? '';
  get('evidence').replaceChildren(...evidenceRows(mediation));
  get('source').textContent = !mediation ? '' : mediation.source === 'rules'
    ? 'Rule-based mediation · No AI model call' : 'Mediation model · ' + mediation.source;
  get('lines').replaceChildren(...current.lines.map((line) => {
    const row = document.createElement('li');
    const info = document.createElement('div');
    info.append(node('strong', line.label), node('small', line.time + ' · ' + line.members.join(', ').toUpperCase()));
    row.append(info, node('span', usd(line.halfUnits)));
    return row;
  }));
  get('shares').replaceChildren(...requiredApprovers.map((actor) => {
    const row = document.createElement('tr');
    const name = node('th', actor.toUpperCase());
    name.scope = 'row';
    const delta = current.shares[actor] - before.shares[actor];
    const change = node('td', delta ? (delta > 0 ? '+' : '−') + usd(Math.abs(delta)) : '—');
    change.className = delta > 0 ? 'increase' : delta < 0 ? 'decrease' : '';
    row.append(name, node('td', usd(before.shares[actor])), node('td', usd(current.shares[actor])), change);
    return row;
  }));
  get('draft-actions').hidden = Boolean(previous);
  get('consent').disabled = busy || optedIn || Boolean(previous);
  get('consent').textContent = optedIn ? 'B’s decrease rule enabled' : 'Allow B’s decrease rule';
  get('revise').disabled = busy || Boolean(previous);
  const pending = requiredApprovers.filter((actor) => !approvals.includes(actor));
  get('next').textContent = !previous
    ? 'B can allow a lower share on this receipt if the payee and currency stay the same and no new items are added. Or skip the rule and approve manually.'
    : payment ? 'B’s order is reserved for this split. C’s payment is still open.'
    : pending.length ? 'Awaiting ' + pending.map((id) => id.toUpperCase()).join(' and ') + ' for ' + current.id.toUpperCase() + '.'
    : 'Every member has accepted the current split. B can now prepare the order.';
  get('approvals').replaceChildren(...(previous ? requiredApprovers.map(approvalRow) : []));
  get('amount').textContent = usd(current.shares.b);
  get('amount').title = 'Mock order amount: ' + (Number(current.payment.atomicAmount) / 10 ** current.payment.decimals) + ' MOCK';
  get('pay').disabled = busy || !previous || Boolean(payment);
  get('stale').disabled = busy || !previous;
  get('order').hidden = !payment;
  get('order').textContent = payment ? (payment.orderId ?? payment.status) : '';
}

async function act(action, message) {
  if (busy || !state) return;
  busy = true;
  const focusedId = document.activeElement?.id;
  render();
  try {
    const result = await action();
    get('status').textContent = typeof message === 'function' ? message(result) : message;
    get('status').dataset.result = 'ok';
  } catch (error) {
    get('status').textContent = messages[error.message] ?? 'The request failed. (' + error.message + ')';
    get('status').dataset.result = 'blocked';
  }
  try {
    state = await request('', 'a');
  } catch {
    get('status').textContent = 'Could not reload the receipt. Refresh to check the latest state.';
    return;
  }
  busy = false;
  render();
  if (focusedId && document.activeElement === document.body) {
    const restore = get(focusedId);
    if (restore && !restore.disabled && restore.checkVisibility()) restore.focus();
    else {
      get('status').tabIndex = -1;
      get('status').focus({ preventScroll: true });
    }
  }
}

const references = (snapshot) => ({ snapshotId: snapshot.id, snapshotHash: snapshot.hash });
const paymentFor = (snapshot) => ({ ...references(snapshot), edgeId: snapshot.payment.id });
get('consent').onclick = () => act(
  () => request('/snapshots/' + state.current.id + '/decrease-consent', 'b', { snapshotHash: state.current.hash }),
  'B’s decrease rule enabled for this receipt.',
);
get('revise').onclick = () => act(() => request('/revise', 'b', references(state.current)), 'Review the revised split and each member’s approval.');
get('pay').onclick = () => act(() => request('/payments', 'b', paymentFor(state.current)), (p) =>
  p.status === 'ORDER_CREATED' ? 'Mock order created. No funds moved.' : 'Order outcome unknown. The reservation is kept.');
get('stale').onclick = () => act(() => request('/payments', 'b', paymentFor(state.previous)), 'The old request was accepted. Inspect the response.');
try {
  state = await request('', 'a');
  render();
  get('status').textContent = state.payment ? 'Loaded the existing mock order.' : 'Ready to review the shared receipt.';
} catch (error) {
  get('status').textContent = messages[error.message] ?? 'Cannot reach the mock settlement server.';
}
