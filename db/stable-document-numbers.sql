-- Numeros estaveis de proposta (FT-xxxx), combo (FTB-xxxx) e invoice (INV-...).
-- NAO APLICADO. Rodar no SQL editor do Supabase.
-- Idempotente: rodar de novo nao renumera o que ja esta gravado e nao reutiliza
-- numero de registro apagado.
--
-- Ordem recomendada: fazer o merge/deploy deste codigo ANTES (ou junto) deste SQL.
-- O codigo novo, se subir antes, continua no calculo antigo enquanto a coluna ou a
-- funcao nao existirem. Depois deste SQL, a tela passa a ler o numero gravado.
--
-- Proposta e combo: o numero que a tela mostra hoje e a posicao com created_at
-- crescente (a mais antiga = 0001). Empate de created_at desempata por id
-- crescente. Este arquivo grava exatamente essa posicao e, dali pra frente, o
-- banco entrega o proximo numero sozinho (nao muda se alguem apagar um documento).
--
-- Invoice: invoice_number que ja existe NAO e alterado.
-- Invoice nova, uma so (tela de invoices): INV-<n>, sem sufixo.
-- Parcelas geradas juntas (proposta ou combo): INV-<n>-1, INV-<n>-2, ...
--   o sufixo continua porque esse fluxo sempre mostrou a parcela assim.
-- <n> comeca em 1500 e segue o maior prefixo INV- ja gravado (inclusive INV-8492-1,
--   cujo prefixo e 8492). Dois inserts ao mesmo tempo nao pegam o mesmo numero.

-- ───────────── Sequences (so o banco avanca; o navegador nao) ─────────────
create sequence if not exists public.proposal_number_seq as bigint;
create sequence if not exists public.bundle_number_seq as bigint;
create sequence if not exists public.invoice_number_seq as bigint;

revoke all on sequence public.proposal_number_seq from public, anon, authenticated;
revoke all on sequence public.bundle_number_seq from public, anon, authenticated;
revoke all on sequence public.invoice_number_seq from public, anon, authenticated;

-- ───────────── Colunas ─────────────
alter table public.proposals add column if not exists proposal_number text;
alter table public.proposal_bundles add column if not exists bundle_number text;

comment on column public.proposals.proposal_number is
  'Numero estavel FT-xxxx, gravado na criacao. Nao muda se outra proposta for apagada.';
comment on column public.proposal_bundles.bundle_number is
  'Numero estavel FTB-xxxx, gravado na criacao. Nao muda se outro combo for apagado.';

-- ───────────── Funcoes / gatilhos ─────────────
create or replace function public.proposals_assign_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.proposal_number := 'FT-' || lpad(nextval('public.proposal_number_seq')::text, 4, '0');
    return new;
  end if;
  if old.proposal_number is not null and btrim(old.proposal_number) <> '' then
    new.proposal_number := old.proposal_number;
  end if;
  return new;
end;
$$;

create or replace function public.bundles_assign_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    new.bundle_number := 'FTB-' || lpad(nextval('public.bundle_number_seq')::text, 4, '0');
    return new;
  end if;
  if old.bundle_number is not null and btrim(old.bundle_number) <> '' then
    new.bundle_number := old.bundle_number;
  end if;
  return new;
end;
$$;

-- Trava o contador de invoice entre a funcao allocate_invoice_numbers e este gatilho,
-- para um numero informado na mao (codigo antigo) tambem empurrar a sequence pra frente.
create or replace function public.invoices_assign_number()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  prefix bigint;
  lv bigint;
  called boolean;
begin
  if tg_op = 'UPDATE' then
    if old.invoice_number is not null and btrim(old.invoice_number) <> '' then
      new.invoice_number := old.invoice_number;
    end if;
    return new;
  end if;

  perform pg_advisory_xact_lock(81421501);

  if new.invoice_number is null or btrim(new.invoice_number) = '' then
    new.invoice_number := 'INV-' || nextval('public.invoice_number_seq')::text;
    return new;
  end if;

  prefix := substring(upper(new.invoice_number) from '^INV-([0-9]+)')::bigint;
  if prefix is not null then
    select last_value, is_called into lv, called from public.invoice_number_seq;
    if prefix > (case when called then lv else 0 end) then
      perform setval('public.invoice_number_seq', prefix, true);
    end if;
  end if;
  return new;
end;
$$;

-- p_count = 1 -> INV-<n>. p_count > 1 -> INV-<n>-1 .. INV-<n>-p_count (um so nextval).
create or replace function public.allocate_invoice_numbers(p_count integer)
returns text[]
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  base bigint;
  i integer;
  nums text[] := array[]::text[];
begin
  if p_count is null or p_count < 1 or p_count > 24 then
    raise exception 'invalid_count' using errcode = '22023';
  end if;
  if not public.is_approved_user() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(81421501);
  base := nextval('public.invoice_number_seq');

  if p_count = 1 then
    return array['INV-' || base::text];
  end if;
  for i in 1..p_count loop
    nums := nums || ('INV-' || base::text || '-' || i::text);
  end loop;
  return nums;
end;
$$;

revoke all on function public.proposals_assign_number() from public, anon;
revoke all on function public.bundles_assign_number() from public, anon;
revoke all on function public.invoices_assign_number() from public, anon;
revoke all on function public.allocate_invoice_numbers(integer) from public, anon;
grant execute on function public.proposals_assign_number() to authenticated, service_role;
grant execute on function public.bundles_assign_number() to authenticated, service_role;
grant execute on function public.invoices_assign_number() to authenticated, service_role;
grant execute on function public.allocate_invoice_numbers(integer) to authenticated;

drop trigger if exists trg_proposals_assign_number on public.proposals;
create trigger trg_proposals_assign_number
  before insert or update of proposal_number on public.proposals
  for each row execute function public.proposals_assign_number();

drop trigger if exists trg_bundles_assign_number on public.proposal_bundles;
create trigger trg_bundles_assign_number
  before insert or update of bundle_number on public.proposal_bundles
  for each row execute function public.bundles_assign_number();

drop trigger if exists trg_invoices_assign_number on public.invoices;
create trigger trg_invoices_assign_number
  before insert or update of invoice_number on public.invoices
  for each row execute function public.invoices_assign_number();

-- ───────────── Backfill: so preenche o que ainda esta vazio ─────────────
lock table public.proposals in share row exclusive mode;
lock table public.proposal_bundles in share row exclusive mode;
lock table public.invoices in share row exclusive mode;

with ranked as (
  select id,
         'FT-' || lpad(row_number() over (order by created_at asc nulls last, id asc)::text, 4, '0') as num
  from public.proposals
)
update public.proposals p
   set proposal_number = r.num
  from ranked r
 where p.id = r.id
   and (p.proposal_number is null or btrim(p.proposal_number) = '')
   and not exists (
     select 1 from public.proposals o
      where o.proposal_number = r.num and o.id <> p.id
   );

with ranked as (
  select id,
         'FTB-' || lpad(row_number() over (order by created_at asc nulls last, id asc)::text, 4, '0') as num
  from public.proposal_bundles
)
update public.proposal_bundles b
   set bundle_number = r.num
  from ranked r
 where b.id = r.id
   and (b.bundle_number is null or btrim(b.bundle_number) = '')
   and not exists (
     select 1 from public.proposal_bundles o
      where o.bundle_number = r.num and o.id <> b.id
   );

-- Se alguma linha ficou sem numero (o numero historico ja estava ocupado), pega o proximo livre.
do $$
declare
  r record;
  n bigint;
  candidate text;
begin
  for r in
    select id from public.proposals
    where proposal_number is null or btrim(proposal_number) = ''
    order by created_at asc nulls last, id asc
  loop
    loop
      n := nextval('public.proposal_number_seq');
      candidate := 'FT-' || lpad(n::text, 4, '0');
      exit when not exists (select 1 from public.proposals where proposal_number = candidate);
    end loop;
    update public.proposals
       set proposal_number = candidate
     where id = r.id
       and (proposal_number is null or btrim(proposal_number) = '');
  end loop;

  for r in
    select id from public.proposal_bundles
    where bundle_number is null or btrim(bundle_number) = ''
    order by created_at asc nulls last, id asc
  loop
    loop
      n := nextval('public.bundle_number_seq');
      candidate := 'FTB-' || lpad(n::text, 4, '0');
      exit when not exists (select 1 from public.proposal_bundles where bundle_number = candidate);
    end loop;
    update public.proposal_bundles
       set bundle_number = candidate
     where id = r.id
       and (bundle_number is null or btrim(bundle_number) = '');
  end loop;
end $$;

-- Sequence nao volta atras. Proximo numero = maior ja gravado + 1.
-- Invoice: piso 1499, para a primeira nova sair INV-1500, como a tela ja fazia.
do $$
declare
  mx bigint;
  lv bigint;
  called boolean;
  target bigint;
begin
  select coalesce(max((regexp_match(proposal_number, '^FT-([0-9]+)$'))[1]::bigint), 0)
    into mx from public.proposals;
  select last_value, is_called into lv, called from public.proposal_number_seq;
  if not called and mx = 0 then
    perform setval('public.proposal_number_seq', 1, false);
  elsif mx > (case when called then lv else 0 end) then
    perform setval('public.proposal_number_seq', mx, true);
  end if;

  select coalesce(max((regexp_match(bundle_number, '^FTB-([0-9]+)$'))[1]::bigint), 0)
    into mx from public.proposal_bundles;
  select last_value, is_called into lv, called from public.bundle_number_seq;
  if not called and mx = 0 then
    perform setval('public.bundle_number_seq', 1, false);
  elsif mx > (case when called then lv else 0 end) then
    perform setval('public.bundle_number_seq', mx, true);
  end if;

  select coalesce(max((regexp_match(upper(invoice_number), '^INV-([0-9]+)'))[1]::bigint), 0)
    into mx from public.invoices
   where invoice_number is not null;
  target := greatest(mx, 1499);
  select last_value, is_called into lv, called from public.invoice_number_seq;
  if target > (case when called then lv else 0 end) then
    perform setval('public.invoice_number_seq', target, true);
  end if;
end $$;

-- ───────────── Integridade ─────────────
alter table public.proposals drop constraint if exists proposals_proposal_number_format;
alter table public.proposals
  add constraint proposals_proposal_number_format
  check (proposal_number ~ '^FT-[0-9]{4,}$');

alter table public.proposal_bundles drop constraint if exists proposal_bundles_bundle_number_format;
alter table public.proposal_bundles
  add constraint proposal_bundles_bundle_number_format
  check (bundle_number ~ '^FTB-[0-9]{4,}$');

alter table public.proposals alter column proposal_number set not null;
alter table public.proposal_bundles alter column bundle_number set not null;

create unique index if not exists proposals_proposal_number_uidx
  on public.proposals (proposal_number);
create unique index if not exists proposal_bundles_bundle_number_uidx
  on public.proposal_bundles (bundle_number);

do $$
begin
  if exists (
    select 1 from public.invoices
    where invoice_number is not null and btrim(invoice_number) <> ''
    group by invoice_number
    having count(*) > 1
  ) then
    raise warning 'invoice_number duplicado: indice unico NAO criado. Nenhum invoice_number foi alterado; corrija as duplicatas e rode este arquivo de novo.';
  else
    execute 'create unique index if not exists invoices_invoice_number_uidx on public.invoices (invoice_number)';
  end if;
end $$;
