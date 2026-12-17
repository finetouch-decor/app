-- CRM da Fine Touch Home Care (FT-018).
-- Um registro por cliente da Home Care (residencial ou comercial). O card nasce
-- automaticamente quando o cliente aceita a proposta na tela Cotacoes (/homecare-quotes),
-- ou manualmente na tela CRM (/homecare-crm).
-- A proposta aceita fica guardada em quote (jsonb), do jeito que foi mostrada ao cliente.
-- Foto da fachada no bucket privado homecare-photos, path {client_id}/facade-{timestamp}.jpg.
--
-- Idempotente. NAO aplicar sozinho em producao: o Fabinho roda este arquivo no Supabase
-- (ou autoriza o Claude a aplicar). Pode publicar o codigo antes: as telas avisam que a
-- tabela falta e o resto do ERP continua funcionando.

create table if not exists public.homecare_clients (
  id uuid primary key default gen_random_uuid(),
  mode text not null default 'com' check (mode in ('res', 'com')),
  stage text not null default 'lead'
    check (stage in ('lead', 'proposal', 'approved', 'active', 'paused', 'lost')),
  name text not null,
  kind text,
  contact_name text,
  contact_role text,
  phone text,
  email text,
  address text,
  notes text,
  plan_id text,
  plan_name text,
  visits_per_year integer,
  price_visit numeric(10,2),
  price_month numeric(10,2),
  price_year numeric(10,2),
  one_time_price numeric(10,2),
  extras_total numeric(10,2) not null default 0,
  quote jsonb,
  approved_by text,
  approved_at timestamptz,
  facade_photo_path text,
  best_days text[] not null default '{}',
  best_time_from time,
  best_time_to time,
  access_notes text,
  source text not null default 'field',
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists homecare_clients_stage_idx on public.homecare_clients (stage, updated_at desc);
create index if not exists homecare_clients_created_idx on public.homecare_clients (created_at desc);

create or replace function public.homecare_clients_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_homecare_clients_touch on public.homecare_clients;
create trigger trg_homecare_clients_touch
  before update on public.homecare_clients
  for each row execute function public.homecare_clients_touch();

alter table public.homecare_clients enable row level security;
revoke all on public.homecare_clients from anon, authenticated;
grant select, insert, update, delete on public.homecare_clients to authenticated;
grant all on public.homecare_clients to service_role;

drop policy if exists homecare_clients_team on public.homecare_clients;
create policy homecare_clients_team
  on public.homecare_clients
  for all
  to authenticated
  using (public.is_approved_user())
  with check (public.is_approved_user());

comment on table public.homecare_clients is
  'CRM da Fine Touch Home Care. Leitura e gravacao so para equipe aprovada (is_approved_user). Card criado no aceite da proposta em /homecare-quotes.';

-- Fotos (fachada) em bucket privado. Leitura por URL assinada.
insert into storage.buckets (id, name, public)
values ('homecare-photos', 'homecare-photos', false)
on conflict (id) do nothing;

drop policy if exists homecare_photos_select on storage.objects;
create policy homecare_photos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'homecare-photos' and public.is_approved_user());

drop policy if exists homecare_photos_insert on storage.objects;
create policy homecare_photos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'homecare-photos' and public.is_approved_user());

drop policy if exists homecare_photos_update on storage.objects;
create policy homecare_photos_update on storage.objects
  for update to authenticated
  using (bucket_id = 'homecare-photos' and public.is_approved_user())
  with check (bucket_id = 'homecare-photos' and public.is_approved_user());

drop policy if exists homecare_photos_delete on storage.objects;
create policy homecare_photos_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'homecare-photos' and public.is_approved_user());

-- Visitas de limpeza da Home Care (aparecem na Agenda do ERP e vao para o Google
-- Calendar da contact@ pelo mesmo servidor da agenda das obras, lib/calendar-sync.js,
-- tarefas calendar-hc-push e calendar-hc-remove).
create table if not exists public.homecare_visits (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.homecare_clients(id) on delete cascade,
  kind text not null default 'cleaning' check (kind in ('first', 'cleaning', 'visit')),
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'canceled')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  notes text,
  google_event_id text,
  google_calendar_id text not null default 'contact@ftdecordesign.com',
  google_html_link text,
  sync_status text not null default 'pending' check (sync_status in ('pending', 'synced', 'error')),
  sync_error text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint homecare_visits_time_ok check (ends_at > starts_at)
);

create index if not exists homecare_visits_client_idx on public.homecare_visits (client_id, starts_at);
create index if not exists homecare_visits_starts_idx on public.homecare_visits (starts_at);
create unique index if not exists homecare_visits_google_event_uidx
  on public.homecare_visits (google_event_id) where google_event_id is not null;

drop trigger if exists trg_homecare_visits_touch on public.homecare_visits;
create trigger trg_homecare_visits_touch
  before update on public.homecare_visits
  for each row execute function public.homecare_clients_touch();

alter table public.homecare_visits enable row level security;
revoke all on public.homecare_visits from anon, authenticated;
grant select, insert, update, delete on public.homecare_visits to authenticated;
grant all on public.homecare_visits to service_role;

drop policy if exists homecare_visits_team on public.homecare_visits;
create policy homecare_visits_team
  on public.homecare_visits
  for all
  to authenticated
  using (public.is_approved_user())
  with check (public.is_approved_user());

comment on table public.homecare_visits is
  'Visitas de limpeza da Home Care. Equipe aprovada (is_approved_user). Evento do Google escrito pelo servidor (calendar-hc-push).';
