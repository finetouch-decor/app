const { requireApprovedUser } = require('../lib/session-auth');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://jpbpzlpvhdwgbmljqfyd.supabase.co';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function onlyDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

// (407) 555-0100 e +14075550100 sao o mesmo destino.
function samePhone(a, b) {
  const da = onlyDigits(a);
  const db = onlyDigits(b);
  if (da.length < 10 || db.length < 10) return false;
  return da.slice(-10) === db.slice(-10);
}

function formatTwilioTo(storedPhone) {
  const digits = onlyDigits(storedPhone);
  if (digits.length < 10) return null;
  return digits.length === 10 ? `+1${digits}` : `+${digits}`;
}

function clientPhone(row) {
  const clients = row && row.clients;
  if (!clients) return '';
  if (Array.isArray(clients)) return (clients[0] && clients[0].phone) || '';
  return clients.phone || '';
}

function invoiceIdOf(body) {
  const direct = body && (body.invoiceId || body.invoice_id);
  if (typeof direct === 'string' && UUID_RE.test(direct)) return direct;
  try {
    const id = new URL(String(body.link || '')).searchParams.get('id');
    if (id && UUID_RE.test(id)) return id;
  } catch { /* sem link */ }
  return null;
}

function money(value) {
  return '$' + Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2 });
}

function payLink(req, invoiceId) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return null;
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim() || 'https';
  return `${proto}://${host}/invoice-print?id=${invoiceId}`;
}

// So um usuario aprovado, e so para o telefone ja gravado no cliente da invoice.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const caller = await requireApprovedUser(req.headers.authorization || '');
  if (!caller.ok) return res.status(caller.code).json({ error: caller.error });

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  body = body || {};

  const invoiceId = invoiceIdOf(body);
  if (!invoiceId) return res.status(400).json({ error: 'Invoice obrigatória' });
  if (!SERVICE_KEY) return res.status(500).json({ error: 'SMS indisponível' });

  const invRes = await fetch(
    `${SUPABASE_URL}/rest/v1/invoices?id=eq.${invoiceId}&select=${encodeURIComponent('id,invoice_number,total,subtotal,clients(phone)')}&limit=1`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, Accept: 'application/json' } }
  );
  if (!invRes.ok) return res.status(400).json({ error: 'Invoice não encontrada' });
  const rows = await invRes.json().catch(() => []);
  const invoice = Array.isArray(rows) ? rows[0] : null;
  if (!invoice) return res.status(404).json({ error: 'Invoice não encontrada' });

  const phone = clientPhone(invoice);
  if (!phone) return res.status(400).json({ error: 'Cliente desta invoice não tem telefone' });
  if (body.to && !samePhone(body.to, phone)) {
    return res.status(403).json({ error: 'Número não confere com o cliente desta invoice' });
  }

  const toFormatted = formatTwilioTo(phone);
  if (!toFormatted) return res.status(400).json({ error: 'Telefone do cliente inválido' });

  const link = payLink(req, invoiceId);
  if (!link) return res.status(400).json({ error: 'Host inválido' });

  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE;
  if (!accountSid || !authToken || !from) return res.status(500).json({ error: 'SMS indisponível' });

  const invoiceNumber = invoice.invoice_number || '';
  const amount = money(invoice.total || invoice.subtotal || 0);
  const text = `Fine Touch Decor & Design\nInvoice ${invoiceNumber} — ${amount}\nView & pay: ${link}`;
  const params = new URLSearchParams({ From: from, To: toFormatted, Body: text });

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    }
  );

  const data = await response.json();
  if (!response.ok) return res.status(400).json({ error: data.message || 'Twilio error' });
  return res.status(200).json({ sid: data.sid });
};
