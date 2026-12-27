-- Sincronizzazione della guida: da incollare una volta nell'SQL Editor di Supabase.
-- Nessun account: chi conosce il codice (circa 99 bit casuali) legge e scrive solo i propri dati.
-- La tabella non è raggiungibile da fuori: il sito, con la chiave pubblica, può chiamare soltanto le funzioni qui sotto.

create table if not exists public.progressi (
    code_hash bytea not null,          -- impronta del codice, che non viene mai salvato
    doc text not null check (doc in ('partita', 'squadra')),
    data jsonb not null,
    updated_at timestamptz not null default clock_timestamp(),
    primary key (code_hash, doc)
);
create index if not exists progressi_updated_at on public.progressi (updated_at);

alter table public.progressi enable row level security;
revoke all on public.progressi from public, anon, authenticated;

create or replace function public.sync_hash(p_code text) returns bytea
language plpgsql immutable set search_path = '' as $$
begin
    if p_code is null or p_code !~ '^[a-hjkmnp-z2-9]{20}$' then
        raise exception 'codice non valido' using errcode = '22023';
    end if;
    return pg_catalog.sha256(pg_catalog.convert_to(p_code, 'UTF8'));
end $$;

-- Restituisce solo i documenti cambiati dopo p_since: quando non c'è nulla di nuovo la risposta è quasi vuota.
create or replace function public.sync_read(p_code text, p_since timestamptz default null) returns jsonb
language sql stable security definer set search_path = '' as $$
    select coalesce(pg_catalog.jsonb_object_agg(p.doc, pg_catalog.jsonb_build_object('data', p.data, 'at', p.updated_at)), '{}'::jsonb)
    from public.progressi p
    where p.code_hash = public.sync_hash(p_code) and (p_since is null or p.updated_at > p_since)
$$;

-- Unisce i campi ricevuti a quelli salvati; le spunte dei Rari si uniscono una per una.
create or replace function public.sync_write(p_code text, p_doc text, p_fields jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
    v_hash bytea := public.sync_hash(p_code);
    v_row public.progressi;
begin
    if p_doc is null or p_doc not in ('partita', 'squadra') or p_fields is null or pg_catalog.jsonb_typeof(p_fields) <> 'object' then
        raise exception 'dati non validi' using errcode = '22023';
    end if;
    if not exists (select 1 from public.progressi p where p.code_hash = v_hash) then
        -- Il piano gratuito ha 500 MB: si tolgono i dati fermi da un anno e, vicino al limite, non si accettano codici nuovi.
        delete from public.progressi p where p.updated_at < pg_catalog.now() - interval '1 year';
        if pg_catalog.pg_total_relation_size('public.progressi') > 350000000 then
            raise exception 'spazio esaurito' using errcode = '53100';
        end if;
    end if;
    insert into public.progressi as p (code_hash, doc, data) values (v_hash, p_doc, p_fields)
    on conflict (code_hash, doc) do update set
        data = p.data || excluded.data || case when excluded.data ? 'rari'
            then pg_catalog.jsonb_build_object('rari', coalesce(p.data -> 'rari', '{}'::jsonb) || (excluded.data -> 'rari')) else '{}'::jsonb end,
        updated_at = pg_catalog.clock_timestamp()
    returning * into v_row;
    -- L'errore annulla anche la scrittura appena fatta.
    if pg_catalog.octet_length(v_row.data::text) > 250000 then
        raise exception 'dati troppo grandi' using errcode = '22023';
    end if;
    return pg_catalog.jsonb_build_object('data', v_row.data, 'at', v_row.updated_at);
end $$;

create or replace function public.sync_delete(p_code text) returns void
language sql security definer set search_path = '' as $$
    delete from public.progressi p where p.code_hash = public.sync_hash(p_code)
$$;

revoke execute on function public.sync_hash(text), public.sync_read(text, timestamptz), public.sync_write(text, text, jsonb), public.sync_delete(text) from public, anon, authenticated;
grant execute on function public.sync_read(text, timestamptz), public.sync_write(text, text, jsonb), public.sync_delete(text) to anon;
