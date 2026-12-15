// Leitura e gravacao de nota fiscal da tela Envio de notas (/capture).
// Mesma sessao de usuario aprovado e as mesmas gravacoes que o caminho antigo
// (?capture=ocr e ?capture=confirm): storage privado purchase-receipts, RPC
// create_purchase_with_items e o UPDATE de tax/receipt_url/notes.
'use strict';

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://jpbpzlpvhdwgbmljqfyd.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
const SUPABASE_ANON_KEY = 'sb_publishable_l6x3A2YiBL0Pc7huB-QejA_d2RXKL59';
const OPENAI_KEY = process.env.OPENAI_API_KEY;

const RECEIPT_EXT_BY_MIME = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf',
  'text/plain': 'txt', 'text/csv': 'csv', 'text/html': 'html', 'message/rfc822': 'eml', 'application/json': 'json',
};

const RECEIPT_PROMPT = `Analise esta nota fiscal/recibo/invoice e extraia TODOS os custos: cada item de linha (descrição, quantidade, preço unitário, valor da linha) E também imposto, frete/entrega e qualquer outra cobrança ou desconto descrito.
Ignore QR codes, barcodes e cabeçalhos. Foque apenas no texto impresso com descrições e valores.
Retorne SOMENTE um JSON válido neste formato (sem markdown):
{"store":"nome da loja","total":99.99,"tax":0,"discount":0,"extras":[{"desc":"Frete","amount":0}],"items":[{"desc":"descrição do produto","qty":1,"unit_price":9.99,"value":9.99}]}
Regras importantes:
- "total" é o valor FINAL a pagar impresso na nota (grand total / amount due / total due), já com imposto, frete e demais cobranças, depois dos descontos. Nunca use o subtotal dos produtos como total.
- Se a linha tiver quantidade x preço unitário impressos, preencha qty e unit_price corretamente e value = qty * unit_price.
- Se a nota tiver duas ou mais linhas do MESMO produto impressas separadamente (compras repetidas), mantenha cada uma como uma linha distinta — não junte nem remova linhas repetidas legítimas. Só elimine uma linha se for claramente o mesmo texto lido duas vezes por erro (ex: OCR duplicou a mesma linha física).
- "tax": imposto (sales tax, VAT, etc.) impresso separado dos itens; senão 0.
- "discount": desconto/cupom/crédito impresso separado dos itens, como número positivo; senão 0.
- "extras": TODA outra cobrança que não seja produto nem imposto: frete (shipping/delivery/freight), manuseio (handling), taxa de serviço, taxa de combustível, taxa de entrega, gorjeta, taxa de cartão, sacola, depósito, restocking, etc. Uma entrada por cobrança, com a descrição como impressa e o valor positivo. Se não houver, retorne [].
- Frete, taxas e outras cobranças NUNCA vão dentro de "items" nem são ignorados: vão em "extras".
- Se não conseguir identificar itens individuais, retorne o total como um único item com desc "Compra geral", qty 1 e unit_price igual ao total.`;

async function sbGet(table, query = '') {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });
  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

// Igual ao gate da tela Envio de notas: sessao valida e status approved.
// Lancar uma compra e acao operacional, igual a /purchases, nao administrativa.
async function requireApprovedUser(authorization) {
  if (!authorization.startsWith('Bearer ') || !SUPABASE_KEY) {
    return { ok: false, code: 401, error: 'Unauthorized' };
  }
  const userRes = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: authorization },
  });
  if (!userRes.ok) return { ok: false, code: 401, error: 'Unauthorized' };
  const user = await userRes.json();
  const profiles = await sbGet('user_profiles', `id=eq.${user.id}&select=role,status&limit=1`);
  const profile = profiles[0];
  if (!profile || profile.status !== 'approved') {
    return { ok: false, code: 403, error: 'Forbidden' };
  }
  return { ok: true, user };
}

function normalizeReceipt(parsed) {
  parsed.items = (parsed.items || []).map(it => {
    const qty = Number(it.qty) || 1;
    const unitPrice = it.unit_price != null ? Number(it.unit_price) : (Number(it.value) || 0) / qty;
    const value = it.value != null ? Number(it.value) : qty * unitPrice;
    return { desc: it.desc, qty, unit_price: Math.round(unitPrice * 100) / 100, value: Math.round(value * 100) / 100 };
  });
  parsed.tax = Number(parsed.tax) || 0;
  parsed.discount = Math.abs(Number(parsed.discount) || 0);
  parsed.extras = (Array.isArray(parsed.extras) ? parsed.extras : [])
    .map(e => ({ desc: String(e.desc || e.description || 'Outra cobrança').slice(0, 80), amount: Math.round(Math.abs(Number(e.amount ?? e.value) || 0) * 100) / 100 }))
    .filter(e => e.amount > 0);
  parsed.total = Number(parsed.total) || 0;
  if (parsed.total > 0) {
    const sumItems = parsed.items.reduce((s, it) => s + it.value, 0);
    const sumExtras = parsed.extras.reduce((s, e) => s + e.amount, 0);
    const gap = Math.round((parsed.total - (sumItems + parsed.tax + sumExtras - parsed.discount)) * 100) / 100;
    if (gap > 0.01) parsed.extras.push({ desc: 'Outros custos (diferença para o total da nota)', amount: gap, auto: true });
    else if (gap < -0.01) { parsed.discount = Math.round((parsed.discount + Math.abs(gap)) * 100) / 100; parsed.discountAdjusted = Math.abs(gap); }
  }
  parsed.extrasTotal = Math.round(parsed.extras.reduce((s, e) => s + e.amount, 0) * 100) / 100;
  return parsed;
}

async function extractReceiptItemsFromBase64(base64, opts = {}) {
  const mimeType = opts.mime || 'image/jpeg';
  const isPdf = mimeType === 'application/pdf';
  const textBody = typeof opts.text === 'string' ? opts.text : null;
  const docPart = textBody !== null
    ? { type: 'text', text: `Conteúdo do arquivo (texto):\n${textBody.slice(0, 12000)}` }
    : isPdf
      ? { type: 'file', file: { filename: 'nota.pdf', file_data: `data:application/pdf;base64,${base64}` } }
      : { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } };

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${OPENAI_KEY}` },
    body: JSON.stringify({
      model: 'gpt-4o',
      messages: [{
        role: 'user',
        content: [
          docPart,
          { type: 'text', text: RECEIPT_PROMPT },
        ],
      }],
      max_tokens: (isPdf || textBody !== null) ? 2500 : 1500,
    }),
  });
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content || '';
  if (data.error) return { _raw: `ERRO OpenAI: ${data.error.message}`, _error: 'api error' };
  try {
    const parsed = JSON.parse(content.replace(/```json|```/g, '').trim());
    return normalizeReceipt(parsed);
  } catch {
    return { _raw: `Parse falhou. Resposta: ${content.slice(0, 400)}`, _error: 'parse failed' };
  }
}

function parseReceiptFile(body) {
  const dataUrl = String(body?.file || body?.image || '');
  const m = dataUrl.match(/^data:([^;,]*)(?:;[^,]*)?;base64,([\s\S]*)$/);
  if (!m || !m[2]) return null;
  const mime = (m[1] || 'application/octet-stream').toLowerCase();
  let ext = RECEIPT_EXT_BY_MIME[mime];
  if (!ext) {
    const fromName = String(body?.fileName || '').toLowerCase().match(/\.([a-z0-9]{1,8})$/);
    ext = fromName ? fromName[1] : 'bin';
  }
  const safeMime = /^[a-z0-9]+\/[a-z0-9.+-]+$/.test(mime) ? mime : 'application/octet-stream';
  return { base64: m[2], mime: safeMime, ext };
}

async function readReceiptFile(file) {
  const { base64, mime } = file;
  if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mime)) return extractReceiptItemsFromBase64(base64, { mime });
  if (mime === 'application/pdf') return extractReceiptItemsFromBase64(base64, { mime });
  if (mime.startsWith('text/') || ['message/rfc822', 'application/json'].includes(mime)) {
    return extractReceiptItemsFromBase64('', { mime, text: Buffer.from(base64, 'base64').toString('utf8') });
  }
  return { _raw: 'Esse tipo de arquivo não tem leitura automática. Ele será guardado como comprovante; preencha os itens abaixo.', _error: 'unsupported type' };
}

async function createPurchaseWithItems(purchase, items) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/create_purchase_with_items`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_purchase: purchase, p_items: items }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message || data?.hint || `HTTP ${res.status}`);
  return Array.isArray(data) ? data[0] : data;
}

async function listActiveProjects() {
  const allProjects = await sbGet('projects', 'select=id,name,status,clients(name)&order=name');
  return allProjects
    .filter(p => p.status === 'active')
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    .map(p => ({ id: p.id, name: p.name, client_name: p.clients?.name || '' }));
}

async function handleOcr(req, res) {
  const auth = await requireApprovedUser(req.headers.authorization || '');
  if (!auth.ok) { res.status(auth.code).json({ ok: false, error: auth.error }); return; }
  if (!OPENAI_KEY || !SUPABASE_KEY) { res.status(500).json({ ok: false, error: 'Missing config' }); return; }

  const rfile = parseReceiptFile(req.body);
  if (!rfile) { res.status(400).json({ ok: false, error: 'Nenhum arquivo enviado' }); return; }
  const photoHash = (req.body?.photoHash || '').trim();
  if (!photoHash) { res.status(400).json({ ok: false, error: 'Hash da foto não recebido' }); return; }

  try {
    const dupListRes = await fetch(`${SUPABASE_URL}/storage/v1/object/list/purchase-receipts`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: 'web/', search: `${photoHash}.${rfile.ext}`, limit: 1 }),
    });
    const dupList = await dupListRes.json().catch(() => []);
    const isDuplicate = Array.isArray(dupList) && dupList.length > 0;
    let duplicateOf = null;
    if (isDuplicate) {
      const existing = await sbGet('purchases', `receipt_url=eq.web/${photoHash}.${rfile.ext}&select=purchase_number,supplier_name,total,project_id&limit=1`);
      duplicateOf = existing[0] || null;
    }

    const projects = await listActiveProjects();
    const data = await readReceiptFile(rfile);
    if (!data || data._error) {
      res.status(200).json({ ok: true, isDuplicate, duplicateOf, photoHash, parseError: data?._raw || 'Não consegui ler a nota.', items: [], projects });
      return;
    }

    res.status(200).json({
      ok: true,
      isDuplicate, duplicateOf, photoHash,
      store: data.store || null,
      total: data.total || 0,
      tax: data.tax || 0,
      discount: data.discount || 0,
      extras: data.extras || [],
      items: data.items || [],
      projects,
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
}

async function handleConfirm(req, res) {
  const auth = await requireApprovedUser(req.headers.authorization || '');
  if (!auth.ok) { res.status(auth.code).json({ ok: false, error: auth.error }); return; }
  if (!SUPABASE_KEY) { res.status(500).json({ ok: false, error: 'Missing config' }); return; }

  try {
    const { projectId, supplierName, items, tax, orderDate, photoHash } = req.body || {};
    if (!projectId) { res.status(400).json({ ok: false, error: 'Selecione uma obra.' }); return; }
    if (!Array.isArray(items) || !items.length) { res.status(400).json({ ok: false, error: 'Nenhum item informado.' }); return; }
    const rfile = parseReceiptFile(req.body);
    if (!rfile || !photoHash) { res.status(400).json({ ok: false, error: 'Arquivo da nota não recebido.' }); return; }

    const path = `web/${photoHash}.${rfile.ext}`;
    const upRes = await fetch(`${SUPABASE_URL}/storage/v1/object/purchase-receipts/${path}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': rfile.mime, 'x-upsert': 'false' },
      body: Buffer.from(rfile.base64, 'base64'),
    });
    if (!upRes.ok) {
      if (upRes.status === 409 || upRes.status === 400) {
        res.status(409).json({ ok: false, error: 'Essa mesma foto já foi lançada antes (comprovante duplicado).' });
      } else {
        const t = await upRes.text();
        res.status(502).json({ ok: false, error: 'Falha ao salvar a foto: ' + t.slice(0, 200) });
      }
      return;
    }

    const subtotal = items.reduce((s, it) => s + Number(it.total || 0), 0);
    const taxNum = Number(tax) || 0;
    const num = 'CMP-' + Date.now().toString().slice(-5);

    const purchase = await createPurchaseWithItems(
      {
        purchase_number: num,
        supplier_name: supplierName || '',
        project_id: projectId,
        status: 'received',
        order_date: orderDate || new Date().toISOString().slice(0, 10),
        subtotal,
        total: subtotal + taxNum,
      },
      items.map(it => ({ description: it.desc || it.description, quantity: it.qty || it.quantity || 1, unit_price: it.unit_price, total: it.total }))
    );

    await fetch(`${SUPABASE_URL}/rest/v1/purchases?id=eq.${purchase.id}`, {
      method: 'PATCH',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tax: taxNum, receipt_url: path, notes: 'Lançado via Envio de notas (ERP mobile).' }),
    });

    res.status(200).json({ ok: true, purchaseId: purchase.id, purchaseNumber: num, total: subtotal + taxNum });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
}

async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ ok: false, error: 'Method not allowed' }); return; }
  if (req.query?.capture === 'ocr') return handleOcr(req, res);
  if (req.query?.capture === 'confirm') return handleConfirm(req, res);
  res.status(400).json({ ok: false, error: 'Ação desconhecida' });
}

module.exports = handler;
module.exports.parseReceiptFile = parseReceiptFile;
module.exports.normalizeReceipt = normalizeReceipt;
module.exports.RECEIPT_PROMPT = RECEIPT_PROMPT;
