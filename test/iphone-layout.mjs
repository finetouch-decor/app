// Renders every ERP page at iPhone size (390x844) with mocked auth/data.
// Asserts the page itself does not scroll sideways. Screenshots of the key
// pages go to /opt/cursor/artifacts/<phase>/.
//
//   PHASE=before node test/iphone-layout.mjs
//   PHASE=after  node test/iphone-layout.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire('/tmp/pw/package.json');
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const phase = process.env.PHASE || 'after';
const outDir = process.env.OUT_DIR || `/opt/cursor/artifacts/${phase}`;
const PORT = Number(process.env.PORT || 4173);

const rewrites = {
  '/': '/login.html',
  '/dashboard': '/dashboard.html',
  '/app': '/finetouch_crm_app.html',
  '/quotes': '/quotes.html',
  '/proposals': '/proposals.html',
  '/proposal-bundles': '/proposal-bundles.html',
  '/invoices': '/invoices.html',
  '/invoice-print': '/invoice-print.html',
  '/projects': '/projects.html',
  '/agenda': '/projects.html',
  '/purchases': '/purchases.html',
  '/capture': '/capture.html',
  '/financial': '/financial.html',
  '/financial2': '/financial2.html',
  '/financial3': '/financial3.html',
  '/dashboard3d': '/dashboard3d.html',
  '/reports': '/reports.html',
  '/analytics': '/analytics.html',
  '/marketing': '/marketing.html',
  '/services': '/services.html',
  '/tasks': '/tasks.html',
  '/pendencias': '/pendencias.html',
  '/users': '/users.html',
  '/login': '/login.html',
  '/pending': '/pending.html',
  '/sort-photos': '/sort-photos.html',
  '/purchase-inbox': '/purchase-inbox.html',
};

const pages = [
  ['/login', 'login'],
  ['/dashboard', 'dashboard'],
  ['/projects', 'projects'],
  ['/agenda', 'agenda'],
  ['/proposals', 'proposals'],
  ['/proposal-bundles', 'proposal-bundles'],
  ['/invoices', 'invoices'],
  ['/invoice-print?id=i1', 'invoice-print'],
  ['/app', 'clients'],
  ['/users', 'users'],
  ['/quotes', 'quotes'],
  ['/purchases', 'purchases'],
  ['/capture', 'capture'],
  ['/financial', 'financial'],
  ['/financial2', 'financial2'],
  ['/financial3', 'financial3'],
  ['/reports', 'reports'],
  ['/analytics', 'analytics'],
  ['/marketing', 'marketing'],
  ['/services', 'services'],
  ['/tasks', 'tasks'],
  ['/pendencias', 'pendencias'],
  ['/pending', 'pending'],
  ['/sort-photos', 'sort-photos'],
  ['/purchase-inbox', 'purchase-inbox'],
  ['/dashboard3d', 'dashboard3d'],
  ['/finetouch-app.html', 'finetouch-app'],
];

const shotNames = new Set([
  'dashboard', 'projects', 'agenda', 'proposals', 'invoices', 'clients', 'users', 'login',
]);

const USER = '11111111-1111-1111-1111-111111111111';
const now = '2026-12-01T15:00:00.000Z';
const session = {
  access_token: 'preview-token',
  refresh_token: 'preview-refresh',
  expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24,
  expires_in: 86400,
  token_type: 'bearer',
  user: {
    id: USER,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'preview@example.com',
    user_metadata: { full_name: 'Preview User' },
    app_metadata: { provider: 'email' },
  },
};

const profile = {
  id: USER,
  status: 'approved',
  role: 'admin',
  full_name: 'Preview User',
  email: 'preview@example.com',
};

const fixtures = {
  user_profiles: profile,
  clients: {
    id: 'c1', name: 'Cliente Exemplo', phone: '5550100', email: 'cliente@example.com',
    status: 'lead', source: 'website', stage: 'lead', interest: 'Pintura',
    created_at: now, address: '123 Example St', city: 'Arlington',
  },
  leads: {
    id: 'l1', client_id: 'c1', name: 'Cliente Exemplo', status: 'lead', source: 'website',
    created_at: now, phone: '5550100', email: 'cliente@example.com',
  },
  projects: {
    id: 'p1', name: 'Obra Exemplo', status: 'active', client_id: 'c1',
    clients: { id: 'c1', name: 'Cliente Exemplo' },
    contract_value: 12000, total_cost: 4000, actual_cost: 4000,
    created_at: now, start_date: '2026-12-01', address: '123 Example St',
    execution_model: 'internal',
  },
  proposals: {
    id: 'pr1', title: 'Proposta Exemplo', status: 'draft', client_name: 'Cliente Exemplo',
    client_id: 'c1', total_cost: 5000, base_cost: 5000, created_at: now,
    proposal_number: 'FT-0001', card_fee_enabled: false, scope_items: [],
    clients: { name: 'Cliente Exemplo' },
  },
  proposal_bundles: {
    id: 'b1', title: 'Combo Exemplo', status: 'draft', client_name: 'Cliente Exemplo',
    subtotal: 8000, discount_amount: 0, total: 8000, created_at: now, bundle_number: 'FTB-0001',
  },
  proposal_bundle_items: { id: 'bi1', bundle_id: 'b1', proposal_id: 'pr1' },
  invoices: {
    id: 'i1', invoice_number: 'INV-1001', status: 'sent', total: 2500, subtotal: 2500, tax: 0,
    issue_date: '2026-12-01', due_date: '2026-12-15', client_id: 'c1', project_id: 'p1',
    notes: 'Parcela 1 de 2', clients: { name: 'Cliente Exemplo', email: 'cliente@example.com', phone: '5550100' },
    projects: { name: 'Obra Exemplo' },
  },
  invoice_items: { id: 'ii1', invoice_id: 'i1', description: 'Servico exemplo', qty: 1, unit_price: 2500, total: 2500 },
  quotes: {
    id: 'q1', title: 'Orcamento Exemplo', status: 'draft', client_id: 'c1', total: 3000,
    created_at: now, clients: { name: 'Cliente Exemplo' },
  },
  quote_items: { id: 'qi1', quote_id: 'q1', description: 'Pintura exemplo', qty: 1, unit_price: 3000, total: 3000 },
  purchases: {
    id: 'pu1', supplier: 'Loja Exemplo', total: 80, tax: 5, purchase_date: '2026-12-01',
    project_id: 'p1', projects: { name: 'Obra Exemplo' }, created_at: now,
  },
  purchase_items: { id: 'pui1', purchase_id: 'pu1', description: 'Item exemplo', qty: 1, unit_price: 75, total: 75 },
  tasks: {
    id: 't1', title: 'Tarefa exemplo', status: 'todo', priority: 'medium', project_id: 'p1',
    due_date: '2026-12-20', created_at: now,
  },
  transactions: {
    id: 'tr1', amount: 2500, type: 'income', date: '2026-12-02', description: 'Recebimento exemplo',
    created_at: now,
  },
  project_appointments: {
    id: 'a1', project_id: 'p1', kind: 'visit', starts_at: '2026-12-16T14:00:00.000Z',
    ends_at: '2026-12-16T15:00:00.000Z', notes: '', sync_status: 'pending',
    projects: { id: 'p1', name: 'Obra Exemplo', status: 'active', clients: { name: 'Cliente Exemplo' } },
  },
  content_queue: {
    id: '66666666-6666-4666-8666-666666666666', channel: 'blog', title: 'Guia de painel',
    status: 'pending_approval', scheduled_date: '2026-12-16', body: 'Texto de exemplo do blog.',
    meta: { slug: 'guia-de-painel' },
  },
};

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      let pathname = decodeURIComponent(url.pathname);
      if (rewrites[pathname]) pathname = rewrites[pathname];
      const file = path.normalize(path.join(root, pathname));
      if (!file.startsWith(root)) {
        res.writeHead(403); res.end('no'); return;
      }
      fs.readFile(file, (err, data) => {
        if (err) { res.writeHead(404); res.end('not found'); return; }
        const ext = path.extname(file);
        const type = file.endsWith('manifest.json') ? MIME['.json'] : (MIME[ext] || 'application/octet-stream');
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
        res.end(data);
      });
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

function mockBody(pathname, accept, method) {
  const table = decodeURIComponent(pathname.split('/rest/v1/')[1] || '').split('?')[0];
  const object = (accept || '').includes('pgrst.object');
  if (pathname.includes('/rpc/')) {
    if (table.includes('invoice')) {
      return { id: 'i1', invoice_number: 'INV-1001', status: 'sent', total: 2500, subtotal: 2500, notes: 'Parcela exemplo', issue_date: '2026-12-01', due_date: '2026-12-15', project_name: 'Obra Exemplo', clients: { name: 'Cliente Exemplo' }, quotes: null };
    }
    return object ? null : [];
  }
  const row = fixtures[table];
  if (!row) return object ? null : [];
  if (method === 'POST' || method === 'PATCH') return object ? row : [row];
  return object ? row : [row];
}

const failures = [];

function record(name, ok, detail) {
  const line = `${ok ? 'OK' : 'FAIL'}  ${name}  ${detail}`;
  console.log(line);
  if (!ok) failures.push(line);
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  });
  await context.addInitScript((saved) => {
    localStorage.setItem('sb-jpbpzlpvhdwgbmljqfyd-auth-token', JSON.stringify(saved));
  }, session);
  await context.route('**/*supabase.co/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const accept = req.headers()['accept'] || '';
    if (url.pathname.includes('/auth/v1/user') || url.pathname.includes('/auth/v1/token')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(url.pathname.includes('/user') ? session.user : session) });
    }
    const body = mockBody(url.pathname, accept, req.method());
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'content-range': '0-0/1' },
      body: JSON.stringify(body),
    });
  });
  await context.route('**/*fonts.googleapis.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  await context.route('**/*fonts.gstatic.com/**', (route) => route.abort());

  for (const [href, name] of pages) {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(String(err).split('\n')[0]));
    try {
      await page.goto(`http://127.0.0.1:${PORT}${href}`, { waitUntil: 'domcontentloaded', timeout: 20000 });
      await page.waitForTimeout(700);
      const metrics = await page.evaluate(() => {
        const vw = window.innerWidth;
        function insideScrollport(el) {
          let p = el.parentElement;
          while (p && p !== document.body) {
            const s = getComputedStyle(p);
            const pr = p.getBoundingClientRect();
            if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && pr.left >= -1 && pr.right <= vw + 1) return true;
            p = p.parentElement;
          }
          return false;
        }
        const offenders = [];
        for (const el of document.querySelectorAll('body *')) {
          if (el.closest('.sidebar') && !el.closest('.sidebar.open')) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 2 && r.height < 2) continue;
          if (r.right <= vw + 1.5 && r.left >= -1.5) continue;
          if (insideScrollport(el)) continue;
          const cls = (el.className && el.className.toString) ? el.className.toString().slice(0, 70) : '';
          offenders.push(`${el.tagName}.${cls} l=${Math.round(r.left)} r=${Math.round(r.right)} w=${Math.round(r.width)}`);
          if (offenders.length > 6) break;
        }
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          innerWidth: vw,
          bodyScroll: document.body.scrollWidth,
          url: location.pathname + location.search,
          viewportMeta: document.querySelector('meta[name="viewport"]')?.content || '',
          capable: document.querySelector('meta[name="apple-mobile-web-app-capable"]')?.content || '',
          mobileCapable: document.querySelector('meta[name="mobile-web-app-capable"]')?.content || '',
          statusBar: document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')?.content || '',
          theme: document.querySelector('meta[name="theme-color"]')?.content || '',
          manifest: !!document.querySelector('link[rel="manifest"]'),
          touchIcon: !!document.querySelector('link[rel="apple-touch-icon"]'),
          offenders,
        };
      });
      const fits = metrics.scrollWidth <= 391 && metrics.bodyScroll <= 391 && metrics.clientWidth <= 391 && metrics.offenders.length === 0;
      record(name, fits, `scroll ${metrics.scrollWidth}/${metrics.clientWidth} body ${metrics.bodyScroll} url ${metrics.url} offenders ${metrics.offenders.join(' | ') || '-'}`);
      if (phase === 'after') {
        const metaOk = metrics.viewportMeta.includes('width=device-width')
          && metrics.viewportMeta.includes('viewport-fit=cover')
          && metrics.capable === 'yes'
          && metrics.mobileCapable === 'yes'
          && metrics.statusBar.length > 0
          && metrics.theme.length > 0
          && metrics.manifest
          && metrics.touchIcon;
        record(name + ':pwa', metaOk, `vp="${metrics.viewportMeta}" capable=${metrics.capable} mobile=${metrics.mobileCapable}`);
      }
      if (shotNames.has(name)) {
        await page.screenshot({ path: path.join(outDir, `${name}.png`), fullPage: false });
      }
      if (errors.length) console.log('  js ', name, errors.slice(0, 2).join(' || '));
    } catch (err) {
      record(name, false, 'exception ' + err.message);
    }
    await page.close();
  }

  if (phase === 'after') {
    const guest = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
    });
    const loginPage = await guest.newPage();
    await loginPage.goto(`http://127.0.0.1:${PORT}/login`, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await loginPage.waitForTimeout(400);
    const loginUrl = loginPage.url();
    const loginFit = await loginPage.evaluate(() => document.documentElement.scrollWidth <= 391 && document.body.scrollWidth <= 391);
    record('login-guest', loginFit && loginUrl.includes('login'), loginUrl);
    await loginPage.screenshot({ path: path.join(outDir, 'login.png'), fullPage: false });
    await guest.close();

    const page = await context.newPage();
    const res = await page.goto(`http://127.0.0.1:${PORT}/manifest.json`);
    const manifest = await res.json();
    const icons = manifest.icons || [];
    const has192 = icons.some((i) => String(i.sizes).includes('192') && i.purpose !== 'maskable');
    const has512 = icons.some((i) => String(i.sizes).includes('512') && i.purpose !== 'maskable');
    const maskable = icons.some((i) => String(i.purpose || '').includes('maskable'));
    const ok = manifest.name === 'FineTouch ERP'
      && manifest.short_name === 'FineTouch'
      && manifest.display === 'standalone'
      && manifest.scope === '/'
      && !!manifest.start_url
      && has192 && has512 && maskable;
    record('manifest', ok, JSON.stringify({ name: manifest.name, short_name: manifest.short_name, display: manifest.display, start_url: manifest.start_url, icons: icons.map((i) => i.sizes + ':' + i.purpose) }));
    await page.close();
  }

  const agenda = await context.newPage();
  const pushed = [];
  const agendaErrors = [];
  agenda.on('pageerror', (err) => agendaErrors.push(String(err).split('\n')[0]));
  agenda.on('request', (req) => {
    if (String(req.url()).includes('calendar-push')) pushed.push(req.url());
  });
  await agenda.goto(`http://127.0.0.1:${PORT}/agenda`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await agenda.waitForTimeout(900);
  const blogBars = await agenda.locator('.cal-bar.cal-k-blog').count();
  record('agenda-blog', blogBars > 0 && agendaErrors.length === 0, `bars ${blogBars} js ${agendaErrors.join(' | ') || '-'}`);
  await agenda.locator('#agenda-show-blog').uncheck();
  const hidden = await agenda.locator('.cal-bar.cal-k-blog').count();
  const visitLeft = await agenda.locator('.cal-block.cal-k-visit, .cal-bar.cal-k-visit').count();
  record('agenda-blog-hide', hidden === 0 && visitLeft > 0, `blog ${hidden} obra ${visitLeft}`);
  await agenda.locator('#agenda-show-blog').check();
  await agenda.locator('.cal-bar.cal-k-blog').first().click();
  const panelTitle = await agenda.locator('#blog-modal-title').textContent();
  const panelOpen = await agenda.locator('#modal-blog.open').count();
  const panelFit = await agenda.evaluate(() => document.documentElement.scrollWidth <= 391 && document.body.scrollWidth <= 391);
  record('agenda-blog-panel', panelOpen === 1 && /Guia de painel/.test(panelTitle || '') && panelFit && pushed.length === 0, `open ${panelOpen} title ${panelTitle} push ${pushed.length}`);
  await agenda.screenshot({ path: path.join(outDir, 'agenda-blog-panel.png'), fullPage: false });
  await agenda.locator('#modal-blog .modal-close').click();
  await agenda.locator('#agenda-month').click();
  await agenda.waitForTimeout(200);
  const monthFit = await agenda.evaluate(() => {
    const vw = window.innerWidth;
    const offenders = [];
    for (const el of document.querySelectorAll('#view-agenda *')) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 && r.height < 2) continue;
      if (r.right <= vw + 1.5 && r.left >= -1.5) continue;
      let p = el.parentElement;
      let inside = false;
      while (p && p !== document.body) {
        const s = getComputedStyle(p);
        const pr = p.getBoundingClientRect();
        if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && pr.left >= -1 && pr.right <= vw + 1) { inside = true; break; }
        p = p.parentElement;
      }
      if (inside) continue;
      offenders.push((el.className && el.className.toString ? el.className.toString().slice(0, 40) : el.tagName));
      if (offenders.length > 4) break;
    }
    return { scroll: document.documentElement.scrollWidth, offenders };
  });
  record('agenda-blog-month', monthFit.scroll <= 391 && monthFit.offenders.length === 0 && await agenda.locator('.cal-bar.cal-k-blog').count() > 0, `scroll ${monthFit.scroll} off ${monthFit.offenders.join(' | ') || '-'}`);
  await agenda.screenshot({ path: path.join(outDir, 'agenda-blog-month.png'), fullPage: false });
  await agenda.close();

  await browser.close();
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} failure(s)`);
    process.exit(1);
  }
  console.log('\nall checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
