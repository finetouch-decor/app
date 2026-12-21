'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const stats = require('../blog-weekly-stats.js');

const sampleRows = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    week_start: '2026-12-08',
    generated_at: '2026-12-14T12:00:00.000Z',
    source: 'SEO FineTouch',
    totals: { posts_published: 1, clicks_7d: 20, impressions_7d: 800, clicks_28d: 90, impressions_28d: 3000, leads_from_blog: 1 },
    posts: [],
    top_queries: [],
  },
  {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    week_start: '2026-12-15',
    generated_at: '2026-12-21T12:00:00.000Z',
    source: 'SEO FineTouch',
    totals: {
      posts_published: 1,
      clicks_7d: 42,
      impressions_7d: 1200,
      ctr_7d: 3.5,
      position_7d: 18.2,
      clicks_28d: 160,
      impressions_28d: 5100,
      ctr_28d: 3.1,
      position_28d: 17.4,
      leads_from_blog: 2,
    },
    posts: [
      {
        title: 'Custo de accent wall <script>alert(1)</script>',
        url: 'https://ftdecordesign.com/blog/accent-wall-cost-orlando-fl',
        content_queue_id: '00000000-0000-4000-8000-000000000001',
        clicks_7d: 12,
        impressions_7d: 340,
        ctr_7d: 3.5,
        position_7d: 14.1,
        clicks_28d: 40,
        impressions_28d: 1100,
      },
    ],
    top_queries: [
      { query: 'accent wall orlando', clicks: 8, impressions: 210, position: 11.4 },
    ],
    notes: 'Semana de exemplo.',
  },
];

test('SQL da tabela semanal e idempotente, com RLS de equipe aprovada e o formato JSON', () => {
  const sql = fs.readFileSync(path.join(root, 'db/blog-weekly-stats.sql'), 'utf8');
  assert.match(sql, /create table if not exists public\.blog_weekly_stats/);
  assert.match(sql, /id uuid primary key default gen_random_uuid\(\)/);
  assert.match(sql, /week_start date unique not null/);
  assert.match(sql, /generated_at timestamptz default now\(\)/);
  assert.match(sql, /source text default 'SEO FineTouch'/);
  assert.match(sql, /totals jsonb/);
  assert.match(sql, /posts jsonb/);
  assert.match(sql, /top_queries jsonb/);
  assert.match(sql, /notes text/);
  assert.match(sql, /enable row level security/);
  assert.match(sql, /is_approved_user\(\)/);
  assert.match(sql, /for select/);
  assert.match(sql, /to authenticated/);
  assert.match(sql, /clicks_7d/);
  assert.match(sql, /impressions_7d/);
  assert.match(sql, /ctr_7d/);
  assert.match(sql, /position_7d/);
  assert.match(sql, /clicks_28d/);
  assert.match(sql, /impressions_28d/);
  assert.match(sql, /leads_from_blog/);
  assert.match(sql, /posts_published/);
  assert.match(sql, /content_queue_id/);
  assert.match(sql, /"query":/);
  assert.doesNotMatch(sql, /service_role_key|SUPABASE_SERVICE|password|secret/i);
});

test('estado vazio usa a frase combinada e nao depende da tabela', () => {
  const html = stats.render([]);
  assert.match(html, /As estatísticas do blog chegam toda segunda-feira\./);
  assert.equal(stats.EMPTY_MSG, 'As estatísticas do blog chegam toda segunda-feira.');
  assert.equal(stats.isMissingTable({ code: 'PGRST205', message: "Could not find the table 'public.blog_weekly_stats' in the schema cache" }), true);
  assert.equal(stats.isMissingTable({ code: '42501', message: 'permission denied' }), false);
});

test('painel mostra totais da ultima semana, posts, consultas e tendencia', () => {
  const html = stats.render(sampleRows);
  assert.match(html, /Semana de 15\/12\/2026/);
  assert.match(html, /Posts publicados/);
  assert.match(html, />1</);
  assert.match(html, /Leads do blog/);
  assert.match(html, />2</);
  assert.match(html, /Cliques 7 dias/);
  assert.match(html, />42</);
  assert.match(html, /Cliques 28 dias/);
  assert.match(html, />160</);
  assert.match(html, /3,5%/);
  assert.match(html, /18,2/);
  assert.match(html, /Por post/);
  assert.match(html, /Principais consultas/);
  assert.match(html, /accent wall orlando/);
  assert.match(html, /id="blog-weekly-trend"/);
  assert.match(html, /08\/12/);
  assert.match(html, /15\/12/);
  assert.match(html, /Semana de exemplo/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.equal(stats.latestWeek(sampleRows).week_start, '2026-12-15');
  assert.equal(stats.trendWeeks(sampleRows, 12).length, 2);
});

test('JSON em texto tambem e aceito', () => {
  const html = stats.render([{
    week_start: '2026-12-15',
    totals: JSON.stringify({ clicks_7d: 5, impressions_7d: 100, posts_published: 0, leads_from_blog: 0 }),
    posts: JSON.stringify([{ title: 'Post', clicks_7d: 5, impressions_7d: 100, clicks_28d: 5, impressions_28d: 100 }]),
    top_queries: JSON.stringify([{ query: 'painel ripado', clicks: 1, impressions: 20, position: 9 }]),
  }]);
  assert.match(html, /painel ripado/);
  assert.match(html, />5</);
});

test('Marketing > Blog le a tabela com sessao e usuario aprovado', () => {
  const html = fs.readFileSync(path.join(root, 'marketing.html'), 'utf8');
  assert.match(html, /id="blog-weekly-stats"/);
  assert.match(html, /src="\/blog-weekly-stats\.js"/);
  assert.match(html, /loadBlogWeeklyStats\(\)/);
  assert.match(html, /from\('blog_weekly_stats'\)/);
  assert.match(html, /db\.auth\.getSession\(\)/);
  assert.match(html, /user_profiles/);
  assert.match(html, /As estatísticas do blog chegam toda segunda-feira\./);
  assert.match(html, /switchTab\('blog'\)/);
  const invoices = fs.readFileSync(path.join(root, 'invoices.html'), 'utf8');
  assert.doesNotMatch(invoices, /blog_weekly_stats|blog-weekly-stats/);
});
