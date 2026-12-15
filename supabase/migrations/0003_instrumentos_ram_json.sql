-- QIST v101: instrumentos de calibração, RAM (análise de mudança) e funções JSON compatíveis com o SQLite original.
create table if not exists calibration_instruments (
  id text primary key,
  contract_id text not null,
  tag text not null,
  name text not null,
  model text not null default '',
  serial text not null default '',
  certificate text not null,
  calibrated_on text not null,
  valid_until text not null,
  active integer not null default 1,
  notes text not null default '',
  created_at text not null,
  updated_at text not null
);
create unique index if not exists calibration_instruments_contract_tag on calibration_instruments (contract_id, tag);
create index if not exists calibration_instruments_contract_validity on calibration_instruments (contract_id, valid_until);
alter table calibration_instruments enable row level security;

create table if not exists ram_records (
  id text primary key,
  contract_id text not null,
  number text not null,
  revision integer not null default 0,
  version integer not null default 0,
  parent_id text,
  data text not null,
  status text not null default 'Rascunho',
  initial_acceptance text,
  final_acceptance text,
  created_by text not null,
  created_at text not null,
  updated_at text not null
);
create unique index if not exists ram_number_revision on ram_records (contract_id, number, revision);
create unique index if not exists ram_parent_once on ram_records (contract_id, parent_id);
alter table ram_records enable row level security;

create table if not exists ram_signatures (
  id text primary key,
  contract_id text not null,
  email text not null,
  image text not null,
  updated_at text not null
);
create unique index if not exists ram_signature_user on ram_signatures (contract_id, email);
alter table ram_signatures enable row level security;

-- json_extract/json_set no estilo SQLite (caminhos '$.a.b'), sobre colunas text com JSON.
create or replace function sgq_json_path(path text) returns text[]
language sql immutable set search_path = public as $$
  select case when path = '$' then array[]::text[] else string_to_array(regexp_replace(path, '^\$\.', ''), '.') end
$$;
create or replace function json_extract(doc text, path text) returns text
language sql immutable set search_path = public as $$
  select case when doc is null or doc = '' then null else (doc::jsonb #>> sgq_json_path(path)) end
$$;
create or replace function json_set(doc text, path text, value text) returns text
language sql immutable set search_path = public as $$
  select jsonb_set(coalesce(nullif(doc, '')::jsonb, '{}'::jsonb), sgq_json_path(path), to_jsonb(value), true)::text
$$;
revoke execute on function sgq_json_path(text), json_extract(text, text), json_set(text, text, text) from anon, authenticated;
