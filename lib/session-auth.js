// Checagem de sessao Supabase para funcoes serverless.
// O token do navegador e validado em /auth/v1/user (chave anon/publishable).
// O perfil e lido com a service role, porque user_profiles nao e visivel
// para o proprio usuario pendente e a checagem precisa funcionar mesmo assim.
'use strict';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://jpbpzlpvhdwgbmljqfyd.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
const ANON_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_l6x3A2YiBL0Pc7huB-QejA_d2RXKL59';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADMIN_ROLES = ['admin', 'owner', 'superadmin'];

function unauthorized() {
  return { ok: false, code: 401, error: 'Unauthorized' };
}
function forbidden() {
  return { ok: false, code: 403, error: 'Forbidden' };
}

async function loadCaller(authorization) {
  const header = String(authorization || '');
  if (!header.startsWith('Bearer ') || header.length < 16 || !SERVICE_KEY) return unauthorized();

  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: ANON_KEY, Authorization: header },
  });
  if (!userRes.ok) return unauthorized();

  const user = await userRes.json().catch(() => null);
  if (!user || !UUID_RE.test(String(user.id || ''))) return unauthorized();

  const profRes = await fetch(
    `${SUPABASE_URL}/rest/v1/user_profiles?id=eq.${user.id}&select=role,status&limit=1`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, Accept: 'application/json' } }
  );
  if (!profRes.ok) return unauthorized();
  const rows = await profRes.json().catch(() => null);
  const profile = Array.isArray(rows) ? rows[0] : null;
  return { ok: true, user, profile: profile || null };
}

// Mesma porta das paginas operacionais e de lib/scope-ai.js / lib/google-sync.js:
// status approved, ou papel admin (as telas tratam admin como ja aprovado).
async function requireApprovedUser(authorization) {
  const caller = await loadCaller(authorization);
  if (!caller.ok) return caller;
  const p = caller.profile;
  if (!p || (p.status !== 'approved' && p.role !== 'admin')) return forbidden();
  return caller;
}

// Admin aprovado: status approved E papel administrativo.
// Admin aprovado: papel admin, owner ou superadmin.
async function requireApprovedAdmin(authorization) {
  const caller = await loadCaller(authorization);
  if (!caller.ok) return caller;
  const p = caller.profile;
  if (!p || p.status !== 'approved' || !ADMIN_ROLES.includes(p.role)) return forbidden();
  return caller;
}

// Vercel Cron envia Authorization: Bearer ${CRON_SECRET} quando a variavel existe.
// Sem CRON_SECRET, um Bearer qualquer nao passa: so a sessao de usuario vale.
function isCronAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = String((req && req.headers && req.headers.authorization) || '');
  return header === `Bearer ${secret}`;
}

async function requireApprovedUserOrCron(req) {
  if (isCronAuthorized(req)) return { ok: true, cron: true };
  return requireApprovedUser((req && req.headers && req.headers.authorization) || '');
}

async function requireApprovedAdminOrCron(req) {
  if (isCronAuthorized(req)) return { ok: true, cron: true };
  return requireApprovedAdmin((req && req.headers && req.headers.authorization) || '');
}

module.exports = {
  requireApprovedUser,
  requireApprovedAdmin,
  isCronAuthorized,
  requireApprovedUserOrCron,
  requireApprovedAdminOrCron,
};
