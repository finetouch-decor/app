-- Estatisticas semanais do blog (SEO FineTouch).
-- Uma linha por semana, gravada pelo operador via SQL toda segunda-feira.
-- O ERP so LE esta tabela (Marketing > Blog). Nao ha API de ingestao.
--
-- Idempotente. NAO aplicar sozinho em producao: o operador roda este arquivo
-- no Supabase (projeto jpbpzlpvhdwgbmljqfyd). Pode publicar o codigo antes:
-- a tela mostra o estado vazio se a tabela ainda nao existir.
--
-- RLS: igual as tabelas de leitura do Google (gsc_daily): SELECT so para
-- equipe aprovada (public.is_approved_user()). Escrita: service_role / SQL
-- do operador. anon sem acesso.
--
-- ---------------------------------------------------------------------------
-- Formato JSON (obrigatorio para o operador)
-- ---------------------------------------------------------------------------
--
-- totals (objeto):
-- {
--   "posts_published": 1,
--   "clicks_7d": 42,
--   "impressions_7d": 1200,
--   "ctr_7d": 3.5,
--   "position_7d": 18.2,
--   "clicks_28d": 160,
--   "impressions_28d": 5100,
--   "ctr_28d": 3.1,
--   "position_28d": 17.4,
--   "leads_from_blog": 2
-- }
-- ctr_* e percentual (3.5 = 3,5%). Se vier entre 0 e 1, a tela trata como fracao.
-- position_* e a posicao media no Search Console.
--
-- posts (array de objetos):
-- [
--   {
--     "title": "How Much Does an Accent Wall Cost in Orlando, FL?",
--     "url": "https://ftdecordesign.com/blog/accent-wall-cost-orlando-fl",
--     "content_queue_id": "00000000-0000-4000-8000-000000000001",
--     "clicks_7d": 12,
--     "impressions_7d": 340,
--     "ctr_7d": 3.5,
--     "position_7d": 14.1,
--     "clicks_28d": 40,
--     "impressions_28d": 1100
--   }
-- ]
-- content_queue_id e opcional (uuid da linha em content_queue, channel = blog).
--
-- top_queries (array de objetos):
-- [
--   {
--     "query": "accent wall orlando",
--     "clicks": 8,
--     "impressions": 210,
--     "position": 11.4
--   }
-- ]
--
-- Exemplo de INSERT (numeros ficticios; week_start e a segunda-feira da semana):
--
-- insert into public.blog_weekly_stats (
--   week_start, source, totals, posts, top_queries, notes
-- ) values (
--   '2026-12-15',
--   'SEO FineTouch',
--   '{
--     "posts_published": 1,
--     "clicks_7d": 42,
--     "impressions_7d": 1200,
--     "ctr_7d": 3.5,
--     "position_7d": 18.2,
--     "clicks_28d": 160,
--     "impressions_28d": 5100,
--     "ctr_28d": 3.1,
--     "position_28d": 17.4,
--     "leads_from_blog": 2
--   }'::jsonb,
--   '[
--     {
--       "title": "How Much Does an Accent Wall Cost in Orlando, FL?",
--       "url": "https://ftdecordesign.com/blog/accent-wall-cost-orlando-fl",
--       "clicks_7d": 12,
--       "impressions_7d": 340,
--       "ctr_7d": 3.5,
--       "position_7d": 14.1,
--       "clicks_28d": 40,
--       "impressions_28d": 1100
--     }
--   ]'::jsonb,
--   '[
--     { "query": "accent wall orlando", "clicks": 8, "impressions": 210, "position": 11.4 }
--   ]'::jsonb,
--   'Semana de exemplo.'
-- )
-- on conflict (week_start) do update set
--   generated_at = now(),
--   source = excluded.source,
--   totals = excluded.totals,
--   posts = excluded.posts,
--   top_queries = excluded.top_queries,
--   notes = excluded.notes;
--
-- ---------------------------------------------------------------------------

create table if not exists public.blog_weekly_stats (
  id uuid primary key default gen_random_uuid(),
  week_start date unique not null,
  generated_at timestamptz default now(),
  source text default 'SEO FineTouch',
  totals jsonb,
  posts jsonb,
  top_queries jsonb,
  notes text
);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'blog_weekly_stats_week_start_key'
      and conrelid = 'public.blog_weekly_stats'::regclass
  ) then
    alter table public.blog_weekly_stats
      add constraint blog_weekly_stats_week_start_key unique (week_start);
  end if;
end $$;

create index if not exists blog_weekly_stats_week_start_idx
  on public.blog_weekly_stats (week_start desc);

alter table public.blog_weekly_stats enable row level security;
revoke all on public.blog_weekly_stats from anon, authenticated;
grant select on public.blog_weekly_stats to authenticated;
grant all on public.blog_weekly_stats to service_role;

drop policy if exists blog_weekly_stats_select_approved on public.blog_weekly_stats;
create policy blog_weekly_stats_select_approved
  on public.blog_weekly_stats
  for select
  to authenticated
  using (public.is_approved_user());

comment on table public.blog_weekly_stats is
  'Estatisticas semanais do blog (Search Console + leads). Uma linha por week_start. Leitura so equipe aprovada (is_approved_user). Gravacao pelo operador via SQL.';

comment on column public.blog_weekly_stats.week_start is
  'Segunda-feira da semana coberta (date, unico).';
comment on column public.blog_weekly_stats.totals is
  'JSON: posts_published, clicks_7d, impressions_7d, ctr_7d, position_7d, clicks_28d, impressions_28d, ctr_28d, position_28d, leads_from_blog.';
comment on column public.blog_weekly_stats.posts is
  'JSON array: {title, url, content_queue_id?, clicks_7d, impressions_7d, ctr_7d, position_7d, clicks_28d, impressions_28d}.';
comment on column public.blog_weekly_stats.top_queries is
  'JSON array: {query, clicks, impressions, position}.';
