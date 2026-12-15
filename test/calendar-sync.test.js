'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const cal = require('../lib/calendar-sync');
const googleSync = require('../lib/google-sync');

const APPT = '11111111-1111-4111-8111-111111111111';
const PROJECT = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/userinfo.email';

function httpRes(status, obj) {
  const text = obj == null ? '' : JSON.stringify(obj);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => (obj || {}),
  };
}

function seedAppt(extra) {
  return Object.assign({
    id: APPT,
    project_id: PROJECT,
    kind: 'install',
    starts_at: '2026-01-06T13:00:00.000Z',
    ends_at: '2026-01-08T22:00:00.000Z',
    notes: 'levar o painel',
    location: '10 Example St, Orlando, FL',
    google_event_id: null,
    sync_status: 'pending',
    sync_error: null,
    remote_status: null,
    remote_starts_at: null,
    remote_ends_at: null,
  }, extra || {});
}

function withProject(row) {
  return Object.assign({}, row, {
    projects: { id: row.project_id, name: 'Fireplace', clients: { name: 'Cliente Exemplo' } },
  });
}

function makeWorld(extra) {
  const state = Object.assign({
    appts: [seedAppt()],
    secret: { secret_value: 'refresh-SECRET-VALUE', meta: { email: 'contact@ftdecordesign.com', scope: SCOPE } },
    events: {},
    searchItems: null,
    failTable: false,
    tokenError: null,
    apiDisabled: false,
    calls: [],
  }, extra || {});

  async function sb(reqPath, opts) {
    const method = (opts && opts.method) || 'GET';
    if (state.failTable && String(reqPath).startsWith('project_appointments')) {
      throw new Error('supabase 404: {"code":"PGRST205","message":"Could not find the table public.project_appointments in the schema cache"}');
    }
    if (String(reqPath).startsWith('api_secrets')) return state.secret ? [state.secret] : [];
    if (!String(reqPath).startsWith('project_appointments')) throw new Error('caminho inesperado ' + reqPath);
    const idEq = reqPath.match(/(?:^|[?&])id=eq\.([^&]+)/);
    if (method === 'DELETE') {
      const id = decodeURIComponent(idEq[1]);
      state.appts = state.appts.filter(a => a.id !== id);
      return [];
    }
    if (method === 'PATCH') {
      const id = decodeURIComponent(idEq[1]);
      const row = state.appts.find(a => a.id === id);
      const body = JSON.parse(opts.body);
      if (row) Object.assign(row, body);
      return row ? [row] : [];
    }
    if (idEq) {
      const id = decodeURIComponent(idEq[1]);
      const row = state.appts.find(a => a.id === id);
      return row ? [withProject(row)] : [];
    }
    let rows = state.appts.slice();
    const pid = reqPath.match(/project_id=eq\.([^&]+)/);
    if (pid) rows = rows.filter(a => a.project_id === decodeURIComponent(pid[1]));
    if (/google_event_id=not\.is\.null/.test(reqPath)) rows = rows.filter(a => a.google_event_id);
    return rows;
  }

  async function fakeFetch(url, opts) {
    const u = String(url);
    const method = (opts && opts.method) || 'GET';
    state.calls.push({ url: u, method, body: opts && opts.body });
    if (u.includes('oauth2.googleapis.com/token')) {
      const raw = String(opts && opts.body || '');
      assert.equal(raw.includes('refresh-SECRET-VALUE'), true);
      if (state.tokenError) return httpRes(400, { error: state.tokenError, error_description: 'revoked' });
      return httpRes(200, { access_token: 'ya29.test-access' });
    }
    if (state.apiDisabled) {
      return httpRes(403, {
        error: {
          message: 'Google Calendar API has not been used in project 1 before or it is disabled.',
          errors: [{ reason: 'accessNotConfigured' }],
          status: 'PERMISSION_DENIED',
        },
      });
    }
    if (u.includes('privateExtendedProperty')) {
      const items = state.searchItems || [];
      return httpRes(200, { items });
    }
    const idMatch = u.match(/\/events\/([^?]+)/);
    const id = idMatch ? decodeURIComponent(idMatch[1]) : null;
    if (method === 'GET' && id) {
      const ev = state.events[id];
      if (!ev) return httpRes(404, { error: { code: 404, message: 'Not Found', errors: [{ reason: 'notFound' }] } });
      return httpRes(200, ev);
    }
    if (method === 'PATCH' && id) {
      const prev = state.events[id];
      if (!prev) return httpRes(404, { error: { errors: [{ reason: 'notFound' }], message: 'Not Found' } });
      const body = JSON.parse(opts.body);
      state.events[id] = Object.assign({}, prev, body, { id, htmlLink: prev.htmlLink });
      return httpRes(200, state.events[id]);
    }
    if (method === 'DELETE' && id) {
      if (!state.events[id]) return httpRes(404, { error: { errors: [{ reason: 'notFound' }] } });
      delete state.events[id];
      return { ok: true, status: 204, text: async () => '', json: async () => ({}) };
    }
    if (method === 'POST') {
      const body = JSON.parse(opts.body);
      const newId = 'evt_' + (Object.keys(state.events).length + 1);
      const ev = Object.assign({ id: newId, status: 'confirmed', htmlLink: 'https://www.google.com/calendar/event?eid=' + newId }, body);
      state.events[newId] = ev;
      return httpRes(200, ev);
    }
    throw new Error('fetch inesperado ' + method + ' ' + u);
  }

  const svc = cal.createService({
    fetch: fakeFetch,
    sb,
    profileOf: async () => ({ status: 'approved', role: 'user' }),
  });
  return { state, svc };
}

function mockRes() {
  return {
    statusCode: 200,
    body: null,
    status(n) { this.statusCode = n; return this; },
    json(o) { this.body = o; return this; },
  };
}

async function call(svc, task, body) {
  const res = mockRes();
  await svc.handleTask({
    method: 'POST',
    query: { task },
    headers: { authorization: 'Bearer session' },
    body: body || {},
  }, res);
  return res;
}

function posts(state) { return state.calls.filter(c => c.method === 'POST' && c.url.includes('/events') && !c.url.includes('oauth2')); }
function patches(state) { return state.calls.filter(c => c.method === 'PATCH'); }
function deletes(state) { return state.calls.filter(c => c.method === 'DELETE'); }

test('horario de Nova York: inverno, verao e volta', () => {
  assert.equal(cal.nyWallToUtc('2026-01-06T08:00'), '2026-01-06T13:00:00.000Z');
  assert.equal(cal.utcToNyWall('2026-01-06T13:00:00.000Z'), '2026-01-06T08:00');
  assert.equal(cal.nyWallToUtc('2026-07-06T08:00'), '2026-07-06T12:00:00.000Z');
  assert.equal(cal.utcToNyLocal('2026-07-06T12:00:00.000Z'), '2026-07-06T08:00:00');
  assert.throws(() => cal.nyWallToUtc('amanha'), /inválida/);
});

test('a tela usa a mesma conversao de horario', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'projects.html'), 'utf8');
  const block = html.split('// NY-TIME-START')[1].split('// NY-TIME-END')[0];
  const fns = new Function(block + '\nreturn { nyWallToUtc, utcToNyLocal, utcToNyWall };')();
  for (const wall of ['2026-01-06T08:00', '2026-01-08T17:00', '2026-07-06T08:00', '2026-03-01T09:30']) {
    const iso = cal.nyWallToUtc(wall);
    assert.equal(fns.nyWallToUtc(wall), iso);
    assert.equal(fns.utcToNyWall(iso), cal.utcToNyWall(iso));
    assert.equal(fns.utcToNyLocal(iso), cal.utcToNyLocal(iso));
  }
});

test('evento leva cliente, servico, endereco, fuso e link da obra', () => {
  const row = seedAppt();
  const body = cal.eventBody(row, { name: 'Fireplace', clients: { name: 'Cliente Exemplo' } });
  assert.equal(body.summary, 'Instalação - Cliente Exemplo - Fireplace');
  assert.equal(body.location, '10 Example St, Orlando, FL');
  assert.equal(body.start.timeZone, 'America/New_York');
  assert.equal(body.start.dateTime, '2026-01-06T08:00:00');
  assert.equal(body.end.dateTime, '2026-01-08T17:00:00');
  assert.match(body.description, new RegExp('projects\\?obra=' + PROJECT));
  assert.equal(body.extendedProperties.private.erpAppointmentId, APPT);
  assert.equal(JSON.stringify(body).includes('refresh'), false);
});

test('API do Calendar desligada tem mensagem clara', () => {
  const info = cal.interpretGoogle(403, {
    error: {
      message: 'Google Calendar API has not been used in project 1 before or it is disabled.',
      errors: [{ reason: 'accessNotConfigured' }],
    },
  });
  assert.equal(info.code, 'calendar_api_disabled');
  assert.match(info.message, /Google Calendar API/);
});

test('escopo de agenda entra na conexao existente e nao vira fonte do sync diario', () => {
  assert.ok(googleSync.SCOPES.includes(cal.CALENDAR_SCOPE));
  assert.ok(!googleSync.SOURCES.includes('calendar'));
  const syncSrc = fs.readFileSync(path.join(__dirname, '..', 'api', 'marketing-sync.js'), 'utf8');
  assert.match(syncSrc, /startsWith\('calendar-'\)/);
  assert.match(syncSrc, /calendar-sync/);
});

test('criar, salvar de novo nao duplica, e achar pelo id da obra', async () => {
  const { state, svc } = makeWorld();
  const first = await call(svc, 'calendar-push', { id: APPT });
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.action, 'created');
  assert.equal(posts(state).length, 1);
  assert.equal(state.appts[0].google_event_id, first.body.google_event_id);
  assert.equal(state.appts[0].sync_status, 'synced');
  assert.equal(JSON.stringify(first.body).includes('refresh-SECRET-VALUE'), false);
  assert.equal(JSON.stringify(first.body).includes('ya29'), false);

  const again = await call(svc, 'calendar-push', { id: APPT });
  assert.equal(again.statusCode, 200);
  assert.equal(again.body.action, 'updated');
  assert.equal(posts(state).length, 1);
  assert.equal(patches(state).length, 1);
  assert.equal(again.body.google_event_id, first.body.google_event_id);
});

test('sem google_event_id, reencontra o evento e nao cria outro', async () => {
  const existing = {
    id: 'evt_existing',
    status: 'confirmed',
    htmlLink: 'https://www.google.com/calendar/event?eid=evt_existing',
    extendedProperties: { private: { erpAppointmentId: APPT, erpProjectId: PROJECT } },
    summary: 'antigo',
  };
  const { state, svc } = makeWorld();
  state.events.evt_existing = existing;
  state.searchItems = [existing];
  const res = await call(svc, 'calendar-push', { id: APPT });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.action, 'updated');
  assert.equal(res.body.google_event_id, 'evt_existing');
  assert.equal(posts(state).length, 0);
  assert.equal(state.events.evt_existing.summary, 'Instalação - Cliente Exemplo - Fireplace');
});

test('id apontando para evento de outro compromisso nao e alterado', async () => {
  const foreign = {
    id: 'foreign',
    status: 'confirmed',
    summary: 'nao mexer',
    extendedProperties: { private: { erpAppointmentId: OTHER } },
  };
  const { state, svc } = makeWorld();
  state.appts[0].google_event_id = 'foreign';
  state.events.foreign = foreign;
  state.searchItems = [];
  const res = await call(svc, 'calendar-push', { id: APPT });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.action, 'created');
  assert.equal(state.events.foreign.summary, 'nao mexer');
  assert.notEqual(res.body.google_event_id, 'foreign');
});

test('apagar remove o evento e a linha; 404 no Google ainda apaga a linha', async () => {
  const { state, svc } = makeWorld();
  await call(svc, 'calendar-push', { id: APPT });
  const id = state.appts[0].google_event_id;
  const removed = await call(svc, 'calendar-remove', { id: APPT });
  assert.equal(removed.statusCode, 200);
  assert.equal(state.events[id], undefined);
  assert.equal(state.appts.length, 0);

  const againWorld = makeWorld();
  againWorld.state.appts[0].google_event_id = 'sumiu';
  againWorld.state.appts[0].sync_status = 'synced';
  const gone = await call(againWorld.svc, 'calendar-remove', { id: APPT });
  assert.equal(gone.statusCode, 200);
  assert.equal(againWorld.state.appts.length, 0);
  assert.equal(deletes(againWorld.state).length, 0);
});

test('apagar nao remove evento de outro compromisso', async () => {
  const { state, svc } = makeWorld();
  state.appts[0].google_event_id = 'foreign';
  state.appts[0].sync_status = 'synced';
  state.events.foreign = {
    id: 'foreign',
    status: 'confirmed',
    summary: 'nao mexer',
    extendedProperties: { private: { erpAppointmentId: OTHER } },
  };
  const res = await call(svc, 'calendar-remove', { id: APPT });
  assert.equal(res.statusCode, 200);
  assert.equal(state.events.foreign.summary, 'nao mexer');
  assert.equal(deletes(state).length, 0);
  assert.equal(state.appts.length, 0);
});

test('token ausente, revogado ou sem escopo explica o que fazer', async () => {
  const missing = makeWorld({ secret: null });
  const a = await call(missing.svc, 'calendar-push', { id: APPT });
  assert.equal(a.statusCode, 409);
  assert.match(a.body.error, /Conectar Google/);
  assert.match(a.body.error, /contact@ftdecordesign.com/);
  assert.equal(missing.state.appts[0].sync_status, 'error');
  assert.equal(JSON.stringify(a.body).includes('SECRET'), false);

  const revoked = makeWorld({ tokenError: 'invalid_grant' });
  const b = await call(revoked.svc, 'calendar-push', { id: APPT });
  assert.equal(b.statusCode, 409);
  assert.match(b.body.error, /Reconectar Google/);
  assert.equal(revoked.state.appts[0].sync_status, 'error');
  assert.equal(revoked.state.appts[0].google_event_id, null);

  const noscope = makeWorld();
  noscope.state.secret = { secret_value: 'refresh-SECRET-VALUE', meta: { email: 'contact@ftdecordesign.com', scope: 'https://www.googleapis.com/auth/userinfo.email' } };
  const c = await call(noscope.svc, 'calendar-push', { id: APPT });
  assert.equal(c.statusCode, 409);
  assert.match(c.body.error, /Agenda/);
  assert.match(c.body.error, /Reconectar Google/);
  assert.equal(posts(noscope.state).length, 0);
});

test('API desligada grava o erro e nao cria evento', async () => {
  const { state, svc } = makeWorld({ apiDisabled: true });
  const res = await call(svc, 'calendar-push', { id: APPT });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'calendar_api_disabled');
  assert.match(res.body.error, /Google Calendar API/);
  assert.equal(state.appts[0].sync_status, 'error');
  assert.equal(Object.keys(state.events).length, 0);
});

test('tabela ausente nao quebra com mensagem de migracao', async () => {
  const { svc } = makeWorld({ failTable: true });
  const res = await call(svc, 'calendar-push', { id: APPT });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.code, 'migration_required');
  assert.match(res.body.error, /ft015-job-calendar\.sql/);
});

test('sem sessao aprovada nao sincroniza', async () => {
  const { state } = makeWorld();
  const svc = cal.createService({
    fetch: async () => { throw new Error('nao devia chamar a rede'); },
    sb: async () => { throw new Error('nao devia ler o banco'); },
    profileOf: async () => null,
  });
  const res = await call(svc, 'calendar-push', { id: APPT });
  assert.equal(res.statusCode, 401);
  assert.equal(state.appts[0].sync_status, 'pending');
});

test('leitura de volta: horario mudou ou sumiu no Google, a obra nao muda', async () => {
  const moved = makeWorld();
  moved.state.appts[0].google_event_id = 'evt_m';
  moved.state.appts[0].sync_status = 'synced';
  moved.state.events.evt_m = {
    id: 'evt_m',
    status: 'confirmed',
    extendedProperties: { private: { erpAppointmentId: APPT } },
    start: { dateTime: '2026-01-06T09:00:00-05:00' },
    end: { dateTime: '2026-01-08T17:00:00-05:00' },
  };
  const a = await call(moved.svc, 'calendar-reconcile', {});
  assert.equal(a.statusCode, 200);
  assert.equal(a.body.moved, 1);
  assert.equal(moved.state.appts[0].starts_at, '2026-01-06T13:00:00.000Z');
  assert.equal(moved.state.appts[0].remote_status, 'moved');
  assert.equal(moved.state.appts[0].remote_starts_at, '2026-01-06T14:00:00.000Z');

  const same = makeWorld();
  same.state.appts[0].google_event_id = 'evt_ok';
  same.state.events.evt_ok = {
    id: 'evt_ok',
    status: 'confirmed',
    extendedProperties: { private: { erpAppointmentId: APPT } },
    start: { dateTime: '2026-01-06T08:00:00-05:00' },
    end: { dateTime: '2026-01-08T17:00:00-05:00' },
  };
  const b = await call(same.svc, 'calendar-reconcile', {});
  assert.equal(b.body.unchanged, 1);
  assert.equal(same.state.appts[0].remote_status, 'ok');
  assert.equal(same.state.appts[0].starts_at, '2026-01-06T13:00:00.000Z');

  const gone = makeWorld();
  gone.state.appts[0].google_event_id = 'evt_sumiu';
  gone.state.appts[0].sync_status = 'synced';
  const c = await call(gone.svc, 'calendar-reconcile', {});
  assert.equal(c.body.deleted, 1);
  assert.equal(gone.state.appts.length, 1);
  assert.equal(gone.state.appts[0].remote_status, 'deleted');
  assert.equal(gone.state.appts[0].starts_at, '2026-01-06T13:00:00.000Z');
});

test('excluir a obra tira o evento do Google e deixa a linha para o cascade', async () => {
  const { state, svc } = makeWorld();
  await call(svc, 'calendar-push', { id: APPT });
  const id = state.appts[0].google_event_id;
  const res = await call(svc, 'calendar-purge', { project_id: PROJECT });
  assert.equal(res.statusCode, 200);
  assert.equal(state.events[id], undefined);
  assert.equal(state.appts.length, 1);
});

test('conta Google diferente da empresa avisa, mas grava na agenda dela', async () => {
  const { state, svc } = makeWorld();
  state.secret.meta.email = 'outra-conta@gmail.com';
  const res = await call(svc, 'calendar-push', { id: APPT });
  assert.equal(res.statusCode, 200);
  assert.match(res.body.warning, /outra-conta@gmail.com/);
  assert.match(res.body.warning, /contact@ftdecordesign.com/);
});
