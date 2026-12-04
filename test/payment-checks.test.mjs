import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('every published attack and failure case still gives the published result', () => {
  const fresh = JSON.parse(execFileSync(process.execPath, ['scripts/run-payment-checks.mjs'], { cwd: new URL('..', import.meta.url), stdio: 'pipe' }));
  const { results } = JSON.parse(readFileSync(new URL('../public/demo/payment-checks.json', import.meta.url), 'utf8'));
  assert.deepEqual(results, fresh);
  assert.ok(results.length && results.every(({ pass }) => pass));
});

test('the evidence page has every element its script fills', () => {
  const read = (name) => readFileSync(new URL(`../public/demo/evidence.${name}`, import.meta.url), 'utf8');
  const html = read('html');
  for (const [, id] of read('js').matchAll(/(?:\$|fill)\('(\w+)'/g)) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(html.includes('href="evidence.css"') && read('css').includes('.evidence'));
});
