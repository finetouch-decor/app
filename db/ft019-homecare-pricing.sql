-- Tabela de precos da Fine Touch Home Care (FT-019), editada em /homecare-prices.
-- Uma linha por conjunto de configuracoes (hoje so id = 'pricing'), com os precos em data (jsonb).
-- Se nao houver linha, as telas usam o padrao de homecare-pricing.js. Idempotente.
create table if not exists public.homecare_settings (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

alter table public.homecare_settings enable row level security;
revoke all on public.homecare_settings from anon, authenticated;
grant select, insert, update on public.homecare_settings to authenticated;
grant all on public.homecare_settings to service_role;

drop policy if exists homecare_settings_team on public.homecare_settings;
create policy homecare_settings_team
  on public.homecare_settings
  for all
  to authenticated
  using (public.is_approved_user())
  with check (public.is_approved_user());

comment on table public.homecare_settings is
  'Tabela de precos e textos da Home Care (id pricing). Equipe aprovada (is_approved_user). Editada em /homecare-prices.';
