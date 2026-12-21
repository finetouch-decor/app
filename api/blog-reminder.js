// Endpoint chamado pelo n8n (Schedule Trigger + HTTP Request) pra achar o
// proximo post de blog pendente e devolver o texto pronto pra copiar.
// Nao envia mensagem: quem chama le o JSON.
'use strict';

const { requireApprovedUserOrCron } = require('../lib/session-auth');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://jpbpzlpvhdwgbmljqfyd.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;

const BLOG_DRAFT_ORDER = ['blog-post2', 'blog-post3', 'blog-post4', 'blog-post5', 'blog-post6', 'blog-post7', 'blog-post8'];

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

function reminderText(d) {
  const img = d.featuredImage || null;
  const imgLine = img ? `\nImagem destacada: ${img.url}\nTexto alternativo (alt): ${img.alt}\n` : '';
  return `📝 *Hora de publicar o próximo post do blog!*\n\n` +
    `${d.h1}\n\n` +
    `Título (SEO): ${d.metaTitle}\n` +
    `Meta description: ${d.metaDescription}\n` +
    `URL sugerida: /blog/${d.slug}\n` +
    `${imgLine}\n` +
    `${d.body}\n\n` +
    `_Depois de publicar em ftdecordesign.com/blog, marca esse post como concluído na aba Marketing > Blog do ERP._`;
}

async function handler(req, res) {
  const caller = await requireApprovedUserOrCron(req);
  if (!caller.ok) {
    res.status(caller.code).json({ ok: false, error: caller.error });
    return;
  }
  try {
    const [draftRows, taskRows] = await Promise.all([
      sbGet('marketing_data', 'key=eq.blog_drafts&select=value'),
      sbGet('marketing_tasks', 'id=like.blog-post*&select=id,done'),
    ]);

    const drafts = draftRows[0]?.value || {};
    const doneMap = {};
    taskRows.forEach(t => { doneMap[t.id] = t.done; });

    const nextId = BLOG_DRAFT_ORDER.find(id => drafts[id] && !doneMap[id]);
    if (!nextId) {
      res.status(200).json({ ok: true, sent: false, reason: 'Todos os posts do blog ja estao marcados como publicados.' });
      return;
    }

    const text = reminderText(drafts[nextId]);
    console.log('blog-reminder: proximo post ' + nextId);
    res.status(200).json({ ok: true, sent: false, postId: nextId, text });
  } catch (err) {
    console.error('blog-reminder error', err);
    res.status(500).json({ ok: false, error: String(err) });
  }
}

module.exports = handler;
module.exports.reminderText = reminderText;
module.exports.BLOG_DRAFT_ORDER = BLOG_DRAFT_ORDER;
