// Agenda das obras -> Google Calendar de contact@ftdecordesign.com.
//
// A conexao OAuth continua sendo a unica conta que ja alimenta os relatorios
// (Ads, GA4, Search Console, Perfil da Empresa). Essa conta nao e a dona da
// agenda: contact@ compartilha a agenda dela com a conta conectada, com
// permissao de alterar eventos. O id usado e GOOGLE_JOBS_CALENDAR_ID, se
// estiver definido no servidor; senao, contact@ftdecordesign.com.
//
// O ERP e a fonte da verdade. Este modulo so empurra criar/atualizar/apagar e,
// quando a tela pede, compara o evento (horario mudou ou sumiu no Google) sem
// alterar o horario salvo na obra.
//
// Mesma conexao OAuth do FT-013 (refresh token em api_secrets, so service_role).
// A permissao calendar.events e pedida em lib/google-sync.js; quem ja conectou
// precisa reconectar. Nenhum token volta para o navegador.
//
// Rota (sem arquivo novo em api/, limite de 12 funcoes da Vercel):
//   POST /api/marketing-sync?task=calendar-push|calendar-remove|calendar-purge|calendar-reconcile
//   Home Care (FT-018): calendar-hc-push|calendar-hc-remove (tabela homecare_visits)
'use strict';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://jpbpzlpvhdwgbmljqfyd.supabase.co';
const ANON_KEY = 'sb_publishable_l6x3A2YiBL0Pc7huB-QejA_d2RXKL59';
const SECRET_KEY = 'google_unified_refresh_token';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const CALENDAR_SCOPE_FULL = 'https://www.googleapis.com/auth/calendar';
const COMPANY_MAILBOX = 'contact@ftdecordesign.com';
const APP_ORIGIN = 'https://app-one-amber-58.vercel.app';
const TZ = 'America/New_York';
const KIND_LABEL = { visit: 'Visita', measure: 'Medição', install: 'Instalação', other: 'Outro' };
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_CONNECTED_MSG = 'Google ainda não está conectado. Em Usuários > Integrações, clique em Conectar Google e entre com a conta que já alimenta os relatórios. Os horários das obras vão para a agenda de contact@ftdecordesign.com, que precisa estar compartilhada com essa conta (permissão Fazer alterações nos eventos).';
const MISSING_SCOPE_MSG = 'A conta Google conectada não tem permissão de Agenda. Em Usuários > Integrações, clique em Reconectar Google e marque o Google Calendar. A agenda de contact@ftdecordesign.com precisa estar compartilhada com essa conta. Ative também a Google Calendar API no projeto do Google Cloud.';
const MIGRATION_MSG = 'A agenda ainda não está no banco. Aplique o arquivo db/ft015-job-calendar.sql no Supabase e tente de novo. O restante das obras continua funcionando.';

function jobsCalendarId() {
  const id = String(process.env.GOOGLE_JOBS_CALENDAR_ID == null ? '' : process.env.GOOGLE_JOBS_CALENDAR_ID).trim();
  return id || COMPANY_MAILBOX;
}

function calendarNotSharedMessage(calendarId) {
  const id = String(calendarId || jobsCalendarId());
  if (id.toLowerCase() === COMPANY_MAILBOX) {
    return 'A conta conectada não tem acesso de edição à agenda contact@ftdecordesign.com. Compartilhe a agenda da contact@ com a conta conectada com a permissão Fazer alterações nos eventos.';
  }
  return `A conta conectada não tem acesso de edição à agenda ${id}. Compartilhe essa agenda com a conta conectada com a permissão Fazer alterações nos eventos.`;
}

// A coluna nasceu com default 'primary'. Isso nao escolhe agenda: so vale
// quando a linha ja tem evento (ou um id gravado por uma sincronizacao anterior
// que nao seja esse default). Criar usa a agenda configurada e grava o id.
function calendarIdFor(row) {
  const stored = row && String(row.google_calendar_id || '').trim();
  if (stored && row.google_event_id) return stored;
  if (stored && stored !== 'primary') return stored;
  return jobsCalendarId();
}

class CalendarError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ── horario de Nova York (mesma conta usada na tela de Obras) ──────────────
function nyWallParts(date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);
  const g = k => (parts.find(p => p.type === k) || {}).value || '';
  let hour = g('hour');
  if (hour === '24') hour = '00';
  return { Y: Number(g('year')), M: Number(g('month')), D: Number(g('day')), h: Number(hour), mi: Number(g('minute')), s: Number(g('second')) };
}

function nyWallToUtc(local) {
  const m = String(local == null ? '' : local).trim().match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) throw new Error('Data/hora inválida.');
  const Y = Number(m[1]);
  const Mo = Number(m[2]);
  const D = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6] || 0);
  if (Mo < 1 || Mo > 12 || D < 1 || D > 31 || h > 23 || mi > 59 || s > 59) throw new Error('Data/hora inválida.');
  let utc = Date.UTC(Y, Mo - 1, D, h, mi, s);
  for (let i = 0; i < 4; i++) {
    const wall = nyWallParts(new Date(utc));
    if ([wall.Y, wall.M, wall.D, wall.h, wall.mi, wall.s].some(n => Number.isNaN(n))) break;
    const asIf = Date.UTC(wall.Y, wall.M - 1, wall.D, wall.h, wall.mi, wall.s);
    const want = Date.UTC(Y, Mo - 1, D, h, mi, s);
    const diff = want - asIf;
    if (diff === 0) return new Date(utc).toISOString();
    utc += diff;
  }
  return new Date(utc).toISOString();
}

function utcToNyLocal(iso) {
  const w = nyWallParts(new Date(iso));
  if ([w.Y, w.M, w.D, w.h, w.mi, w.s].some(n => Number.isNaN(n))) throw new Error('Data/hora inválida.');
  const p = n => String(n).padStart(2, '0');
  return `${w.Y}-${p(w.M)}-${p(w.D)}T${p(w.h)}:${p(w.mi)}:${p(w.s)}`;
}

function utcToNyWall(iso) {
  return utcToNyLocal(iso).slice(0, 16);
}

function cleanText(s, n) {
  return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n);
}

function clientNameOf(project) {
  const c = project && project.clients;
  if (Array.isArray(c)) return cleanText(c[0] && c[0].name, 120) || 'Cliente';
  return cleanText(c && c.name, 120) || 'Cliente';
}

function eventBody(appt, project) {
  const client = clientNameOf(project);
  const service = cleanText(project && project.name, 140) || 'Obra';
  const kind = KIND_LABEL[appt.kind] || 'Outro';
  const summary = `${kind} - ${client} - ${service}`.replace(/\s+/g, ' ').slice(0, 180);
  const location = cleanText(appt.location, 500);
  const link = `${APP_ORIGIN}/projects?obra=${appt.project_id}`;
  const lines = [
    `Obra: ${service}`,
    `Cliente: ${client}`,
    `Tipo: ${kind}`,
    `Abrir no ERP: ${link}`,
  ];
  const notes = cleanText(appt.notes, 1500);
  if (notes) lines.push('', notes);
  const body = {
    summary,
    description: lines.join('\n'),
    start: { dateTime: utcToNyLocal(appt.starts_at), timeZone: TZ },
    end: { dateTime: utcToNyLocal(appt.ends_at), timeZone: TZ },
    extendedProperties: {
      private: { erpAppointmentId: String(appt.id), erpProjectId: String(appt.project_id) },
    },
  };
  if (location) body.location = location;
  return body;
}

function owns(event, appointmentId) {
  const priv = event && event.extendedProperties && event.extendedProperties.private;
  return !!(priv && priv.erpAppointmentId === appointmentId);
}

// ---- Home Care (FT-018): visitas de limpeza em homecare_visits ----
const HC_MIGRATION_MSG = 'O CRM da Home Care ainda não está no banco. Aplique o arquivo db/ft018-homecare-crm.sql no Supabase e tente de novo.';
const HC_DAY = { sun: 'Dom', mon: 'Seg', tue: 'Ter', wed: 'Qua', thu: 'Qui', fri: 'Sex', sat: 'Sáb' };
const HC_KIND = { first: '1ª limpeza', cleaning: 'Limpeza', visit: 'Visita' };

function money(n) {
  const v = Number(n);
  return Number.isFinite(v) ? '$' + Math.round(v).toLocaleString('en-US') : '';
}

function hcEventBody(visit, client) {
  const c = client || {};
  const name = cleanText(c.name, 120) || 'Cliente';
  const kind = HC_KIND[visit.kind] || 'Limpeza';
  const summary = `Home Care · ${kind} · ${name}`.replace(/\s+/g, ' ').slice(0, 180);
  const link = `${APP_ORIGIN}/homecare-crm?id=${c.id || visit.client_id}`;
  const tipo = (c.mode === 'res' ? 'Residencial' : 'Comercial') + (c.kind && c.mode !== 'res' ? ' · ' + cleanText(c.kind, 60) : '');
  const lines = [`Home Care — limpeza de janelas (${tipo})`, `Cliente: ${name}`];
  const contact = [cleanText(c.contact_name, 80) + (c.contact_role ? ` (${cleanText(c.contact_role, 40)})` : ''), cleanText(c.phone, 40), cleanText(c.email, 120)].filter(Boolean).join(' · ');
  if (contact) lines.push(`Contato: ${contact}`);
  if (c.address) lines.push(`Endereço: ${cleanText(c.address, 300)}`);
  const bill = c.quote && c.quote.billing && typeof c.quote.billing === 'object' ? c.quote.billing : null;
  if (c.plan_name) {
    const pay = bill && Number.isFinite(Number(bill.entry)) && Number(bill.installments) > 0
      ? ` · entrada ${money(bill.entry)} + ${Number(bill.installments)}x ${'$' + Number(bill.installment || 0).toFixed(2)}`
      : (c.price_month != null ? ` · ${money(c.price_month)}/mês` : '');
    lines.push(`Plano: ${cleanText(c.plan_name, 40)}` + (c.price_visit != null ? ` · ${money(c.price_visit)}/visita` : '') + pay);
  }
  const days = Array.isArray(c.best_days) ? c.best_days.map(d => HC_DAY[d]).filter(Boolean) : [];
  const hrs = c.best_time_from ? String(c.best_time_from).slice(0, 5) + (c.best_time_to ? '–' + String(c.best_time_to).slice(0, 5) : '') : '';
  if (days.length || hrs) lines.push(`Melhor dia/horário: ${[days.join(', '), hrs].filter(Boolean).join(' · ')}`);
  if (c.access_notes) lines.push(`Acesso: ${cleanText(c.access_notes, 600)}`);
  const q = c.quote && typeof c.quote === 'object' ? c.quote : null;
  const service = q && Array.isArray(q.service_lines) ? q.service_lines.map(x => cleanText(x, 200)).filter(Boolean).slice(0, 30) : [];
  if (service.length) lines.push('', 'Serviço:', ...service.map(x => '- ' + x));
  const extras = q && Array.isArray(q.extras) ? q.extras.filter(x => Array.isArray(x) && x[0]).slice(0, 10) : [];
  if (visit.kind === 'first' && extras.length) lines.push('', 'Extras nesta 1ª visita: ' + extras.map(x => `${cleanText(x[0], 80)} ${money(x[2])}`).join('; '));
  const notes = cleanText(visit.notes, 1500);
  if (notes) lines.push('', `Observação: ${notes}`);
  lines.push('', `Foto da fachada e ficha completa: ${link}`);
  const body = {
    summary,
    description: lines.join('\n').slice(0, 7000),
    start: { dateTime: utcToNyLocal(visit.starts_at), timeZone: TZ },
    end: { dateTime: utcToNyLocal(visit.ends_at), timeZone: TZ },
    extendedProperties: {
      private: { erpAppointmentId: String(visit.id), erpHomecareClientId: String(c.id || visit.client_id) },
    },
  };
  const location = cleanText(c.address, 500);
  if (location) body.location = location;
  return body;
}

function interpretGoogle(status, body, calendarId) {
  const e = (body && body.error) || {};
  const reason = String((e.errors && e.errors[0] && e.errors[0].reason) || e.status || '');
  const msg = String(e.message || '');
  if (reason === 'accessNotConfigured' || /calendar api has not been used|it is disabled/i.test(msg)) {
    return { code: 'calendar_api_disabled', message: 'A API Google Calendar não está ativada no projeto do Google Cloud. Ative “Google Calendar API” nesse projeto e tente de novo.' };
  }
  if (status === 401 || reason === 'authError' || reason === 'invalid_grant') {
    return { code: 'invalid_grant', message: 'A autorização do Google expirou ou foi revogada. Em Usuários > Integrações, clique em Reconectar Google.' };
  }
  if (status === 429 || reason === 'rateLimitExceeded') {
    return { code: 'rate_limit', message: 'O Google limitou as consultas da agenda. Espere um minuto e tente de novo.' };
  }
  if (/insufficient/i.test(reason + ' ' + msg) || reason === 'ACCESS_TOKEN_SCOPE_INSUFFICIENT') {
    return { code: 'missing_scope', message: MISSING_SCOPE_MSG };
  }
  if (status === 403 || reason === 'requiredAccessLevel' || reason === 'forbidden') {
    return { code: 'calendar_not_shared', message: calendarNotSharedMessage(calendarId) };
  }
  if (status === 404 || status === 410 || reason === 'notFound') {
    return { code: 'not_found', message: 'Evento não encontrado na agenda.' };
  }
  return { code: String(reason || status || 'google_error'), message: `O Google recusou a alteração da agenda (${reason || status}). Tente de novo em alguns minutos.` };
}

function isMissingTable(err) {
  const m = String((err && (err.message || err.code)) || err || '');
  return /PGRST204|PGRST205|42P01|schema cache|does not exist/i.test(m);
}

function mapError(e) {
  if (e && e.code === 'migration_required') return { status: 503, code: e.code, error: e.message };
  if (isMissingTable(e)) return { status: 503, code: 'migration_required', error: MIGRATION_MSG };
  if (e && e.code === 'not_connected') return { status: 409, code: e.code, error: e.message };
  if (e && e.code === 'missing_scope') return { status: 409, code: e.code, error: e.message };
  if (e && e.code === 'calendar_not_shared') return { status: 409, code: e.code, error: e.message };
  if (e && e.code === 'invalid_grant') return { status: 409, code: e.code, error: e.message };
  if (e && e.code === 'invalid_client') return { status: 409, code: e.code, error: e.message };
  if (e && e.code === 'calendar_api_disabled') return { status: 409, code: e.code, error: e.message };
  if (e && e.code === 'rate_limit') return { status: 429, code: e.code, error: e.message };
  if (e && e.code === 'bad_request' || e && e.code === 'bad_time') return { status: 400, code: e.code, error: e.message };
  if (e instanceof CalendarError) return { status: 409, code: e.code || 'error', error: e.message };
  return { status: 500, code: 'error', error: 'Não foi possível atualizar a agenda. Tente de novo.' };
}

function googleRange(event) {
  if (event && event.start && event.start.dateTime && event.end && event.end.dateTime) {
    const start = new Date(event.start.dateTime);
    const end = new Date(event.end.dateTime);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
    return { start: start.toISOString(), end: end.toISOString() };
  }
  if (event && event.start && event.start.date && event.end && event.end.date) {
    return { start: nyWallToUtc(event.start.date + 'T00:00'), end: nyWallToUtc(event.end.date + 'T00:00') };
  }
  return null;
}

function compareRemote(row, event) {
  const range = googleRange(event);
  if (!range) return { remote_status: 'moved', remote_starts_at: null, remote_ends_at: null };
  const same = Math.abs(new Date(range.start) - new Date(row.starts_at)) < 60000
    && Math.abs(new Date(range.end) - new Date(row.ends_at)) < 60000;
  if (same) return { remote_status: 'ok', remote_starts_at: null, remote_ends_at: null };
  return { remote_status: 'moved', remote_starts_at: range.start, remote_ends_at: range.end };
}

function isEventItemUrl(url) {
  return /\/calendars\/[^/]+\/events\/[^/?]+/.test(String(url).split('?')[0]);
}

function googleClient(fetchImpl, accessToken, calendarId) {
  const id = calendarId || jobsCalendarId();
  const base = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(id)}/events`;
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };
  async function call(url, opts, attempt) {
    const res = await fetchImpl(url, Object.assign({ headers }, opts || {}));
    const text = await res.text();
    let body = null;
    if (text) {
      try { body = JSON.parse(text); } catch { body = { error: { message: text.slice(0, 160) } }; }
    }
    if ((res.status === 429 || res.status >= 500) && (attempt || 0) < 1) {
      await new Promise(r => setTimeout(r, 300));
      return call(url, opts, (attempt || 0) + 1);
    }
    // 404/410 na colecao (ou na propria agenda) = agenda inexistente ou nao compartilhada.
    // 404 num evento especifico continua significando que o evento sumiu.
    if ((res.status === 404 || res.status === 410) && !isEventItemUrl(url)) {
      throw new CalendarError('calendar_not_shared', calendarNotSharedMessage(id));
    }
    if (res.status === 404 || res.status === 410) return { missing: true, body: body || {} };
    if (!res.ok) {
      const info = interpretGoogle(res.status, body, id);
      throw new CalendarError(info.code, info.message);
    }
    return { missing: false, body: body || {} };
  }
  return {
    async get(eventId) {
      const r = await call(`${base}/${encodeURIComponent(eventId)}`);
      return r.missing ? null : r.body;
    },
    async find(appointmentId) {
      const q = new URLSearchParams({
        privateExtendedProperty: `erpAppointmentId=${appointmentId}`,
        showDeleted: 'false',
        maxResults: '5',
      });
      const r = await call(`${base}?${q}`);
      return (r.body && r.body.items) || [];
    },
    async patch(eventId, event) {
      const r = await call(`${base}/${encodeURIComponent(eventId)}`, { method: 'PATCH', body: JSON.stringify(event) });
      return r.missing ? null : r.body;
    },
    async insert(event) {
      const r = await call(base, { method: 'POST', body: JSON.stringify(event) });
      return r.body;
    },
    async remove(eventId) {
      await call(`${base}/${encodeURIComponent(eventId)}`, { method: 'DELETE' });
    },
  };
}

async function upsertGoogleEvent(google, { appointmentId, eventId, body }) {
  if (eventId) {
    const got = await google.get(eventId);
    if (got && got.status !== 'cancelled' && owns(got, appointmentId)) {
      const updated = await google.patch(eventId, body);
      if (updated && updated.id) return { action: 'updated', event: updated };
    }
  }
  const found = await google.find(appointmentId);
  const mine = (found || []).find(e => e && e.status !== 'cancelled' && owns(e, appointmentId));
  if (mine) {
    const updated = await google.patch(mine.id, body);
    if (updated && updated.id) return { action: 'updated', event: updated };
  }
  const created = await google.insert(body);
  if (!created || !created.id) throw new CalendarError('google_error', 'O Google não devolveu o identificador do evento.');
  return { action: 'created', event: created };
}

async function deleteGoogleEvent(google, { appointmentId, eventId }) {
  if (eventId) {
    const got = await google.get(eventId);
    if (got && owns(got, appointmentId)) await google.remove(eventId);
  }
  const found = await google.find(appointmentId);
  for (const e of found || []) {
    if (e && e.id && e.id !== eventId && owns(e, appointmentId)) await google.remove(e.id);
  }
}

function createService(deps) {
  const fetchImpl = (deps && deps.fetch) || fetch;
  const sb = (deps && deps.sb) || defaultSb;
  const profileOf = (deps && deps.profileOf) || (authorization => defaultProfileOf(authorization, fetchImpl));

  async function accessTokenFrom(refreshToken) {
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: process.env.GOOGLE_CLIENT_ID || '',
        client_secret: process.env.GOOGLE_CLIENT_SECRET || '',
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (!j.access_token) {
      const code = j.error || `http_${res.status}`;
      if (code === 'invalid_grant') throw new CalendarError('invalid_grant', 'A autorização do Google expirou ou foi revogada. Em Usuários > Integrações, clique em Reconectar Google.');
      if (code === 'invalid_client') throw new CalendarError('invalid_client', 'As credenciais Google do servidor não conferem. Confira GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET na Vercel.');
      throw new CalendarError('invalid_grant', 'Não foi possível renovar o acesso ao Google. Em Usuários > Integrações, clique em Reconectar Google.');
    }
    return j.access_token;
  }

  async function loadGoogleAuth() {
    const rows = await sb(`api_secrets?key_name=eq.${SECRET_KEY}&select=secret_value,meta&limit=1`);
    const row = rows && rows[0];
    if (!row || !row.secret_value) throw new CalendarError('not_connected', NOT_CONNECTED_MSG);
    const parts = String((row.meta && row.meta.scope) || '').split(/\s+/).filter(Boolean);
    if (!parts.includes(CALENDAR_SCOPE) && !parts.includes(CALENDAR_SCOPE_FULL)) {
      throw new CalendarError('missing_scope', MISSING_SCOPE_MSG);
    }
    const access = await accessTokenFrom(row.secret_value);
    return { access, email: (row.meta && row.meta.email) || null };
  }

  async function loadAppt(id) {
    const rows = await sb(
      `project_appointments?id=eq.${encodeURIComponent(id)}&select=id,project_id,kind,starts_at,ends_at,notes,location,google_event_id,google_calendar_id,sync_status,sync_error,projects(id,name,clients(name))&limit=1`
    );
    return rows && rows[0] ? rows[0] : null;
  }

  async function markError(id, message) {
    try {
      await sb(`project_appointments?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ sync_status: 'error', sync_error: String(message || '').slice(0, 500) }),
      });
    } catch (_) { /* a obra continua com o horario; a tela mostra o erro da resposta */ }
  }

  function mustUuid(value, label) {
    const id = String(value || '').trim();
    if (!UUID_RE.test(id)) throw new CalendarError('bad_request', label || 'Identificador inválido.');
    return id;
  }

  async function doPush(res, body) {
    const id = mustUuid(body.id, 'Informe o compromisso.');
    const row = await loadAppt(id);
    if (!row) return res.status(404).json({ ok: false, error: 'Compromisso não encontrado.', code: 'not_found' });
    if (!(new Date(row.ends_at) > new Date(row.starts_at))) {
      return res.status(400).json({ ok: false, error: 'O fim precisa ser depois do início.', code: 'bad_time' });
    }
    try {
      const auth = await loadGoogleAuth();
      const calendarId = calendarIdFor(row);
      const google = googleClient(fetchImpl, auth.access, calendarId);
      const built = eventBody(row, row.projects || {});
      const result = await upsertGoogleEvent(google, {
        appointmentId: id,
        eventId: row.google_event_id || null,
        body: built,
      });
      await sb(`project_appointments?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          google_event_id: result.event.id,
          google_calendar_id: calendarId,
          google_html_link: result.event.htmlLink || null,
          sync_status: 'synced',
          sync_error: null,
          remote_status: 'ok',
          remote_starts_at: null,
          remote_ends_at: null,
        }),
      });
      return res.status(200).json({
        ok: true,
        action: result.action,
        google_event_id: result.event.id,
        google_calendar_id: calendarId,
        warning: null,
      });
    } catch (e) {
      if (isMissingTable(e)) throw e;
      const mapped = mapError(e);
      await markError(id, mapped.error);
      return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
    }
  }

  async function doRemove(res, body) {
    const id = mustUuid(body.id, 'Informe o compromisso.');
    const row = await loadAppt(id);
    if (!row) return res.status(404).json({ ok: false, error: 'Compromisso não encontrado.', code: 'not_found' });
    const anchored = !!(row.google_event_id || row.sync_status === 'synced');
    let auth = null;
    try {
      auth = await loadGoogleAuth();
    } catch (e) {
      if (anchored || isMissingTable(e)) {
        const mapped = mapError(e);
        if (anchored) await markError(id, mapped.error);
        return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
      }
    }
    if (auth) {
      try {
        const google = googleClient(fetchImpl, auth.access, calendarIdFor(row));
        await deleteGoogleEvent(google, { appointmentId: id, eventId: row.google_event_id || null });
      } catch (e) {
        if (isMissingTable(e)) throw e;
        const mapped = mapError(e);
        await markError(id, mapped.error);
        return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
      }
    }
    await sb(`project_appointments?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
    return res.status(200).json({ ok: true });
  }

  async function doPurge(res, body) {
    const projectId = mustUuid(body.project_id, 'Informe a obra.');
    const rows = await sb(`project_appointments?project_id=eq.${encodeURIComponent(projectId)}&select=id,google_event_id,google_calendar_id,sync_status`);
    const list = Array.isArray(rows) ? rows : [];
    if (!list.length) return res.status(200).json({ ok: true, removed: 0 });
    const anchored = list.some(r => r.google_event_id || r.sync_status === 'synced');
    let auth = null;
    try {
      auth = await loadGoogleAuth();
    } catch (e) {
      if (anchored || isMissingTable(e)) {
        const mapped = mapError(e);
        return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
      }
    }
    if (auth) {
      for (const r of list) {
        try {
          const google = googleClient(fetchImpl, auth.access, calendarIdFor(r));
          await deleteGoogleEvent(google, { appointmentId: r.id, eventId: r.google_event_id || null });
        } catch (e) {
          const mapped = mapError(e);
          return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
        }
      }
    }
    return res.status(200).json({ ok: true, removed: list.length });
  }

  async function doReconcile(res) {
    let auth;
    try {
      auth = await loadGoogleAuth();
    } catch (e) {
      const mapped = mapError(e);
      return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
    }
    const from = new Date(Date.now() - 7 * 86400000).toISOString();
    const to = new Date(Date.now() + 60 * 86400000).toISOString();
    const rows = await sb(
      `project_appointments?google_event_id=not.is.null&and=(starts_at.lte.${encodeURIComponent(to)},ends_at.gte.${encodeURIComponent(from)})&order=starts_at.asc&limit=25&select=id,google_event_id,google_calendar_id,starts_at,ends_at`
    );
    const list = Array.isArray(rows) ? rows : [];
    let moved = 0;
    let deleted = 0;
    let unchanged = 0;
    for (const r of list) {
      const google = googleClient(fetchImpl, auth.access, calendarIdFor(r));
      let ev = null;
      try {
        ev = await google.get(r.google_event_id);
      } catch (e) {
        const mapped = mapError(e);
        return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
      }
      let patch;
      if (!ev || ev.status === 'cancelled' || !owns(ev, r.id)) {
        const found = await google.find(r.id);
        const mine = (found || []).find(e => e && e.status !== 'cancelled' && owns(e, r.id));
        if (!mine) {
          patch = { remote_status: 'deleted', remote_starts_at: null, remote_ends_at: null };
          deleted += 1;
        } else {
          patch = compareRemote(r, mine);
          if (patch.remote_status === 'moved') moved += 1;
          else unchanged += 1;
        }
      } else {
        patch = compareRemote(r, ev);
        if (patch.remote_status === 'moved') moved += 1;
        else unchanged += 1;
      }
      await sb(`project_appointments?id=eq.${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(patch),
      });
    }
    return res.status(200).json({ ok: true, checked: list.length, moved, deleted, unchanged });
  }

  // ---- Home Care ----
  async function loadHcVisit(id) {
    const rows = await sb(
      `homecare_visits?id=eq.${encodeURIComponent(id)}&select=id,client_id,kind,status,starts_at,ends_at,notes,google_event_id,google_calendar_id,sync_status,homecare_clients(*)&limit=1`
    );
    return rows && rows[0] ? rows[0] : null;
  }

  async function markHcError(id, message) {
    try {
      await sb(`homecare_visits?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ sync_status: 'error', sync_error: String(message || '').slice(0, 500) }),
      });
    } catch (_) { /* a visita continua salva; a tela mostra o erro */ }
  }

  function hcMigration(res) {
    return res.status(503).json({ ok: false, error: HC_MIGRATION_MSG, code: 'migration_required' });
  }

  async function doHcPush(res, body) {
    const id = mustUuid(body.id, 'Informe a visita.');
    let row;
    try { row = await loadHcVisit(id); } catch (e) { if (isMissingTable(e)) return hcMigration(res); throw e; }
    if (!row) return res.status(404).json({ ok: false, error: 'Visita não encontrada.', code: 'not_found' });
    if (!(new Date(row.ends_at) > new Date(row.starts_at))) {
      return res.status(400).json({ ok: false, error: 'O fim precisa ser depois do início.', code: 'bad_time' });
    }
    try {
      const auth = await loadGoogleAuth();
      const calendarId = calendarIdFor(row);
      const google = googleClient(fetchImpl, auth.access, calendarId);
      const result = await upsertGoogleEvent(google, {
        appointmentId: id,
        eventId: row.google_event_id || null,
        body: hcEventBody(row, row.homecare_clients || {}),
      });
      await sb(`homecare_visits?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          google_event_id: result.event.id,
          google_calendar_id: calendarId,
          google_html_link: result.event.htmlLink || null,
          sync_status: 'synced',
          sync_error: null,
        }),
      });
      return res.status(200).json({ ok: true, action: result.action, google_event_id: result.event.id, google_calendar_id: calendarId });
    } catch (e) {
      if (isMissingTable(e)) return hcMigration(res);
      const mapped = mapError(e);
      await markHcError(id, mapped.error);
      return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
    }
  }

  async function doHcRemove(res, body) {
    const id = mustUuid(body.id, 'Informe a visita.');
    let row;
    try { row = await loadHcVisit(id); } catch (e) { if (isMissingTable(e)) return hcMigration(res); throw e; }
    if (!row) return res.status(404).json({ ok: false, error: 'Visita não encontrada.', code: 'not_found' });
    const anchored = !!(row.google_event_id || row.sync_status === 'synced');
    let auth = null;
    try {
      auth = await loadGoogleAuth();
    } catch (e) {
      if (anchored) {
        const mapped = mapError(e);
        await markHcError(id, mapped.error);
        return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
      }
    }
    if (auth) {
      try {
        const google = googleClient(fetchImpl, auth.access, calendarIdFor(row));
        await deleteGoogleEvent(google, { appointmentId: id, eventId: row.google_event_id || null });
      } catch (e) {
        const mapped = mapError(e);
        await markHcError(id, mapped.error);
        return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
      }
    }
    await sb(`homecare_visits?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
    return res.status(200).json({ ok: true });
  }

  async function handleTask(req, res) {
    try {
      if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST' });
      const task = req.query && req.query.task;
      const profile = await profileOf(req.headers.authorization || req.headers.Authorization || '');
      if (!profile || !(profile.status === 'approved' || profile.role === 'admin')) {
        return res.status(401).json({ ok: false, error: 'Unauthorized' });
      }
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      body = body && typeof body === 'object' ? body : {};
      if (task === 'calendar-push') return await doPush(res, body);
      if (task === 'calendar-remove') return await doRemove(res, body);
      if (task === 'calendar-purge') return await doPurge(res, body);
      if (task === 'calendar-reconcile') return await doReconcile(res);
      if (task === 'calendar-hc-push') return await doHcPush(res, body);
      if (task === 'calendar-hc-remove') return await doHcRemove(res, body);
      return res.status(400).json({ ok: false, error: 'task desconhecida' });
    } catch (e) {
      const mapped = mapError(e);
      return res.status(mapped.status).json({ ok: false, error: mapped.error, code: mapped.code });
    }
  }

  return { handleTask };
}

async function defaultSb(path, opts) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  if (!key) throw new CalendarError('config', 'Servidor sem chave do Supabase.');
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: (opts && opts.method) || 'GET',
    headers: Object.assign({
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    }, (opts && opts.headers) || {}),
    body: opts && opts.body,
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!res.ok) {
    const msg = typeof body === 'string' ? body : JSON.stringify(body);
    throw new Error(`supabase ${res.status}: ${msg}`.slice(0, 400));
  }
  return body;
}

async function defaultProfileOf(authorization, fetchImpl) {
  if (!String(authorization).startsWith('Bearer ')) return null;
  const u = await fetchImpl(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: authorization } });
  if (!u.ok) return null;
  const user = await u.json();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
  const p = await fetch(`${SUPABASE_URL}/rest/v1/user_profiles?id=eq.${encodeURIComponent(user.id)}&select=role,status&limit=1`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!p.ok) return null;
  const rows = await p.json();
  return rows && rows[0] ? rows[0] : null;
}

const live = createService();

module.exports = {
  handleTask: (req, res) => live.handleTask(req, res),
  createService,
  nyWallToUtc,
  utcToNyLocal,
  utcToNyWall,
  eventBody,
  hcEventBody,
  HC_MIGRATION_MSG,
  interpretGoogle,
  upsertGoogleEvent,
  deleteGoogleEvent,
  googleClient,
  compareRemote,
  owns,
  TZ,
  CALENDAR_SCOPE,
  COMPANY_MAILBOX,
  APP_ORIGIN,
  MIGRATION_MSG,
  jobsCalendarId,
  calendarIdFor,
  calendarNotSharedMessage,
};
