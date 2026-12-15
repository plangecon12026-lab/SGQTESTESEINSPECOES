import type postgres from 'postgres';
import { sql } from './pg';

// Importação incremental de tabelas exportadas do QIST original (JSON por tabela).
// Regras (LEIA-ME do pacote): não substitui o banco, não apaga linhas ausentes, ignora duplicatas idênticas,
// separa conflitos e versões mais recentes do destino para revisão e recalcula contadores sem reduzi-los.

type Row = Record<string, unknown>;
type Db = postgres.Sql | postgres.TransactionSql;
export type Action = 'insert' | 'update' | 'same' | 'conflict';
export type PlanItem = { table: string; id: string; action: Action; reason?: string; label: string; row: Row; before?: Row };
export type Reservation = { table: string; issuer_key: string; year: number; sequence: number; label?: string };
export type PlanResult = { items: PlanItem[]; summary: Record<string, Record<Action, number>>; errors: string[] };
export type Undo = {
  inserted: { table: string; id: string }[];
  updated: { table: string; id: string; before: Row }[];
  counters: { table: string; where: Row; before: Row | null }[];
  files: string[];
};

/** Linhas do destino alteradas antes deste instante são consideradas intocadas desde a base de 12/11. */
export const BASE_CUTOFF = '2026-11-13T03:00:00.000Z';

const TABLE = /^(ct_[a-z][a-z0-9_]{0,48}__)?(sgq_records|sgq_revisions|reports|occurrence_tracking)$|^calibration_instruments$/;
const COLUMN = /^[a-z_][a-z0-9_]{0,62}$/;
const ORDER = ['sgq_records', 'reports', 'occurrence_tracking', 'calibration_instruments', 'sgq_revisions'];

export function tableKind(table: string) { return table.replace(/^ct_[a-z][a-z0-9_]{0,48}__/, ''); }
export function tablePrefix(table: string) { return table.slice(0, table.length - tableKind(table).length); }
export function validTable(table: string) { return TABLE.test(table); }
const q = (name: string) => { if (!COLUMN.test(name) && !validTable(name)) throw new Error('Nome inválido: ' + name); return '"' + name + '"'; };
const norm = (v: unknown) => v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v);
const stamp = (r: Row | undefined) => String(r?.updated_at ?? r?.completed_at ?? r?.created_at ?? '');
function label(table: string, r: Row) {
  const kind = tableKind(table), where = table.startsWith('ct_') ? table.slice(3, table.indexOf('__')) : 's11d';
  const id = String(r.number ?? r.report_number ?? r.tag ?? r.title ?? r.id ?? '');
  return `${where} · ${kind === 'sgq_revisions' ? 'revisão ' + String(r.revision ?? '') + ' de ' + String(r.record_id ?? '') : id}`;
}

async function columns(db: Db, table: string) {
  const rows = await db`select column_name from information_schema.columns where table_schema = 'public' and table_name = ${table}`;
  return new Set(rows.map(r => String(r.column_name)));
}

/** Monta o plano: o que entra, o que é igual, o que atualiza e o que fica separado para revisão. */
export async function plan(tables: Record<string, Row[]>, db: Db = sql()): Promise<PlanResult> {
  const items: PlanItem[] = [], errors: string[] = [];
  const names = Object.keys(tables).sort((a, b) => ORDER.indexOf(tableKind(a)) - ORDER.indexOf(tableKind(b)) || a.localeCompare(b));
  const willExist = new Set<string>(); // "tabela:id" de registros que existirão após aplicar
  const taken = new Map<string, string>(); // chaves únicas usadas no lote → id
  for (const table of names) {
    if (!validTable(table)) { errors.push(`Tabela não permitida: ${table}`); continue; }
    const exists = (await db`select to_regclass(${'public.' + table}) as t`)[0]?.t;
    if (!exists) { errors.push(`Tabela inexistente no destino: ${table} (crie o contrato antes).`); continue; }
    const cols = await columns(db, table), rows = tables[table];
    if (!Array.isArray(rows)) { errors.push(`Formato inválido em ${table}`); continue; }
    const ids = rows.map(r => String(r?.id ?? ''));
    if (ids.some(id => !id)) { errors.push(`Há linhas sem id em ${table}`); continue; }
    const current = new Map((await db.unsafe(`select * from ${q(table)} where id = any($1)`, [ids])).map(r => [String(r.id), r as Row]));
    const kind = tableKind(table), prefix = tablePrefix(table);
    for (const raw of rows) {
      const row = Object.fromEntries(Object.entries(raw).filter(([k]) => cols.has(k)));
      const id = String(row.id), dest = current.get(id), item: PlanItem = { table, id, action: 'insert', label: label(table, row), row };
      items.push(item);
      if (dest) {
        const differs = Object.keys(row).some(k => norm(row[k]) !== norm(dest[k]));
        if (!differs) { item.action = 'same'; willExist.add(table + ':' + id); continue; }
        item.before = dest;
        if (kind === 'sgq_revisions') { item.action = 'conflict'; item.reason = 'Revisão com o mesmo id e conteúdo diferente no destino.'; willExist.add(table + ':' + id); continue; }
        if (stamp(dest) >= BASE_CUTOFF) { item.action = 'conflict'; item.reason = `Alterado no novo site em ${stamp(dest).slice(0, 16)}; não sobrescrito.`; willExist.add(table + ':' + id); continue; }
        if (stamp(row) <= stamp(dest)) { item.action = 'conflict'; item.reason = 'A versão do destino é igual ou mais recente.'; willExist.add(table + ':' + id); continue; }
        item.action = 'update';
      }
      // Unicidade: número, sequência, revisão e TAG não podem colidir com outro id.
      const checks: [string, string, unknown[]][] = [];
      if (kind === 'sgq_records') checks.push(['número ' + row.number, `select id from ${q(table)} where id <> $1 and (number = $2 or (kind = $3 and year = $4 and sequence = $5)) limit 1`, [id, row.number, row.kind, row.year, row.sequence]], ['', '', [`n:${table}:${row.number}`, `s:${table}:${row.kind}:${row.year}:${row.sequence}`]]);
      if (kind === 'reports') checks.push(['número ' + row.report_number, `select id from ${q(table)} where id <> $1 and (report_number = $2 or (issuer_key = $3 and year = $4 and sequence = $5)) limit 1`, [id, row.report_number, row.issuer_key, row.year, row.sequence]], ['', '', [`n:${table}:${row.report_number}`, `s:${table}:${row.issuer_key}:${row.year}:${row.sequence}`]]);
      if (kind === 'sgq_revisions') checks.push(['revisão ' + row.revision, `select id from ${q(table)} where id <> $1 and record_id = $2 and revision = $3 limit 1`, [id, row.record_id, row.revision]], ['', '', [`r:${table}:${row.record_id}:${row.revision}`]]);
      if (kind === 'occurrence_tracking') checks.push(['ocorrência', `select id from ${q(table)} where id <> $1 and report_id = $2 and situation_id = $3 limit 1`, [id, row.report_id, row.situation_id]], ['', '', [`o:${table}:${row.report_id}:${row.situation_id}`]]);
      if (kind === 'calibration_instruments') checks.push(['TAG ' + row.tag, `select id from ${q(table)} where id <> $1 and contract_id = $2 and lower(tag) = lower($3) limit 1`, [id, row.contract_id, row.tag]], ['', '', [`t:${row.contract_id}:${String(row.tag).toLowerCase()}`]]);
      let blocked = '';
      for (const [what, query, args] of checks) {
        if (query) { const hit = (await db.unsafe(query, args as never[]))[0]; if (hit) { blocked = `${what} já usado no destino por outro registro (${String(hit.id).slice(0, 18)}).`; break; } }
        else for (const key of args as string[]) { const other = taken.get(key); if (other && other !== id) { blocked = 'Duplicado dentro do próprio pacote.'; break; } }
      }
      if (!blocked && kind === 'sgq_revisions') {
        const parent = prefix + 'sgq_records', rid = String(row.record_id);
        if (!willExist.has(parent + ':' + rid) && !(await db.unsafe(`select 1 from ${q(parent)} where id = $1`, [rid]))[0]) blocked = 'Registro de origem desta revisão não existe no destino nem no pacote.';
      }
      if (blocked) { item.action = 'conflict'; item.reason = blocked; if (dest) willExist.add(table + ':' + id); continue; }
      for (const [, query, args] of checks) if (!query) for (const key of args as string[]) taken.set(key, id);
      willExist.add(table + ':' + id);
    }
  }
  const summary: PlanResult['summary'] = {};
  for (const it of items) { const s = summary[it.table] ??= { insert: 0, update: 0, same: 0, conflict: 0 }; s[it.action]++; }
  return { items, summary, errors };
}

async function setCounter(tx: Db, undo: Undo, table: string, where: Row, column: string, value: number) {
  const keys = Object.keys(where);
  const cond = keys.map((k, i) => `${q(k)} = $${i + 1}`).join(' and ');
  const before = (await tx.unsafe(`select * from ${q(table)} where ${cond}`, Object.values(where) as never[]))[0] as Row | undefined;
  if (before && Number(before[column]) >= value) return;
  undo.counters.push({ table, where, before: before ?? null });
  if (before) await tx.unsafe(`update ${q(table)} set ${q(column)} = $${keys.length + 1} where ${cond}`, [...Object.values(where), value] as never[]);
  else await tx.unsafe(`insert into ${q(table)} (${keys.map(q).join(',')},${q(column)}) values (${keys.map((_, i) => '$' + (i + 1)).join(',')},$${keys.length + 1})`, [...Object.values(where), value] as never[]);
}

/** Aplica o plano numa transação e grava o lote com tudo o que é preciso para desfazê-lo. */
export async function apply(tables: Record<string, Row[]>, opts: { by: string; source: string; reservations?: Reservation[] }) {
  return sql().begin(async tx => {
    await tx`lock table sgq_import_batches in exclusive mode`;
    const result = await plan(tables, tx);
    if (result.errors.length) throw new Error(result.errors.join(' '));
    const undo: Undo = { inserted: [], updated: [], counters: [], files: [] };
    for (const it of result.items) {
      const cols = Object.keys(it.row);
      if (it.action === 'insert') {
        await tx.unsafe(`insert into ${q(it.table)} (${cols.map(q).join(',')}) values (${cols.map((_, i) => '$' + (i + 1)).join(',')})`, cols.map(c => it.row[c]) as never[]);
        undo.inserted.push({ table: it.table, id: it.id });
      } else if (it.action === 'update') {
        const set = cols.filter(c => c !== 'id');
        await tx.unsafe(`update ${q(it.table)} set ${set.map((c, i) => `${q(c)} = $${i + 2}`).join(',')} where id = $1`, [it.id, ...set.map(c => it.row[c])] as never[]);
        undo.updated.push({ table: it.table, id: it.id, before: Object.fromEntries(set.map(c => [c, it.before![c]])) });
      }
    }
    // Contadores a partir da base combinada, sem reduzir os existentes.
    const touched = new Set(result.items.filter(i => i.action === 'insert' || i.action === 'update').map(i => i.table));
    for (const table of touched) {
      const prefix = tablePrefix(table), kind = tableKind(table);
      if (kind === 'sgq_records') for (const r of await tx.unsafe(`select kind, year, max(sequence) as m from ${q(table)} where sequence > 0 group by kind, year`))
        await setCounter(tx, undo, prefix + 'sgq_counters', { key: `${r.kind}-${r.year}` }, 'value', Number(r.m));
      if (kind === 'reports') for (const r of await tx.unsafe(`select issuer_key, year, max(sequence) as m from ${q(table)} group by issuer_key, year`))
        await setCounter(tx, undo, prefix + 'report_counters', { issuer_key: r.issuer_key, year: Number(r.year) }, 'last_number', Number(r.m));
    }
    // Reservas não importadas continuam bloqueadas: o contador nunca devolve esses números.
    for (const r of opts.reservations ?? []) {
      if (tableKind(r.table) !== 'reports' || !validTable(r.table) || !Number.isInteger(r.sequence)) continue;
      await setCounter(tx, undo, tablePrefix(r.table) + 'report_counters', { issuer_key: r.issuer_key, year: r.year }, 'last_number', r.sequence);
    }
    const id = crypto.randomUUID(), now = new Date().toISOString();
    const summary = { ...result.summary, conflicts: result.items.filter(i => i.action === 'conflict').map(i => ({ table: i.table, id: i.id, label: i.label, reason: i.reason })), reservations: opts.reservations ?? [] };
    await tx`insert into sgq_import_batches (id, created_at, created_by, source, status, summary, undo) values (${id}, ${now}, ${opts.by}, ${opts.source}, 'aplicada', ${JSON.stringify(summary)}, ${JSON.stringify(undo)})`;
    return { id, result, undo };
  });
}

export async function addFiles(batchId: string, keys: string[]) {
  return sql().begin(async tx => {
    const row = (await tx`select undo, status from sgq_import_batches where id = ${batchId} for update`)[0];
    if (!row || row.status !== 'aplicada') throw new Error('Lote não encontrado ou já desfeito.');
    const undo = JSON.parse(String(row.undo)) as Undo;
    undo.files = [...new Set([...undo.files, ...keys])];
    await tx`update sgq_import_batches set undo = ${JSON.stringify(undo)} where id = ${batchId}`;
    return undo.files.length;
  });
}

/** Desfaz um lote: apaga o que entrou, devolve o que mudou e os contadores. Retorna os arquivos a remover. */
export async function rollback(batchId: string) {
  return sql().begin(async tx => {
    const row = (await tx`select undo, status from sgq_import_batches where id = ${batchId} for update`)[0];
    if (!row) throw new Error('Lote não encontrado.');
    if (row.status !== 'aplicada') throw new Error('Este lote já foi desfeito.');
    const undo = JSON.parse(String(row.undo)) as Undo;
    for (const c of [...undo.counters].reverse()) {
      const keys = Object.keys(c.where), cond = keys.map((k, i) => `${q(k)} = $${i + 1}`).join(' and ');
      if (c.before) { const set = Object.keys(c.before).filter(k => !keys.includes(k));
        await tx.unsafe(`update ${q(c.table)} set ${set.map((k, i) => `${q(k)} = $${keys.length + i + 1}`).join(',')} where ${cond}`, [...Object.values(c.where), ...set.map(k => c.before![k])] as never[]); }
      else await tx.unsafe(`delete from ${q(c.table)} where ${cond}`, Object.values(c.where) as never[]);
    }
    for (const u of [...undo.updated].reverse()) { const set = Object.keys(u.before);
      await tx.unsafe(`update ${q(u.table)} set ${set.map((k, i) => `${q(k)} = $${i + 2}`).join(',')} where id = $1`, [u.id, ...set.map(k => u.before[k])] as never[]); }
    for (const i of [...undo.inserted].reverse()) await tx.unsafe(`delete from ${q(i.table)} where id = $1`, [i.id]);
    await tx`update sgq_import_batches set status = 'desfeita', reverted_at = ${new Date().toISOString()} where id = ${batchId}`;
    return undo.files;
  });
}

export async function batches() {
  return sql()`select id, created_at, created_by, source, status, summary, reverted_at from sgq_import_batches order by created_at desc limit 20`;
}
