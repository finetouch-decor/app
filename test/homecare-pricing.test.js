const test = require('node:test');
const assert = require('node:assert');
global.window = {};
require('../homecare-pricing.js');
const H = window.HC_PRICING;

test('tabela comercial padrao segue a tabela de 2026-12-17', () => {
  const c = H.defaults.com;
  assert.strictEqual(c.out, 0.30); assert.strictEqual(c.both, 0.50); assert.strictEqual(c.door, 6);
  assert.strictEqual(c.minOne, 120); assert.strictEqual(c.minRouteOut, 65); assert.strictEqual(c.minRouteBoth, 85);
  assert.strictEqual(c.minTripOut, 75); assert.strictEqual(c.minTripBoth, 95);
  assert.strictEqual(c.dM, 0); assert.strictEqual(c.dB, 20); assert.strictEqual(c.dW, 10);
});

test('effective mistura o que foi salvo com o padrao, sem alterar o padrao', () => {
  const e = H.effective({ com: { out: 0.35 }, foot: 'x' });
  assert.strictEqual(e.com.out, 0.35); assert.strictEqual(e.com.both, 0.50); assert.strictEqual(e.foot, 'x');
  assert.strictEqual(H.defaults.com.out, 0.30);
  assert.strictEqual(H.effective(null).res.entry, 200);
});

test('todo campo da tela de precos existe na tabela padrao', () => {
  for (const tab of ['res', 'com']) for (const [, rows] of H.FIELDS[tab]) for (const [k] of rows)
    assert.ok(k in H.defaults[tab], tab + '.' + k);
});
