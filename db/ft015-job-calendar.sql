-- Agenda das obras (FT-015).
-- Varios compromissos por obra (visita, medicao, instalacao de um ou mais dias).
-- Horario gravado em timestamptz; a tela e o Google usam America/New_York.
-- O ERP e a fonte da verdade. google_event_id evita duplicar o evento na agenda
-- de contact@ (a escrita no Google e so no servidor, lib/calendar-sync.js).
-- A conta OAuth e a que ja alimenta os relatorios. contact@ compartilha a agenda
-- com ela (permissao de alterar eventos). google_calendar_id guarda esse id;
-- o servidor usa GOOGLE_JOBS_CALENDAR_ID se existir, senao contact@ftdecordesign.com.
-- O token do Google NAO fica nesta tabela.
--
-- Idempotente. NAO aplicar sozinho em producao: o Fabinho roda este arquivo no Supabase.
-- Pode publicar o codigo antes: a tela de Obras avisa que a tabela falta e o resto
-- das obras continua funcionando. Ordem recomendada: publicar o codigo, aplicar
-- este SQL, ativar a Google Calendar API, reconectar o Google marcando a Agenda.

create table if not exists public.project_appointments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null default 'install'
    check (kind in ('visit', 'measure', 'install', 'other')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  notes text,
  location text,
  google_event_id text,
  google_calendar_id text not null default 'contact@ftdecordesign.com',
  google_html_link text,
  sync_status text not null default 'pending'
    check (sync_status in ('pending', 'synced', 'error')),
  sync_error text,
  remote_status text
    check (remote_status is null or remote_status in ('ok', 'moved', 'deleted')),
  remote_starts_at timestamptz,
  remote_ends_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint project_appointments_time_ok check (ends_at > starts_at)
);

-- Tabela ja criada fica com o default antigo ('primary'). Trocar o default nao
-- mexe em nenhuma linha. O servidor ignora 'primary' enquanto nao houver evento.
alter table public.project_appointments
  alter column google_calendar_id set default 'contact@ftdecordesign.com';

create index if not exists project_appointments_project_starts_idx
  on public.project_appointments (project_id, starts_at);
create index if not exists project_appointments_starts_idx
  on public.project_appointments (starts_at);
create unique index if not exists project_appointments_google_event_uidx
  on public.project_appointments (google_event_id)
  where google_event_id is not null;

create or replace function public.project_appointments_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_project_appointments_touch on public.project_appointments;
create trigger trg_project_appointments_touch
  before update on public.project_appointments
  for each row execute function public.project_appointments_touch();

alter table public.project_appointments enable row level security;
revoke all on public.project_appointments from anon, authenticated;
grant select, insert, update, delete on public.project_appointments to authenticated;
grant all on public.project_appointments to service_role;

drop policy if exists project_appointments_team on public.project_appointments;
create policy project_appointments_team
  on public.project_appointments
  for all
  to authenticated
  using (public.is_approved_user())
  with check (public.is_approved_user());

comment on table public.project_appointments is
  'Horarios das obras. Leitura e gravacao so para equipe aprovada (is_approved_user). Evento do Google e escrito pelo servidor.';
