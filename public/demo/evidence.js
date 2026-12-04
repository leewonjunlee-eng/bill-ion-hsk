const $ = (id) => document.getElementById(id);
$('paid').textContent = $('payments').children.length;

const response = await fetch('payment-checks.json');
if (!response.ok) throw new Error(`payment-checks.json: ${response.status}`);
const { ranAt, results } = await response.json();
const fill = (id, group) => {
  const list = results.filter((r) => r.group === group);
  for (const { name, actual, pass } of list) {
    const row = $(id).insertRow();
    row.insertCell().textContent = name;
    row.insertCell().textContent = pass ? actual : `FAILED: ${actual}`;
  }
  return list;
};
const attacks = fill('attacks', 'blocked');
const failures = fill('failures', 'recovery');
const consents = fill('consents', 'consent');
const paid = $('payments').children.length;
$('total').textContent = `${attacks.length + failures.length + consents.length + paid} tests: ${attacks.length} attacks, ${failures.length} failures, ${consents.length} consent rules, ${paid} real ${paid === 1 ? 'payment' : 'payments'}.`;
$('blocked').textContent = `${attacks.filter((r) => r.pass).length} of ${attacks.length}`;
$('duplicates').textContent = failures.reduce((sum, { sent }) => sum + sent - 1, 0);
$('ran').textContent = `Attack and failure tests last run: ${ranAt.slice(0, 10)}`;
