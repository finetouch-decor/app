-- STATUS: APLICADO em 2026-12-07 no Supabase finetouch-app (migration ft014_lead_intents_fx).
-- FT-014: origem precisa dos contatos (pre-leads) + custo do Google Ads convertido para US$.
-- 1) fx_daily: cotacao diaria USD->BRL (BCE via api.frankfurter.dev), gravada pelo servidor no sync do Ads.
-- 2) google_ads_campaign_daily.cost_usd/fx_rate: custo em US$ pela cotacao do proprio dia (ou do ultimo dia util anterior).
-- 3) lead_intents: "pre-lead" criado quando alguem clica em WhatsApp/telefone/SMS no site, ou liga pelo anuncio
--    (relatorio de chamadas do Google Ads). Nao cria nada para quem so visitou e saiu.
-- 4) site_channel(): regra unica de canal (Google Ads, Meu Negocio, Google busca, IA, Instagram, Facebook, outro site, direto),
--    usada pelos pre-leads e pelo formulario do site (submit_site_lead).

-- ───────────── Cotacao ─────────────
create table if not exists public.fx_daily (
  date date not null,
  base text not null default 'USD',
  quote text not null,
  rate numeric not null check (rate > 0),
  source text not null default 'frankfurter/ECB',
  fetched_at timestamptz not null default now(),
  primary key (date, base, quote)
);
alter table public.fx_daily enable row level security;
drop policy if exists fx_daily_select_approved on public.fx_daily;
create policy fx_daily_select_approved on public.fx_daily for select to authenticated using (is_approved_user());

alter table public.google_ads_campaign_daily add column if not exists cost_usd numeric;
alter table public.google_ads_campaign_daily add column if not exists fx_rate numeric;

-- Converte o custo de cada dia pela cotacao daquele dia (fim de semana/feriado usa o ultimo dia util anterior).
create or replace function public.apply_ads_fx()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare n integer;
begin
  update public.google_ads_campaign_daily d
     set fx_rate = case when upper(coalesce(d.currency_code,'USD')) = 'USD' then 1 else (
           select f.rate from public.fx_daily f
            where f.base = 'USD' and f.quote = upper(d.currency_code) and f.date <= d.date
            order by f.date desc limit 1) end
   where d.date is not null; -- Supabase exige WHERE em UPDATE
  update public.google_ads_campaign_daily
     set cost_usd = round((cost_micros / 1e6) / fx_rate, 4)
   where fx_rate is not null;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.apply_ads_fx() from public, anon, authenticated;

-- ───────────── Canal (regra unica) ─────────────
create or replace function public.site_channel(p_gclid text, p_gbraid text, p_wbraid text, p_us text, p_um text, p_uc text, p_ref text)
returns text
language sql
immutable
as $$
  select case
    when coalesce(p_gclid,'') <> '' or coalesce(p_gbraid,'') <> '' or coalesce(p_wbraid,'') <> ''
      or (lower(coalesce(p_us,'')) = 'google' and lower(coalesce(p_um,'')) in ('cpc','ppc','paid','paidsearch','paid_search')) then 'google_ads'
    when lower(coalesce(p_um,'')) in ('gbp','gmb','maps','local') or lower(coalesce(p_us,'')) in ('gbp','gmb','google_business')
      or lower(coalesce(p_uc,'')) in ('gbp','gmb') then 'gbp'
    when lower(coalesce(p_us,'')) in ('instagram','ig') then 'instagram'
    when lower(coalesce(p_us,'')) in ('facebook','fb','meta') then 'facebook'
    when coalesce(p_ref,'') ~* '^https?://([a-z0-9-]+\.)*(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|bing\.com/chat)' then 'ai_assistant'
    when coalesce(p_ref,'') ~* '^https?://([a-z0-9-]+\.)*google\.' then 'organic'
    when coalesce(p_ref,'') ~* '^https?://([a-z0-9-]+\.)*(instagram\.com)' then 'instagram'
    when coalesce(p_ref,'') ~* '^https?://([a-z0-9-]+\.)*(facebook\.com|fb\.com|messenger\.com)' then 'facebook'
    when coalesce(p_ref,'') ~* '^https?://([a-z0-9-]+\.)*(bing|duckduckgo|yahoo)\.' then 'organic'
    when coalesce(p_ref,'') ~* '^https?://' and coalesce(p_ref,'') !~* '^https?://([a-z0-9-]+\.)*ftdecordesign\.com' then 'other_site'
    else 'website'
  end
$$;

-- ───────────── Pre-leads ─────────────
create table if not exists public.lead_intents (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  last_click_at timestamptz not null default now(),
  kind text not null check (kind in ('whatsapp','phone','sms','ads_call')),
  clicks integer not null default 1,
  status text not null default 'pending' check (status in ('pending','linked','dismissed','expired')),
  lead_id uuid references public.leads(id) on delete set null,
  channel text,
  visitor_id text,
  request_id text,
  gclid text, gbraid text, wbraid text,
  utm_source text, utm_medium text, utm_campaign text, utm_term text, utm_content text,
  referrer text, landing_page text, click_page text, click_label text,
  device text, os text, browser text, language text, screen text, timezone text,
  pages_viewed integer, seconds_on_site integer, visits integer, first_seen_at timestamptz,
  ads_campaign_id text, ads_campaign_name text, ads_ad_group text, ads_keyword text, ads_match_type text,
  ads_device text, ads_city text, ads_enriched_at timestamptz, ads_enrich_error text,
  call_resource text, call_duration_s integer, call_status text, caller_area_code text, call_type text,
  dismissed_reason text, linked_at timestamptz, linked_by uuid,
  landing_at timestamptz, ads_customer_id text
);
create unique index if not exists lead_intents_request_id_key on public.lead_intents (request_id) where request_id is not null;
create unique index if not exists lead_intents_call_resource_key on public.lead_intents (call_resource) where call_resource is not null;
create index if not exists lead_intents_created_idx on public.lead_intents (created_at desc);
create index if not exists lead_intents_visitor_idx on public.lead_intents (visitor_id, kind, last_click_at desc);
alter table public.lead_intents enable row level security;
drop policy if exists lead_intents_select_approved on public.lead_intents;
create policy lead_intents_select_approved on public.lead_intents for select to authenticated using (is_approved_user());
drop policy if exists lead_intents_update_approved on public.lead_intents;
create policy lead_intents_update_approved on public.lead_intents for update to authenticated using (is_approved_user()) with check (is_approved_user());

-- Chamado pelo site (chave publica). Mesmo visitante clicando de novo no mesmo botao em ate 3 h = o mesmo pre-lead (clicks+1).
create or replace function public.submit_site_intent(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t text := lower(btrim(coalesce(p->>'kind','')));
  v_req text := nullif(left(btrim(coalesce(p->>'request_id','')), 64), '');
  v_vis text := nullif(left(btrim(coalesce(p->>'visitor_id','')), 64), '');
  g text := nullif(left(btrim(coalesce(p->>'gclid','')), 200), '');
  gb text := nullif(left(btrim(coalesce(p->>'gbraid','')), 200), '');
  wb text := nullif(left(btrim(coalesce(p->>'wbraid','')), 200), '');
  us text := nullif(left(btrim(coalesce(p->>'utm_source','')), 200), '');
  um text := nullif(left(btrim(coalesce(p->>'utm_medium','')), 200), '');
  uc text := nullif(left(btrim(coalesce(p->>'utm_campaign','')), 200), '');
  ref text := nullif(left(btrim(coalesce(p->>'referrer','')), 300), '');
  v_id uuid;
begin
  if t not in ('whatsapp','phone','sms') then raise exception 'invalid_intent' using errcode = '22023'; end if;

  if v_req is not null then
    select id into v_id from public.lead_intents where request_id = v_req;
    if found then return jsonb_build_object('ok', true, 'id', v_id, 'duplicate', true); end if;
  end if;

  if (select count(*) from public.lead_intents where created_at > now() - interval '10 minutes' and kind <> 'ads_call') > 60 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;

  if v_vis is not null then
    select id into v_id from public.lead_intents
     where visitor_id = v_vis and kind = t and status = 'pending' and last_click_at > now() - interval '3 hours'
     order by last_click_at desc limit 1;
    if found then
      update public.lead_intents set clicks = clicks + 1, last_click_at = now(),
             click_page = coalesce(nullif(left(p->>'click_page',300),''), click_page),
             click_label = coalesce(nullif(left(p->>'click_label',120),''), click_label),
             pages_viewed = greatest(coalesce(pages_viewed,0), coalesce(nullif(p->>'pages_viewed','')::int,0)),
             seconds_on_site = greatest(coalesce(seconds_on_site,0), coalesce(nullif(p->>'seconds_on_site','')::int,0))
       where id = v_id;
      return jsonb_build_object('ok', true, 'id', v_id, 'repeat', true);
    end if;
  end if;

  insert into public.lead_intents (kind, channel, visitor_id, request_id, gclid, gbraid, wbraid,
    utm_source, utm_medium, utm_campaign, utm_term, utm_content, referrer, landing_page, click_page, click_label,
    device, os, browser, language, screen, timezone, pages_viewed, seconds_on_site, visits, first_seen_at, landing_at)
  values (t, public.site_channel(g, gb, wb, us, um, uc, ref), v_vis, v_req, g, gb, wb,
    us, um, uc, nullif(left(p->>'utm_term',200),''), nullif(left(p->>'utm_content',200),''), ref,
    nullif(left(p->>'landing_page',300),''), nullif(left(p->>'click_page',300),''), nullif(left(p->>'click_label',120),''),
    nullif(left(p->>'device',20),''), nullif(left(p->>'os',40),''), nullif(left(p->>'browser',40),''),
    nullif(left(p->>'language',20),''), nullif(left(p->>'screen',20),''), nullif(left(p->>'timezone',60),''),
    case when coalesce(p->>'pages_viewed','') <> '' then least((p->>'pages_viewed')::int, 10000) end,
    case when coalesce(p->>'seconds_on_site','') <> '' then least((p->>'seconds_on_site')::int, 864000) end,
    case when coalesce(p->>'visits','') <> '' then least((p->>'visits')::int, 10000) end,
    case when coalesce(p->>'first_seen_at','') ~ '^\d{4}-\d{2}-\d{2}T' then (p->>'first_seen_at')::timestamptz end,
    case when coalesce(p->>'landing_at','') ~ '^\d{4}-\d{2}-\d{2}T' then (p->>'landing_at')::timestamptz end)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
exception when invalid_text_representation or numeric_value_out_of_range then
  raise exception 'invalid_intent' using errcode = '22023';
end;
$$;
revoke all on function public.submit_site_intent(jsonb) from public;
grant execute on function public.submit_site_intent(jsonb) to anon, authenticated;

-- Pre-leads sem resposta por 7 dias saem da fila (ficam no historico como expired).
create or replace function public.expire_lead_intents()
returns integer
language sql
security definer
set search_path = public, pg_temp
as $$
  with u as (update public.lead_intents set status = 'expired' where status = 'pending' and last_click_at < now() - interval '7 days' returning 1)
  select count(*)::int from u
$$;
revoke all on function public.expire_lead_intents() from public, anon, authenticated;

-- Formulario do site: mesma regra de canal; vincula pre-leads do mesmo visitante (ultimas 72 h) ao lead criado.
create or replace function public.submit_site_lead(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text := left(btrim(coalesce(p->>'name','')), 100);
  v_email text := lower(left(btrim(coalesce(p->>'email','')), 255));
  v_phone text := left(btrim(coalesce(p->>'phone','')), 30);
  v_service text := nullif(left(btrim(coalesce(p->>'service','')), 100), '');
  v_message text := left(btrim(coalesce(p->>'message','')), 1000);
  v_req text := nullif(left(btrim(coalesce(p->>'request_id','')), 64), '');
  v_vis text := nullif(left(btrim(coalesce(p->>'visitor_id','')), 64), '');
  v_gclid text := nullif(left(btrim(coalesce(p->>'gclid','')), 200), '');
  v_gbraid text := nullif(left(btrim(coalesce(p->>'gbraid','')), 200), '');
  v_wbraid text := nullif(left(btrim(coalesce(p->>'wbraid','')), 200), '');
  v_us text := nullif(left(btrim(coalesce(p->>'utm_source','')), 200), '');
  v_um text := nullif(left(btrim(coalesce(p->>'utm_medium','')), 200), '');
  v_uc text := nullif(left(btrim(coalesce(p->>'utm_campaign','')), 200), '');
  v_ut text := nullif(left(btrim(coalesce(p->>'utm_term','')), 200), '');
  v_ucont text := nullif(left(btrim(coalesce(p->>'utm_content','')), 200), '');
  v_landing text := nullif(left(btrim(coalesce(p->>'landing_page','')), 300), '');
  v_ref text := nullif(left(btrim(coalesce(p->>'referrer','')), 300), '');
  v_client uuid;
  v_lead uuid;
  v_existing uuid;
  v_src text;
begin
  if length(v_name) < 2 or length(v_phone) < 7 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_lead' using errcode = '22023';
  end if;

  if v_req is not null then
    select lead_id into v_existing from public.lead_attribution where request_id = v_req;
    if found then
      return jsonb_build_object('ok', true, 'lead_id', v_existing, 'duplicate', true);
    end if;
  end if;

  if (select count(*) from public.lead_attribution where captured_at > now() - interval '10 minutes') > 40 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;

  v_src := public.site_channel(v_gclid, v_gbraid, v_wbraid, v_us, v_um, v_uc, v_ref);

  select id into v_client from public.clients
   where lower(coalesce(email,'')) = v_email
      or regexp_replace(coalesce(phone,''), '\D', '', 'g') = regexp_replace(v_phone, '\D', '', 'g')
   order by created_at limit 1;
  if v_client is null then
    insert into public.clients (name, email, phone, source) values (v_name, v_email, v_phone, 'website') returning id into v_client;
  end if;

  insert into public.leads (client_id, status, project_type, source, campaign_name, notes, first_contact_date)
  values (v_client, 'lead', v_service, v_src, v_uc, left('Pedido de orcamento pelo site: ' || v_message, 1500), current_date)
  returning id into v_lead;

  insert into public.lead_attribution (lead_id, gclid, gbraid, wbraid, utm_source, utm_medium, utm_campaign, utm_term, utm_content, landing_page, referrer, request_id)
  values (v_lead, v_gclid, v_gbraid, v_wbraid, v_us, v_um, v_uc, v_ut, v_ucont, v_landing, v_ref, v_req);

  if v_vis is not null then
    update public.lead_intents set status = 'linked', lead_id = v_lead, linked_at = now()
     where visitor_id = v_vis and status = 'pending' and last_click_at > now() - interval '72 hours';
  end if;

  return jsonb_build_object('ok', true, 'lead_id', v_lead, 'source', v_src, 'duplicate', false);
end;
$$;
revoke all on function public.submit_site_lead(jsonb) from public;
grant execute on function public.submit_site_lead(jsonb) to anon, authenticated;

-- CRM: "Completar pre-lead" vincula o pre-lead ao lead criado e grava a atribuicao (lead_attribution so aceita escrita pelo servidor).
create or replace function public.link_lead_intent(p_intent uuid, p_lead uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare r public.lead_intents%rowtype;
begin
  if not public.is_approved_user() then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into r from public.lead_intents where id = p_intent for update;
  if not found then raise exception 'intent_not_found' using errcode = '22023'; end if;
  if not exists (select 1 from public.leads where id = p_lead) then raise exception 'lead_not_found' using errcode = '22023'; end if;
  update public.lead_intents set status = 'linked', lead_id = p_lead, linked_at = now(), linked_by = auth.uid() where id = p_intent;
  if not exists (select 1 from public.lead_attribution where lead_id = p_lead)
     and (r.gclid is not null or r.gbraid is not null or r.wbraid is not null or r.utm_source is not null or r.referrer is not null or r.ads_campaign_id is not null) then
    insert into public.lead_attribution (lead_id, gclid, gbraid, wbraid, utm_source, utm_medium, utm_campaign, utm_term, utm_content, landing_page, referrer, google_ads_campaign_id)
    values (p_lead, r.gclid, r.gbraid, r.wbraid, r.utm_source, r.utm_medium, r.utm_campaign, r.utm_term, r.utm_content, r.landing_page, r.referrer, r.ads_campaign_id);
  end if;
  update public.leads set source = coalesce(source, r.channel), campaign_name = coalesce(campaign_name, r.ads_campaign_name, r.utm_campaign) where id = p_lead;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.link_lead_intent(uuid, uuid) from public, anon;
grant execute on function public.link_lead_intent(uuid, uuid) to authenticated;
