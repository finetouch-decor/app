'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');

function htmlFiles() {
  return fs.readdirSync(root).filter(f => f.endsWith('.html')).map(f => path.join(root, f));
}

test('cada menu lateral tem Agenda logo depois de Obras', () => {
  const pages = htmlFiles().filter(f => fs.readFileSync(f, 'utf8').includes('sidebar-nav'));
  assert.ok(pages.length >= 19);
  for (const file of pages) {
    const html = fs.readFileSync(file, 'utf8');
    const navStart = html.indexOf('<nav class="sidebar-nav"');
    assert.ok(navStart > 0, path.basename(file) + ' sem nav');
    const nav = html.slice(navStart, html.indexOf('</nav>', navStart));
    const obras = nav.indexOf('href="/projects"');
    const agenda = nav.indexOf('href="/agenda"');
    assert.ok(obras > 0, path.basename(file) + ' sem Obras');
    assert.ok(agenda > obras, path.basename(file) + ' Agenda nao fica depois de Obras');
    const between = nav.slice(obras, agenda);
    assert.equal((between.match(/href="/g) || []).length, 1, path.basename(file) + ' tem outro link entre Obras e Agenda');
    assert.match(nav.slice(agenda, agenda + 80), /📅<\/span>Agenda/);
    const afterObras = nav.slice(obras);
    const next = afterObras.slice(afterObras.indexOf('\n') + 1);
    assert.match(next, /^\s*<a class="nav-item" href="\/agenda">/, path.basename(file));
  }
});

test('a rota /agenda reaproveita a pagina de obras', () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const rule = vercel.rewrites.find(r => r.source === '/agenda');
  assert.equal(rule.destination, '/projects.html');
  const apiFiles = fs.readdirSync(path.join(root, 'api')).filter(f => f.endsWith('.js'));
  assert.equal(apiFiles.length, 12);
});

test('grade do mes, semana com horarios e obras sem data', () => {
  const html = fs.readFileSync(path.join(root, 'projects.html'), 'utf8');
  let script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function init'));
  script = script.replace(/\nmarkAgendaNav\(\);\s*\ninit\(\);\s*$/, `
location.pathname = '/agenda';
markAgendaNav();
allProjects = [
  { id: '22222222-2222-4222-8222-222222222222', name: 'Fireplace', status: 'active', clients: { name: 'Cliente Exemplo' }, address: '10 Example', city: 'Orlando', state: 'FL', project_type: 'residential', budget: 1, _revenue: 0, _cost: 0, _profit: 0 },
  { id: '33333333-3333-4333-8333-333333333333', name: 'Sem horario', status: 'active', clients: { name: 'Outro Cliente' }, project_type: 'residential', budget: 1, _revenue: 0, _cost: 0, _profit: 0 },
  { id: '44444444-4444-4444-8444-444444444444', name: 'Fechada', status: 'completed', clients: { name: 'Ja foi' }, project_type: 'residential', budget: 1, _revenue: 0, _cost: 0, _profit: 0 }
];
allAppts = [
  { id: '11111111-1111-4111-8111-111111111111', project_id: '22222222-2222-4222-8222-222222222222', kind: 'install', starts_at: '2026-01-06T13:00:00.000Z', ends_at: '2026-01-08T22:00:00.000Z', location: '10 Example St', sync_status: 'synced', remote_status: 'ok' },
  { id: '55555555-5555-4555-8555-555555555555', project_id: '22222222-2222-4222-8222-222222222222', kind: 'visit', starts_at: '2026-01-06T15:00:00.000Z', ends_at: '2026-01-06T17:00:00.000Z', sync_status: 'synced', remote_status: 'ok' }
];
allBlog = [
  { id: '66666666-6666-4666-8666-666666666666', channel: 'blog', title: 'Guia de painel', status: 'pending_approval', scheduled_date: '2026-01-06', body: 'Rascunho de exemplo', meta: { slug: 'guia-de-painel' } },
  { id: '77777777-7777-4777-8777-777777777777', channel: 'blog', title: 'Ja no ar', status: 'published', published_at: '2026-01-09T15:00:00.000Z', body: 'Publicado' },
  { id: '88888888-8888-4888-8888-888888888888', channel: 'blog', title: 'Aprovado', status: 'approved', scheduled_date: '2026-01-12' },
  { id: '99999999-9999-4999-8999-999999999999', channel: 'blog', title: 'Sem data', status: 'draft', scheduled_date: null },
  { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', channel: 'instagram', title: 'Story da obra', status: 'approved', scheduled_date: '2026-01-06' },
  { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', channel: 'blog', title: 'A & B <tag>', status: 'changes_requested', scheduled_date: '2026-01-07', body: '<script>alert(1)</script>' }
];
showBlog = true;
blogUnavailable = null;
agendaUnavailable = null;
agendaMode = 'month';
agendaCursor = '2026-01-01';
renderAgenda();
globalThis.__month = document.getElementById('agenda-grid').innerHTML;
globalThis.__uns = document.getElementById('agenda-unscheduled').innerHTML;
globalThis.__label = document.getElementById('agenda-label').textContent;
agendaMode = 'week';
agendaCursor = '2026-01-04';
renderAgenda();
globalThis.__week = document.getElementById('agenda-grid').innerHTML;
setShowBlog(false);
globalThis.__hidden = document.getElementById('agenda-grid').innerHTML;
setShowBlog(true);
openBlog('66666666-6666-4666-8666-666666666666');
globalThis.__blogTitle = document.getElementById('blog-modal-title').textContent;
globalThis.__blogStatus = document.getElementById('blog-modal-status').textContent;
globalThis.__blogBody = document.getElementById('blog-modal-body').textContent;
globalThis.__blogSlug = document.getElementById('blog-modal-slug').textContent;
globalThis.__blogOpen = document.getElementById('modal-blog').classList.contains('open');
`);
  const els = {};
  function makeEl(id) {
    const classes = new Set();
    const el = {
      id,
      style: {},
      dataset: {},
      value: '',
      innerHTML: '',
      textContent: '',
      classList: {
        add(n) { classes.add(n); },
        remove(n) { classes.delete(n); },
        toggle(n, force) {
          const on = force === undefined ? !classes.has(n) : !!force;
          if (on) classes.add(n); else classes.delete(n);
        },
        contains(n) { return classes.has(n); },
      },
    };
    els[id || ('n' + Math.random())] = el;
    return el;
  }
  const obras = makeEl('nav-obras');
  obras.getAttribute = () => '/projects';
  const agenda = makeEl('nav-agenda');
  const document = {
    getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
    querySelector() { return makeEl(); },
    querySelectorAll(sel) {
      if (sel === 'a.nav-item[href="/projects"]') return [obras];
      if (sel === 'a.nav-item[href="/agenda"]') return [agenda];
      return [];
    },
  };
  const db = {
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange() {} },
    from() { return { select() { return this; }, order() { return this; }, eq() { return this; } }; },
  };
  const context = {
    window: { supabase: { createClient: () => db }, innerWidth: 390, location: {}, addEventListener() {} },
    document,
    location: { pathname: '/agenda', search: '' },
    history: { pushState() {} },
    console,
    URL,
    URLSearchParams,
    Intl,
    Date,
    fetch: async () => { throw new Error('sem rede'); },
    setTimeout,
    clearTimeout,
    globalThis: null,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(script, context);

  assert.equal(agenda.classList.contains('active'), true);
  assert.equal(obras.classList.contains('active'), false);

  const month = context.__month;
  assert.equal((month.match(/class="cal-dow"/g) || []).length, 7);
  assert.match(month, /cal-k-install/);
  assert.match(month, /cal-k-visit/);
  assert.match(month, /grid-column:3 \/ span 3/);
  assert.match(month, /openAppt\('22222222-2222-4222-8222-222222222222'/);
  assert.match(month, /startApptOnDay\('2026-01-06'\)/);
  assert.match(month, /Cliente Exemplo/);
  assert.doesNotMatch(month, /<script>/);
  assert.match(context.__label, /janeiro de 2026/i);
  assert.match(context.__uns, /Sem data/);
  assert.match(context.__uns, /Sem horario/);
  assert.doesNotMatch(context.__uns, /Fireplace/);
  assert.doesNotMatch(context.__uns, /Fechada/);

  const week = context.__week;
  assert.match(week, /class="cal-slot"/);
  assert.match(week, /class="cal-block cal-k-install"/);
  assert.match(week, /class="cal-block cal-k-visit"/);
  assert.match(week, /cal-spanbars/);
  assert.match(week, /grid-column:3 \/ span 3/);
  assert.match(week, /height:\d+px/);
  assert.match(html, /@media\(max-width:860px\)/);
  assert.match(html, /overflow-x:auto/);
  assert.match(html, /id="tab-agenda"/);
  assert.match(html, /id="agenda-week"/);
  assert.match(html, /id="agenda-month"/);
  assert.match(html, /id="agenda-show-blog"/);
  assert.match(html, /id="modal-blog"/);
  assert.match(html, /cal-k-blog/);
  assert.match(month, /cal-k-blog/);
  assert.match(month, /Guia de painel · rascunho/);
  assert.match(month, /Ja no ar · publicado/);
  assert.match(month, /Aprovado · agendado/);
  assert.match(month, /A &amp; B &lt;tag&gt; · rascunho/);
  assert.match(month, /openBlog\('66666666-6666-4666-8666-666666666666'\)/);
  assert.doesNotMatch(month, /Sem data/);
  assert.doesNotMatch(month, /Story da obra/);
  assert.doesNotMatch(month, /<script>alert/);
  assert.doesNotMatch(month, /calendar-push/);
  assert.match(week, /cal-spanbars[\s\S]*cal-k-blog/);
  assert.doesNotMatch(week, /cal-block cal-k-blog/);
  assert.match(week, /Guia de painel · rascunho/);
  assert.match(context.__hidden, /cal-k-install/);
  assert.doesNotMatch(context.__hidden, /cal-k-blog/);
  assert.equal(context.__blogOpen, true);
  assert.equal(context.__blogTitle, 'Guia de painel');
  assert.match(context.__blogStatus, /rascunho · 06\/01\/2026/);
  assert.equal(context.__blogBody, 'Rascunho de exemplo');
  assert.equal(context.__blogSlug, '/blog/guia-de-painel');
  const blogSrc = html.slice(html.indexOf('async function loadBlogSchedule'), html.indexOf('function barHtml'));
  assert.doesNotMatch(blogSrc, /calendar-push|pushAppt|project_appointments/);
  assert.match(html, /task=calendar-push/);
});

async function bootAgenda(extra, onQuery) {
  const html = fs.readFileSync(path.join(root, 'projects.html'), 'utf8');
  let script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('function init'));
  script = script.replace(/\nmarkAgendaNav\(\);\s*\ninit\(\);\s*$/, '\n' + extra + '\n');
  const queries = [];
  const urls = [];
  function makeEl(id) {
    const classes = new Set();
    return {
      id,
      style: {},
      dataset: {},
      value: '',
      innerHTML: '',
      textContent: '',
      classList: {
        add(n) { classes.add(n); },
        remove(n) { classes.delete(n); },
        toggle(n, force) {
          const on = force === undefined ? !classes.has(n) : !!force;
          if (on) classes.add(n); else classes.delete(n);
        },
        contains(n) { return classes.has(n); },
      },
    };
  }
  const els = {};
  const document = {
    getElementById(id) { return els[id] || (els[id] = makeEl(id)); },
    querySelector() { return makeEl(); },
    querySelectorAll() { return []; },
  };
  const db = {
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange() {} },
    from(table) {
      const q = { table, cols: '', filters: [] };
      const api = {
        select(cols) { q.cols = cols || ''; return api; },
        order() { return api; },
        eq(col, val) { q.filters.push(col + '=' + val); return api; },
        then(resolve) {
          queries.push({ table: q.table, cols: q.cols, filters: q.filters.slice() });
          resolve(onQuery ? onQuery(q) : { data: [], error: null });
        },
      };
      return api;
    },
  };
  const context = {
    window: { supabase: { createClient: () => db }, innerWidth: 390, location: {}, addEventListener() {} },
    document,
    location: { pathname: '/agenda', search: '' },
    history: { pushState() {} },
    console,
    URL,
    URLSearchParams,
    Intl,
    Date,
    fetch: async (url) => { urls.push(String(url)); throw new Error('sem rede'); },
    setTimeout,
    clearTimeout,
    globalThis: null,
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(script, context);
  if (context.__ready) await context.__ready;
  return { context, queries, urls };
}

test('blog some se a coluna ou a tabela nao existir e a obra continua', async () => {
  const missingPublished = await bootAgenda(`
allAppts = [
  { id: '11111111-1111-4111-8111-111111111111', project_id: '22222222-2222-4222-8222-222222222222', kind: 'install', starts_at: '2026-01-06T13:00:00.000Z', ends_at: '2026-01-08T22:00:00.000Z', sync_status: 'synced' }
];
allProjects = [
  { id: '22222222-2222-4222-8222-222222222222', name: 'Fireplace', status: 'active', clients: { name: 'Cliente Exemplo' } }
];
agendaUnavailable = null;
showBlog = true;
agendaMode = 'month';
agendaCursor = '2026-01-01';
globalThis.__ready = (async () => {
  await loadBlogSchedule();
  renderAgenda();
  globalThis.__note = document.getElementById('agenda-blog-note').innerHTML;
  globalThis.__grid = document.getElementById('agenda-grid').innerHTML;
})();
`, (q) => {
    if (q.table !== 'content_queue') return { data: [], error: null };
    if (String(q.cols).includes('published_at')) {
      return { data: null, error: { code: 'PGRST204', message: "Could not find the 'published_at' column of 'content_queue' in the schema cache" } };
    }
    return {
      data: [
        { id: '66666666-6666-4666-8666-666666666666', channel: 'blog', title: 'Guia de painel', status: 'approved', scheduled_date: '2026-01-06', body: 'Texto' },
        { id: '77777777-7777-4777-8777-777777777777', channel: 'instagram', title: 'Story', status: 'approved', scheduled_date: '2026-01-06' },
        { id: '88888888-8888-4888-8888-888888888888', channel: 'blog', title: 'Sem data', status: 'draft', scheduled_date: null },
      ],
      error: null,
    };
  });
  assert.equal(missingPublished.queries.filter(q => q.table === 'content_queue').length, 2);
  assert.ok(missingPublished.queries.every(q => q.table !== 'content_queue' || q.filters.indexOf('channel=blog') >= 0));
  assert.equal(missingPublished.context.__note, '');
  assert.match(missingPublished.context.__grid, /Guia de painel · agendado/);
  assert.match(missingPublished.context.__grid, /cal-k-install/);
  assert.doesNotMatch(missingPublished.context.__grid, /Story/);
  assert.doesNotMatch(missingPublished.context.__grid, /Sem data/);
  assert.deepEqual(missingPublished.urls, []);

  const missingTable = await bootAgenda(`
allAppts = [
  { id: '11111111-1111-4111-8111-111111111111', project_id: '22222222-2222-4222-8222-222222222222', kind: 'install', starts_at: '2026-01-06T13:00:00.000Z', ends_at: '2026-01-08T22:00:00.000Z', sync_status: 'synced' }
];
agendaUnavailable = null;
showBlog = true;
agendaMode = 'month';
agendaCursor = '2026-01-01';
globalThis.__ready = (async () => {
  await loadBlogSchedule();
  renderAgenda();
  globalThis.__note = document.getElementById('agenda-blog-note').innerHTML;
  globalThis.__grid = document.getElementById('agenda-grid').innerHTML;
})();
`, () => ({ data: null, error: { code: 'PGRST205', message: "Could not find the table 'public.content_queue' in the schema cache" } }));
  assert.match(missingTable.context.__note, /content_queue/);
  assert.match(missingTable.context.__note, /scheduled_date/);
  assert.match(missingTable.context.__grid, /cal-k-install/);
  assert.doesNotMatch(missingTable.context.__grid, /cal-k-blog/);
  assert.deepEqual(missingTable.urls, []);
});
