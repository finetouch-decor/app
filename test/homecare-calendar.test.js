'use strict';
// FT-018: visitas da Home Care (homecare_visits) -> Google Calendar.
const test = require('node:test');
const assert = require('node:assert/strict');
const cal = require('../lib/calendar-sync');

delete process.env.GOOGLE_JOBS_CALENDAR_ID;
const VISIT = '44444444-4444-4444-8444-444444444444';
const CLIENT = '55555555-5555-4555-8555-555555555555';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';

function httpRes(status, obj) {
  const text = obj == null ? '' : JSON.stringify(obj);
  return { ok: status >= 200 && status < 300, status, text: async () => text, json: async () => (obj || {}) };
}

const CLIENT_ROW = {
  id: CLIENT, mode: 'com', kind: 'Restaurante', name: 'Plant Street Bistro',
  contact_name: 'Mike', contact_role: 'Owner', phone: '407-555-0100', email: 'mike@example.com',
  address: '10 Plant St, Winter Garden, FL', plan_name: 'Quinzenal', price_visit: 83, price_month: 180,
  best_days: ['mon', 'wed'], best_time_from: '07:00:00', best_time_to: '09:00:00',
  access_notes: 'Chegar antes de abrir; chave com o gerente',
  quote: { service_lines: ['4× Vitrine 72×96 in, só fora', '2× Porta de vidro 36×84 in, dentro e fora'], extras: [['Limpeza do toldo', 'Awning cleaning', 99]] },
};

function world(extra) {
  const state = Object.assign({
    visit: { id: VISIT, client_id: CLIENT, kind: 'first', status: 'scheduled', starts_at: '2026-12-21T12:00:00.000Z', ends_at: '2026-12-21T13:30:00.000Z', notes: 'Levar escada', google_event_id: null, google_calendar_id: 'contact@ftdecordesign.com', sync_status: 'pending' },
    events: {}, failTable: false, calls: [], patches: [],
  }, extra || {});
  async function sb(path, opts) {
    const method = (opts && opts.method) || 'GET';
    if (path.startsWith('api_secrets')) return [{ secret_value: 'refresh-X', meta: { scope: SCOPE } }];
    if (!path.startsWith('homecare_visits')) throw new Error('caminho inesperado ' + path);
    if (state.failTable) throw new Error('supabase 404: {"code":"PGRST205","message":"Could not find the table public.homecare_visits in the schema cache"}');
    if (method === 'PATCH') { const b = JSON.parse(opts.body); state.patches.push(b); Object.assign(state.visit, b); return []; }
    if (method === 'DELETE') { state.visit = null; return []; }
    return state.visit ? [Object.assign({}, state.visit, { homecare_clients: CLIENT_ROW })] : [];
  }
  async function fetchImpl(url, opts) {
    const u = String(url), method = (opts && opts.method) || 'GET';
    state.calls.push({ u, method, body: opts && opts.body });
    if (u.includes('oauth2.googleapis.com/token')) return httpRes(200, { access_token: 'ya29.x' });
    if (u.includes('privateExtendedProperty')) return httpRes(200, { items: [] });
    if (method === 'POST') { const b = JSON.parse(opts.body); const ev = Object.assign({ id: 'ev1', htmlLink: 'https://cal/ev1' }, b); state.events.ev1 = ev; return httpRes(200, ev); }
    const m = u.match(/\/events\/([^?]+)/); const id = m && decodeURIComponent(m[1]);
    if (method === 'GET' && id) return state.events[id] ? httpRes(200, state.events[id]) : httpRes(404, { error: { errors: [{ reason: 'notFound' }] } });
    if (method === 'PATCH' && id) { Object.assign(state.events[id], JSON.parse(opts.body)); return httpRes(200, state.events[id]); }
    if (method === 'DELETE' && id) { delete state.events[id]; return httpRes(204, null); }
    return httpRes(500, {});
  }
  const svc = cal.createService({ sb, fetch: fetchImpl, profileOf: async () => ({ status: 'approved', role: 'user' }) });
  return { state, svc };
}

function call(svc, task, body) {
  return new Promise(resolve => {
    const res = { code: 0, status(c) { this.code = c; return this; }, json(o) { resolve({ code: this.code, body: o }); } };
    svc.handleTask({ method: 'POST', query: { task }, headers: { authorization: 'Bearer t' }, body }, res);
  });
}

test('hcEventBody leva todas as informações da visita', () => {
  const b = cal.hcEventBody({ id: VISIT, client_id: CLIENT, kind: 'first', starts_at: '2026-12-21T12:00:00.000Z', ends_at: '2026-12-21T13:30:00.000Z', notes: 'Levar escada' }, CLIENT_ROW);
  assert.equal(b.summary, 'Home Care · 1ª limpeza · Plant Street Bistro');
  assert.equal(b.location, '10 Plant St, Winter Garden, FL');
  for (const part of ['Comercial · Restaurante', 'Mike (Owner)', '407-555-0100', 'Quinzenal · $83/visita · $180/mês', 'Seg, Qua · 07:00–09:00', 'chave com o gerente', '- 4× Vitrine 72×96 in, só fora', 'Limpeza do toldo $99', 'Levar escada', '/homecare-crm?id=' + CLIENT]) {
    assert.ok(b.description.includes(part), 'faltou: ' + part);
  }
  assert.equal(b.start.timeZone, 'America/New_York');
  assert.equal(b.start.dateTime, '2026-12-21T07:00:00');
  assert.equal(b.extendedProperties.private.erpAppointmentId, VISIT);
});

test('extras só entram na 1ª limpeza', () => {
  const b = cal.hcEventBody({ id: VISIT, client_id: CLIENT, kind: 'cleaning', starts_at: '2026-12-21T12:00:00.000Z', ends_at: '2026-12-21T13:00:00.000Z' }, CLIENT_ROW);
  assert.equal(b.description.includes('Limpeza do toldo'), false);
});

test('calendar-hc-push cria o evento e grava o id na visita', async () => {
  const { state, svc } = world();
  const r = await call(svc, 'calendar-hc-push', { id: VISIT });
  assert.equal(r.code, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.action, 'created');
  assert.equal(state.visit.google_event_id, 'ev1');
  assert.equal(state.visit.sync_status, 'synced');
  const post = state.calls.find(c => c.method === 'POST' && c.u.includes('/events'));
  assert.ok(post.u.includes(encodeURIComponent('contact@ftdecordesign.com')));
});

test('calendar-hc-push de novo atualiza o mesmo evento, sem duplicar', async () => {
  const { state, svc } = world();
  await call(svc, 'calendar-hc-push', { id: VISIT });
  state.visit.notes = 'Mudou';
  const r = await call(svc, 'calendar-hc-push', { id: VISIT });
  assert.equal(r.body.action, 'updated');
  assert.equal(state.calls.filter(c => c.method === 'POST' && c.u.includes('/events')).length, 1);
});

test('calendar-hc-remove apaga o evento e a visita', async () => {
  const { state, svc } = world();
  await call(svc, 'calendar-hc-push', { id: VISIT });
  const r = await call(svc, 'calendar-hc-remove', { id: VISIT });
  assert.equal(r.code, 200);
  assert.equal(state.visit, null);
  assert.deepEqual(Object.keys(state.events), []);
});

test('sem a tabela, avisa para aplicar o ft018', async () => {
  const { svc } = world({ failTable: true });
  const r = await call(svc, 'calendar-hc-push', { id: VISIT });
  assert.equal(r.code, 503);
  assert.equal(r.body.code, 'migration_required');
  assert.ok(r.body.error.includes('ft018-homecare-crm.sql'));
});

test('residencial: plano mostra entrada + parcelas', () => {
  const client = Object.assign({}, CLIENT_ROW, { mode: 'res', kind: null, plan_name: 'Trimestral', price_visit: 210, price_month: 70, quote: { service_lines: ['22 janelas comuns'], billing: { entry: 200, installments: 11, installment: 58.18 } } });
  const b = cal.hcEventBody({ id: VISIT, client_id: CLIENT, kind: 'first', starts_at: '2026-12-21T12:00:00.000Z', ends_at: '2026-12-21T13:00:00.000Z' }, client);
  assert.ok(b.description.includes('Plano: Trimestral · $210/visita · entrada $200 + 11x $58.18'), b.description);
});
