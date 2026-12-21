'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-key';
process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'test-openai-key';

const receipt = require('../api/receipt-capture');
const blogReminder = require('../api/blog-reminder');
const googleSync = require('../lib/google-sync');

const BASE = process.env.SUPABASE_URL || 'https://jpbpzlpvhdwgbmljqfyd.supabase.co';

function http(status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => (typeof body === 'string' ? JSON.parse(text) : body),
    text: async () => text,
  };
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

function installFetch(handler) {
  const prev = global.fetch;
  const calls = [];
  global.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts: opts || {} });
    return handler(String(url), opts || {}, calls);
  };
  return {
    calls,
    restore() { global.fetch = prev; },
  };
}

function approvedSession(url) {
  if (url.includes('/auth/v1/user')) return http(200, { id: 'user-1' });
  if (url.includes('/user_profiles')) return http(200, [{ id: 'user-1', status: 'approved', role: 'user' }]);
  return null;
}

test('normalizeReceipt fecha a diferenca com o total impresso', () => {
  const over = receipt.normalizeReceipt({
    store: 'Loja',
    total: 12,
    tax: 1,
    discount: 0,
    extras: [{ desc: 'Frete', amount: 1 }],
    items: [{ desc: 'Tinta', qty: 1, unit_price: 8, value: 8 }],
  });
  assert.equal(over.extras.at(-1).desc, 'Outros custos (diferença para o total da nota)');
  assert.equal(over.extras.at(-1).amount, 2);
  assert.equal(over.extrasTotal, 3);

  const under = receipt.normalizeReceipt({
    total: 8,
    tax: 0,
    discount: 0,
    extras: [],
    items: [{ desc: 'Tinta', qty: 2, unit_price: 5, value: 10 }],
  });
  assert.equal(under.discount, 2);
  assert.equal(under.discountAdjusted, 2);
  assert.equal(under.items[0].unit_price, 5);
});

test('parseReceiptFile le data URL e a extensao', () => {
  const jpeg = receipt.parseReceiptFile({ file: 'data:image/jpeg;base64,QQ==' });
  assert.equal(jpeg.mime, 'image/jpeg');
  assert.equal(jpeg.ext, 'jpg');
  assert.equal(jpeg.base64, 'QQ==');
  const named = receipt.parseReceiptFile({ file: 'data:application/octet-stream;base64,QQ==', fileName: 'nota.PDF' });
  assert.equal(named.ext, 'pdf');
  assert.equal(receipt.parseReceiptFile({ file: 'nao-e-arquivo' }), null);
});

test('ocr sem sessao responde 401 e nao chama a leitura', async () => {
  const net = installFetch(() => { throw new Error('nao devia chamar a rede'); });
  try {
    const res = mockRes();
    await receipt({ method: 'POST', query: { capture: 'ocr' }, headers: {}, body: {} }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, 'Unauthorized');
    assert.equal(net.calls.length, 0);
  } finally { net.restore(); }
});

test('ocr de usuario pendente responde 403', async () => {
  const net = installFetch(url => {
    if (url.includes('/auth/v1/user')) return http(200, { id: 'user-1' });
    if (url.includes('/user_profiles')) return http(200, [{ status: 'pending', role: 'user' }]);
    throw new Error('fetch inesperado ' + url);
  });
  try {
    const res = mockRes();
    await receipt({ method: 'POST', query: { capture: 'ocr' }, headers: { authorization: 'Bearer sessao' }, body: {} }, res);
    assert.equal(res.statusCode, 403);
  } finally { net.restore(); }
});

test('ocr devolve itens, obras ativas e a diferenca do total', async () => {
  const net = installFetch(url => {
    const session = approvedSession(url);
    if (session) return session;
    if (url.includes('/storage/v1/object/list/purchase-receipts')) return http(200, []);
    if (url.includes('/rest/v1/projects')) {
      return http(200, [
        { id: 'p-done', name: 'Fechada', status: 'completed', clients: { name: 'Antigo' } },
        { id: 'p-open', name: 'Sala', status: 'active', clients: { name: 'Ana' } },
      ]);
    }
    if (url.includes('api.openai.com')) {
      return http(200, {
        choices: [{ message: { content: JSON.stringify({
          store: 'Sherwin',
          total: 12,
          tax: 1,
          discount: 0,
          extras: [],
          items: [{ desc: 'Tinta', qty: 1, unit_price: 10, value: 10 }],
        }) } }],
      });
    }
    throw new Error('fetch inesperado ' + url);
  });
  try {
    const res = mockRes();
    await receipt({
      method: 'POST',
      query: { capture: 'ocr' },
      headers: { authorization: 'Bearer sessao' },
      body: { file: 'data:image/jpeg;base64,QQ==', photoHash: 'abc123' },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.store, 'Sherwin');
    assert.equal(res.body.items[0].desc, 'Tinta');
    assert.equal(res.body.extras[0].amount, 1);
    assert.deepEqual(res.body.projects, [{ id: 'p-open', name: 'Sala', client_name: 'Ana' }]);
    assert.equal(res.body.isDuplicate, false);
    const oldHost = 'api.' + 'tele' + 'gram.org';
    assert.ok(net.calls.every(c => !c.url.includes(oldHost)));
  } finally { net.restore(); }
});

test('ocr com leitura impossivel ainda devolve as obras', async () => {
  const net = installFetch(url => {
    const session = approvedSession(url);
    if (session) return session;
    if (url.includes('/storage/v1/object/list/purchase-receipts')) return http(200, [{ name: 'web/abc.zip' }]);
    if (url.includes('/rest/v1/purchases')) return http(200, [{ purchase_number: 'CMP-1', supplier_name: 'Loja', total: 4, project_id: 'p-open' }]);
    if (url.includes('/rest/v1/projects')) return http(200, [{ id: 'p-open', name: 'Sala', status: 'active', clients: null }]);
    throw new Error('fetch inesperado ' + url);
  });
  try {
    const res = mockRes();
    await receipt({
      method: 'POST',
      query: { capture: 'ocr' },
      headers: { authorization: 'Bearer sessao' },
      body: { file: 'data:application/zip;base64,QQ==', fileName: 'nota.zip', photoHash: 'abc' },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.isDuplicate, true);
    assert.equal(res.body.duplicateOf.purchase_number, 'CMP-1');
    assert.match(res.body.parseError, /não tem leitura automática/);
    assert.equal(res.body.projects[0].client_name, '');
    assert.deepEqual(res.body.items, []);
  } finally { net.restore(); }
});

test('confirm grava a compra, o comprovante e o imposto', async () => {
  const writes = [];
  const net = installFetch((url, opts) => {
    const session = approvedSession(url);
    if (session) return session;
    if (url.includes('/storage/v1/object/purchase-receipts/web/hash1.jpg')) {
      writes.push({ kind: 'upload', type: opts.headers['Content-Type'], upsert: opts.headers['x-upsert'] });
      return http(200, { Key: 'web/hash1.jpg' });
    }
    if (url.includes('/rpc/create_purchase_with_items')) {
      writes.push({ kind: 'rpc', body: JSON.parse(opts.body) });
      return http(200, { id: 'pur-1' });
    }
    if (url.includes('/rest/v1/purchases?id=eq.pur-1')) {
      writes.push({ kind: 'patch', body: JSON.parse(opts.body) });
      return http(200, []);
    }
    throw new Error('fetch inesperado ' + url);
  });
  try {
    const res = mockRes();
    await receipt({
      method: 'POST',
      query: { capture: 'confirm' },
      headers: { authorization: 'Bearer sessao' },
      body: {
        projectId: 'obra-1',
        supplierName: 'Sherwin',
        items: [{ desc: 'Tinta', qty: 2, unit_price: 5, total: 10 }],
        tax: 1.5,
        orderDate: '2026-12-15',
        file: 'data:image/jpeg;base64,QQ==',
        photoHash: 'hash1',
      },
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.purchaseId, 'pur-1');
    assert.match(res.body.purchaseNumber, /^CMP-\d{5}$/);
    assert.equal(res.body.total, 11.5);
    assert.equal(writes[0].upsert, 'false');
    assert.equal(writes[0].type, 'image/jpeg');
    assert.equal(writes[1].body.p_purchase.project_id, 'obra-1');
    assert.equal(writes[1].body.p_purchase.supplier_name, 'Sherwin');
    assert.equal(writes[1].body.p_purchase.subtotal, 10);
    assert.equal(writes[1].body.p_purchase.total, 11.5);
    assert.equal(writes[1].body.p_purchase.status, 'received');
    assert.deepEqual(writes[1].body.p_items, [{ description: 'Tinta', quantity: 2, unit_price: 5, total: 10 }]);
    assert.deepEqual(writes[2].body, { tax: 1.5, receipt_url: 'web/hash1.jpg', notes: 'Lançado via Envio de notas (ERP mobile).' });
    assert.ok(net.calls.every(c => c.url.startsWith(BASE) || c.url.startsWith('https://supabase.test')));
  } finally { net.restore(); }
});

test('confirm bloqueia comprovante repetido e nao cria compra', async () => {
  const net = installFetch(url => {
    const session = approvedSession(url);
    if (session) return session;
    if (url.includes('/storage/v1/object/purchase-receipts/')) return http(409, { error: 'already exists' });
    throw new Error('fetch inesperado ' + url);
  });
  try {
    const res = mockRes();
    await receipt({
      method: 'POST',
      query: { capture: 'confirm' },
      headers: { authorization: 'Bearer sessao' },
      body: {
        projectId: 'obra-1',
        items: [{ desc: 'Tinta', qty: 1, unit_price: 1, total: 1 }],
        file: 'data:image/jpeg;base64,QQ==',
        photoHash: 'hash1',
      },
    }, res);
    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /duplicado/);
    assert.ok(net.calls.every(c => !c.url.includes('/rpc/')));
  } finally { net.restore(); }
});

test('confirm sem obra responde 400', async () => {
  const net = installFetch(url => approvedSession(url) || http(500, {}));
  try {
    const res = mockRes();
    await receipt({
      method: 'POST',
      query: { capture: 'confirm' },
      headers: { authorization: 'Bearer sessao' },
      body: { items: [{ desc: 'x', total: 1 }] },
    }, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /obra/);
  } finally { net.restore(); }
});

test('a tela Envio de notas aponta para o endpoint novo', () => {
  const html = fs.readFileSync(path.join(__dirname, '../capture.html'), 'utf8');
  const oldPath = '/api/' + 'tele' + 'gram';
  assert.match(html, /\/api\/receipt-capture\?capture=ocr/);
  assert.match(html, /\/api\/receipt-capture\?capture=confirm/);
  assert.equal(html.includes(oldPath), false);
});

test('a aba de invoices de cliente nao mudou de endpoint', () => {
  const root = path.join(__dirname, '..');
  const invoices = fs.readFileSync(path.join(root, 'invoices.html'), 'utf8');
  const print = fs.readFileSync(path.join(root, 'invoice-print.html'), 'utf8');
  const sms = fs.readFileSync(path.join(root, 'api/send-sms.js'), 'utf8');
  assert.match(invoices, /\/api\/send-sms/);
  assert.match(invoices, /invoice-print\?id=/);
  assert.match(print, /mailto:/);
  assert.match(sms, /requireApprovedUser/);
  assert.doesNotMatch(invoices + print + sms, /receipt-capture/);
});

test('lembrete de blog devolve o texto e nao envia mensagem', async () => {
  const net = installFetch(url => {
    if (url.includes('/auth/v1/user')) return http(200, { id: '11111111-1111-4111-8111-111111111111' });
    if (url.includes('/user_profiles')) return http(200, [{ id: '11111111-1111-4111-8111-111111111111', status: 'approved', role: 'user' }]);
    if (url.includes('key=eq.blog_drafts')) {
      return http(200, [{ value: { 'blog-post2': { h1: 'Accent wall', metaTitle: 't', metaDescription: 'd', slug: 'accent-wall', body: 'texto' } } }]);
    }
    if (url.includes('marketing_tasks')) return http(200, []);
    throw new Error('fetch inesperado ' + url);
  });
  try {
    const res = mockRes();
    await blogReminder({ method: 'GET', headers: { authorization: 'Bearer sessao-erp-user' } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.sent, false);
    assert.equal(res.body.postId, 'blog-post2');
    assert.match(res.body.text, /Accent wall/);
    const oldHost = 'api.' + 'tele' + 'gram.org';
    assert.ok(net.calls.every(c => !c.url.includes(oldHost)));
    assert.equal(net.calls.length, 4);
  } finally { net.restore(); }
});

test('falha de sync do Google fica no log e nao sai por mensagem', async () => {
  const logs = [];
  const prevErr = console.error;
  console.error = (...args) => { logs.push(args.join(' ')); };
  const net = installFetch((url, opts) => {
    const method = opts.method || 'GET';
    if (url.includes('google_sync_runs') && method === 'GET') {
      return http(200, [{ ok: true, started_at: new Date().toISOString(), finished_at: new Date().toISOString(), error_code: null }]);
    }
    if (url.includes('google_sync_runs') && method === 'POST') return http(200, [{ id: 'run-1' }]);
    if (url.includes('google_sync_runs') && method === 'PATCH') return http(200, []);
    if (url.includes('api_secrets')) return http(200, [{ secret_value: 'refresh', meta: {} }]);
    if (url.includes('oauth2.googleapis.com/token')) return http(400, { error: 'invalid_grant', error_description: 'revoked' });
    throw new Error('fetch inesperado ' + method + ' ' + url);
  });
  try {
    const out = await googleSync.runSource('ads');
    assert.equal(out.ok, false);
    assert.equal(out.error_code, 'invalid_grant');
    assert.ok(logs.some(line => line.includes('falha ao sincronizar Google Ads') && line.includes('invalid_grant')));
    const oldHost = 'api.' + 'tele' + 'gram.org';
    assert.ok(net.calls.every(c => !c.url.includes(oldHost)));
  } finally {
    console.error = prevErr;
    net.restore();
  }
});
