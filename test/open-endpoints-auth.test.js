'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-key';
process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || 'test-google-client';
process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'test-google-secret';

const blogReminder = require('../api/blog-reminder');
const gmbSetup = require('../api/gmb-setup');
const gscReport = require('../api/gsc-report');

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN_ID = '22222222-2222-4222-8222-222222222222';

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

function sessionFor(url, { id, role, status }) {
  if (url.includes('/auth/v1/user')) return http(200, { id });
  if (url.includes('/user_profiles')) return http(200, [{ id, role, status }]);
  return null;
}

function approvedUser(url) {
  return sessionFor(url, { id: USER_ID, role: 'user', status: 'approved' });
}

function approvedAdmin(url) {
  return sessionFor(url, { id: ADMIN_ID, role: 'admin', status: 'approved' });
}

function blogData(url) {
  if (url.includes('key=eq.blog_drafts')) {
    return http(200, [{ value: { 'blog-post2': { h1: 'Accent wall', metaTitle: 't', metaDescription: 'd', slug: 'accent-wall', body: 'texto' } } }]);
  }
  if (url.includes('marketing_tasks')) return http(200, []);
  return null;
}

function gmbData(url) {
  if (url.includes('gmb_refresh_token')) return http(200, [{ value: { token: 'refresh' } }]);
  if (url.includes('oauth2.googleapis.com/token')) return http(200, { access_token: 'access' });
  if (url.includes('mybusinessaccountmanagement.googleapis.com')) {
    return http(200, { accounts: [{ name: 'accounts/1', accountName: 'Fine Touch' }] });
  }
  if (url.includes('mybusinessbusinessinformation.googleapis.com')) {
    return http(200, { locations: [{ name: 'locations/2', title: 'Orlando' }] });
  }
  return null;
}

function gscData(url, opts) {
  const method = (opts && opts.method) || 'GET';
  if (url.includes('gsc_refresh_token')) return http(200, [{ value: { token: 'refresh' } }]);
  if (url.includes('oauth2.googleapis.com/token')) return http(200, { access_token: 'access' });
  if (url.includes('webmasters/v3/sites') && !url.includes('searchAnalytics')) {
    return http(200, { siteEntry: [{ siteUrl: 'https://ftdecordesign.com/' }] });
  }
  if (url.includes('searchAnalytics/query')) {
    return http(200, { rows: [{ keys: ['accent wall'], clicks: 1, impressions: 10, ctr: 0.1, position: 4 }] });
  }
  if (url.includes('/rest/v1/marketing_data') && method === 'POST') return http(200, {});
  return null;
}

async function call(handler, req) {
  const res = mockRes();
  await handler(req, res);
  return res;
}

test('blog-reminder anonimo responde 401 e nao le o banco', async () => {
  const net = installFetch(url => { throw new Error('fetch inesperado ' + url); });
  try {
    const res = await call(blogReminder, { method: 'GET', headers: {} });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.error, 'Unauthorized');
    assert.equal(net.calls.length, 0);
  } finally { net.restore(); }
});

test('blog-reminder com usuario aprovado devolve o proximo post', async () => {
  const net = installFetch(url => approvedUser(url) || blogData(url) || http(500, {}));
  try {
    const res = await call(blogReminder, { method: 'GET', headers: { authorization: 'Bearer sessao-erp-user' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.postId, 'blog-post2');
    assert.match(res.body.text, /Accent wall/);
  } finally { net.restore(); }
});

test('gmb-setup anonimo responde 401 e nao usa o token do Google', async () => {
  const net = installFetch(url => { throw new Error('fetch inesperado ' + url); });
  try {
    const res = await call(gmbSetup, { method: 'GET', headers: {} });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.error, 'Unauthorized');
    assert.equal(net.calls.length, 0);
  } finally { net.restore(); }
});

test('gmb-setup com admin aprovado lista contas', async () => {
  const net = installFetch(url => approvedAdmin(url) || gmbData(url) || http(500, {}));
  try {
    const res = await call(gmbSetup, { method: 'GET', headers: { authorization: 'Bearer sessao-erp-user-admin' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.accounts[0].accountDisplayName, 'Fine Touch');
  } finally { net.restore(); }
});

test('gmb-setup recusa usuario aprovado que nao e admin', async () => {
  const net = installFetch(url => approvedUser(url) || http(500, {}));
  try {
    const res = await call(gmbSetup, { method: 'GET', headers: { authorization: 'Bearer sessao-erp-user' } });
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.error, 'Forbidden');
  } finally { net.restore(); }
});

test('gsc-report anonimo responde 401 e nao consulta o Search Console', async () => {
  const net = installFetch(url => { throw new Error('fetch inesperado ' + url); });
  try {
    const res = await call(gscReport, { method: 'GET', query: {}, headers: {} });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.error, 'Unauthorized');
    assert.equal(net.calls.length, 0);
  } finally { net.restore(); }
});

test('gsc-report com usuario aprovado devolve totais', async () => {
  const net = installFetch((url, opts) => approvedUser(url) || gscData(url, opts) || http(500, {}));
  try {
    const res = await call(gscReport, { method: 'GET', query: {}, headers: { authorization: 'Bearer sessao-erp-user' } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.site, 'https://ftdecordesign.com/');
    assert.equal(res.body.topQueries[0].query, 'accent wall');
  } finally { net.restore(); }
});

test('cron com CRON_SECRET chama os tres endpoints', async () => {
  const prev = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'cron-test-secret';
  const net = installFetch((url, opts) => blogData(url) || gmbData(url) || gscData(url, opts) || http(500, { url }));
  try {
    const headers = { authorization: 'Bearer cron-test-secret' };
    const blog = await call(blogReminder, { method: 'GET', headers });
    const gmb = await call(gmbSetup, { method: 'GET', headers });
    const gsc = await call(gscReport, { method: 'GET', query: {}, headers });
    assert.equal(blog.statusCode, 200);
    assert.equal(gmb.statusCode, 200);
    assert.equal(gsc.statusCode, 200);
    assert.equal(blog.body.postId, 'blog-post2');
    assert.equal(gmb.body.ok, true);
    assert.equal(gsc.body.ok, true);
  } finally {
    net.restore();
    if (prev === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prev;
  }
});

test('Bearer qualquer com CRON_SECRET ausente continua 401', async () => {
  const prev = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  const net = installFetch(url => {
    if (url.includes('/auth/v1/user')) return http(401, { error: 'invalid' });
    throw new Error('fetch inesperado ' + url);
  });
  try {
    const headers = { authorization: 'Bearer not-a-session' };
    const blog = await call(blogReminder, { method: 'GET', headers });
    const gmb = await call(gmbSetup, { method: 'GET', headers });
    const gsc = await call(gscReport, { method: 'GET', query: {}, headers });
    assert.equal(blog.statusCode, 401);
    assert.equal(gmb.statusCode, 401);
    assert.equal(gsc.statusCode, 401);
  } finally {
    net.restore();
    if (prev === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prev;
  }
});
