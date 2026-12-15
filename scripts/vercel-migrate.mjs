// Executado no build da Vercel (produção): aplica as migrações novas antes de publicar o código que depende delas.
// Bancos já inicializados (tabela reports existente) só registram 0001/0002 sem reexecutá-las.
import { readFileSync, readdirSync } from 'node:fs';
import { connect } from './db.mjs';

if (process.env.VERCEL && process.env.VERCEL_ENV !== 'production') { console.log('Migrações: ignoradas fora da produção.'); process.exit(0); }
if (!process.env.DATABASE_URL) { console.log('Migrações: DATABASE_URL ausente, nada a fazer.'); process.exit(0); }
const sql = connect();
await sql`create table if not exists sgq_schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
const done = new Set((await sql`select name from sgq_schema_migrations`).map(r => r.name));
const initialized = (await sql`select to_regclass('public.reports') as t`)[0].t !== null;
for (const name of readdirSync('supabase/migrations').filter(n => n.endsWith('.sql')).sort()) {
  if (done.has(name)) continue;
  const baseline = initialized && /^000[12]_/.test(name);
  await sql.begin(async tx => {
    if (!baseline) await tx.unsafe(readFileSync('supabase/migrations/' + name, 'utf8'));
    await tx`insert into sgq_schema_migrations (name) values (${name}) on conflict do nothing`;
  });
  console.log(baseline ? 'registrada (já existente):' : 'aplicada:', name);
}
await sql.end();
