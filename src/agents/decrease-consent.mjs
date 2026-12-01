import { createHash } from 'node:crypto';
import { ledger, settle } from '../../public/core.js';

const digest = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');

// Receipt identity covers monetary facts and exchange rates. The personal line set
// and payment destinations may shrink as the group corrects its allocation.
export function invoiceScope(room, expenses, uid) {
  const list = [...expenses].sort((a, b) => a.id.localeCompare(b.id));
  const facts = list.map((e) => [e.id, e.payer, e.currency, e.date, e.time, e.method, e.title, e.amount,
    [...e.present].sort(), (e.items ?? []).map((i) => [i.id, i.name, i.qty, i.unit, i.time])]);
  const lines = [];
  for (const exp of list) {
    for (const item of exp.items ?? []) {
      const assigned = exp.split === 'items' && exp.alloc?.[item.id]?.consumers?.length
        ? exp.alloc[item.id].consumers : exp.present;
      if (assigned.includes(uid)) lines.push(digest([exp.id, item.id]));
    }
  }
  const rows = ledger(room, expenses, room.policy);
  const payments = settle(rows).filter((edge) => edge.from === uid);
  return {
    uid, roomId: room.id, version: room.version,
    receipt: digest([room.policy, room.fx ?? null, facts]), owed: rows[uid].owed,
    lines, payments,
  };
}

export function isCoveredInvoice(grant, current) {
  return grant && grant.uid === current.uid && grant.roomId === current.roomId &&
    grant.version + 1 === current.version && grant.receipt === current.receipt &&
    current.owed < grant.owed && current.lines.every((line) => grant.lines.includes(line)) &&
    current.payments.every((edge) => grant.payments.some((old) => old.to === edge.to && edge.amount <= old.amount));
}
