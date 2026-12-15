-- Registro das importações incrementais (rotina privada da Gestão), com o necessário para desfazer cada uma.
create table if not exists sgq_import_batches (
  id text primary key,
  created_at text not null,
  created_by text not null,
  source text not null default '',
  status text not null default 'aplicada',
  summary text not null default '{}',
  undo text not null default '{}',
  reverted_at text
);
alter table sgq_import_batches enable row level security;
