"use client";
import { useEffect, useState } from 'react';
import { contractFetch } from '../../contract-client';

type Row = Record<string, unknown>;
type Anexo = { path: string; contract: string; key: string; bytes: number; sha256: string };
type Counts = { insert: number; update: number; same: number; conflict: number };
type Item = { table: string; id: string; action: string; label: string; reason?: string };
type Batch = { id: string; created_at: string; created_by: string; source: string; status: string; reverted_at?: string; summary: Record<string, unknown> };
type Package = { name: string; tables: Record<string, Row[]>; reservations: { table: string; issuer_key: string; year: number; sequence: number; label: string }[]; anexos: Anexo[]; previous: Anexo[]; pending: string[]; readme: string };

const API = '/api/gestao/importacao';
async function call(body: unknown) {
  const r = await contractFetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await r.text(); let data: Record<string, unknown> = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: `Resposta inesperada (código ${r.status}).` }; }
  if (!r.ok) throw new Error(String(data.error || `Erro no servidor (código ${r.status}).`));
  return data;
}
async function sha256(bytes: ArrayBuffer) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join(''); }
function mime(bytes: Uint8Array, key: string) {
  const ext = key.split('.').pop()?.toLowerCase() || '';
  const known: Record<string, string> = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel' };
  if (known[ext]) return known[ext];
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return 'application/octet-stream';
}

export default function ImportManager() {
  const [pkg, setPkg] = useState<Package | null>(null);
  const [anexosZip, setAnexosZip] = useState<File | null>(null);
  const [sim, setSim] = useState<{ summary: Record<string, Counts>; items: Item[]; errors: string[] } | null>(null);
  const [batch, setBatch] = useState<string>('');
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<Batch[]>([]);
  const [progress, setProgress] = useState('');
  const say = (line: string) => setLog(l => [...l, new Date().toLocaleTimeString('pt-BR') + ' · ' + line]);

  async function loadHistory() { try { const r = await contractFetch(API, { cache: 'no-store' }); const d = await r.json(); setHistory(d.batches || []); } catch { /* histórico é opcional */ } }
  useEffect(() => { void loadHistory(); }, []);

  async function readDados(file: File) {
    setError(''); setSim(null); setBatch('');
    try {
      const JSZip = (await import('jszip')).default;
      const zip = await JSZip.loadAsync(file);
      const text = async (p: string) => { const f = zip.file(p); return f ? f.async('string') : ''; };
      const tables: Record<string, Row[]> = {};
      for (const path of Object.keys(zip.files).filter(p => /^tabelas\/[a-z0-9_]+\.json$/.test(p)).sort())
        tables[path.slice(8, -5)] = JSON.parse(await zip.file(path)!.async('string'));
      if (!Object.keys(tables).length) throw new Error('Nenhuma tabela encontrada (pasta tabelas/ do pacote de Dados).');
      const reservas = JSON.parse((await text('pendencias/reservas_NAO_IMPORTAR.json')) || '[]') as Row[];
      const reservations = reservas.filter(r => r.report_number).map(r => ({ table: String(r.table || 'reports'), issuer_key: String(r.issuer_key), year: Number(r.year), sequence: Number(r.sequence), label: String(r.report_number) }));
      const pending = Object.keys(zip.files).filter(p => p.startsWith('pendencias/') && p.endsWith('.json'));
      setPkg({ name: file.name, tables, reservations, anexos: JSON.parse((await text('anexos.json')) || '[]'), previous: JSON.parse((await text('dependencia-anterior.json')) || '[]'), pending, readme: await text('LEIA-ME.txt') });
      say(`Pacote ${file.name} lido: ${Object.entries(tables).map(([t, r]) => `${t} (${r.length})`).join(', ')}.`);
    } catch (e) { setError((e as Error).message); }
  }

  async function simulate() {
    if (!pkg) return; setBusy(true); setError('');
    try { const r = await call({ action: 'simulate', tables: pkg.tables }) as typeof sim; setSim(r); say('Simulação concluída. Nada foi gravado.'); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function applyImport() {
    if (!pkg || !sim) return;
    const conflicts = sim.items.filter(i => i.action === 'conflict').length;
    if (!confirm(`Aplicar a importação no banco?\n\nConflitos (${conflicts}) ficam de fora e aparecem no relatório. Você pode desfazer este lote depois.`)) return;
    setBusy(true); setError('');
    try {
      const r = await call({ action: 'apply', tables: pkg.tables, source: pkg.name, reservations: pkg.reservations }) as { batchId: string; inserted: number; updated: number; counters: number };
      setBatch(r.batchId); say(`Registros aplicados: ${r.inserted} novos, ${r.updated} atualizados, ${r.counters} contador(es) ajustado(s). Lote ${r.batchId.slice(0, 8)}.`);
      void loadHistory();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  async function uploadAnexos() {
    if (!pkg || !anexosZip || !batch) return; setBusy(true); setError('');
    try {
      const JSZip = (await import('jszip')).default;
      say('Abrindo o ZIP de anexos…');
      const zip = await JSZip.loadAsync(anexosZip);
      const list: Anexo[] = pkg.anexos.length ? pkg.anexos : JSON.parse(await zip.file('anexos.json')!.async('string'));
      let sent = 0, existed = 0; const bad: string[] = [], uploaded: string[] = [];
      for (let i = 0; i < list.length; i += 20) {
        const chunk = list.slice(i, i + 20);
        const check = await call({ action: 'check-files', files: chunk.map(a => ({ key: a.key, bytes: a.bytes })) }) as { files: { key: string; exists: boolean; ok: boolean }[] };
        for (const a of chunk) {
          setProgress(`Anexo ${list.indexOf(a) + 1} de ${list.length}`);
          const status = check.files.find(f => f.key === a.key);
          if (status?.exists) { existed++; if (!status.ok) bad.push(`${a.key}: já existe com tamanho diferente`); continue; }
          const entry = zip.file(a.path);
          if (!entry) { bad.push(`${a.path}: ausente no ZIP`); continue; }
          const bytes = await entry.async('arraybuffer');
          if (bytes.byteLength !== a.bytes || await sha256(bytes) !== a.sha256) { bad.push(`${a.path}: hash ou tamanho não confere`); continue; }
          const type = mime(new Uint8Array(bytes.slice(0, 16)), a.key);
          const target = await call({ action: 'upload-url', key: a.key }) as { url?: string; existed?: boolean; direct?: boolean };
          if (target.existed) { existed++; continue; }
          if (target.url) {
            const put = await fetch(target.url, { method: 'PUT', headers: { 'content-type': type, 'x-upsert': 'false' }, body: new Blob([bytes], { type }) });
            if (!put.ok) { bad.push(`${a.key}: envio recusado (${put.status})`); continue; }
          } else {
            const form = new FormData(); form.append('key', a.key); form.append('file', new File([bytes], a.key.split('/').pop() || 'anexo', { type }));
            const r = await contractFetch(API, { method: 'POST', body: form }); if (!r.ok) { bad.push(`${a.key}: envio recusado (${r.status})`); continue; }
          }
          uploaded.push(a.key); sent++;
        }
        if (uploaded.length) { await call({ action: 'files-uploaded', batchId: batch, keys: uploaded.splice(0) }); }
      }
      say(`Anexos: ${sent} enviados, ${existed} já existiam${bad.length ? `, ${bad.length} com problema` : ''}.`);
      bad.forEach(b => say('⚠ ' + b));
      const final = await call({ action: 'check-files', files: list.slice(0, 200).map(a => ({ key: a.key, bytes: a.bytes })) }) as { files: { ok: boolean }[] };
      let ok = final.files.filter(f => f.ok).length;
      for (let i = 200; i < list.length; i += 200) { const more = await call({ action: 'check-files', files: list.slice(i, i + 200).map(a => ({ key: a.key, bytes: a.bytes })) }) as { files: { ok: boolean }[] }; ok += more.files.filter(f => f.ok).length; }
      say(`Conferência no armazenamento: ${ok} de ${list.length} anexos presentes com o tamanho esperado.`);
      if (pkg.previous.length) {
        const prev = await call({ action: 'check-files', files: pkg.previous.map(a => ({ key: a.key, bytes: a.bytes })) }) as { files: { key: string; ok: boolean }[] };
        prev.files.forEach(f => say(`Dependência da base anterior ${f.key}: ${f.ok ? 'presente' : 'NÃO encontrada'}.`));
      }
      void loadHistory();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); setProgress(''); }
  }

  async function undo(id: string) {
    if (!confirm('Desfazer este lote? Os registros que ele criou são apagados, os alterados voltam ao estado anterior, os contadores são restaurados e os anexos enviados por ele são removidos.')) return;
    setBusy(true); setError('');
    try { const r = await call({ action: 'rollback', batchId: id }) as { files: number }; say(`Lote ${id.slice(0, 8)} desfeito (${r.files} anexo(s) removido(s)).`); if (batch === id) setBatch(''); void loadHistory(); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const totals = sim ? Object.values(sim.summary).reduce((t, c) => ({ insert: t.insert + c.insert, update: t.update + c.update, same: t.same + c.same, conflict: t.conflict + c.conflict }), { insert: 0, update: 0, same: 0, conflict: 0 }) : null;
  return <main className="management-admin">
    <span className="schedule-eyebrow">GESTÃO DA QUALIDADE / IMPORTAÇÃO</span>
    <h1>Importação de dados</h1>
    <p>Rotina privada para trazer ao QIST os registros e anexos exportados do sistema anterior. Os arquivos são lidos neste navegador e enviados só para o banco e o armazenamento privados. Primeiro simule; depois aplique; se algo sair errado, desfaça o lote.</p>
    <section className="management-form" style={{ display: 'grid', gap: 14 }}>
      <label>1. Pacote de Dados (.zip com tabelas/ e anexos.json)<input type="file" accept=".zip" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void readDados(f); }} /></label>
      <label>2. Pacote de Anexos (.zip)<input type="file" accept=".zip" disabled={busy} onChange={e => setAnexosZip(e.target.files?.[0] || null)} /></label>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <button type="button" className="sgq-button secondary" disabled={!pkg || busy} onClick={() => void simulate()}>Simular</button>
        <button type="button" className="sgq-button" disabled={!sim || busy || !!batch || sim.errors.length > 0} onClick={() => void applyImport()}>Aplicar registros</button>
        <button type="button" className="sgq-button" disabled={!batch || !anexosZip || busy} onClick={() => void uploadAnexos()}>Enviar e conferir anexos</button>
      </div>
      {progress && <p role="status">{progress}</p>}
    </section>
    {error && <p className="management-error" role="alert">{error}</p>}
    {pkg && pkg.pending.length > 0 && <p className="management-notice">Pendências do pacote não serão importadas: {pkg.pending.map(p => p.split('/').pop()).join(', ')}.{pkg.reservations.length ? ` Reserva(s) mantida(s) bloqueada(s): ${pkg.reservations.map(r => r.label).join(', ')}.` : ''}</p>}
    {sim && totals && <section className="management-list" style={{ marginBottom: 20 }}>
      <h2>Simulação</h2>
      <p>{totals.insert} novos · {totals.update} atualizações · {totals.same} idênticos (ignorados) · {totals.conflict} para revisão</p>
      {sim.errors.map(e => <p key={e} className="management-error">{e}</p>)}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}><thead><tr><th align="left">Tabela</th><th>Novos</th><th>Atualizar</th><th>Idênticos</th><th>Revisão</th></tr></thead>
        <tbody>{Object.entries(sim.summary).map(([t, c]) => <tr key={t} style={{ borderTop: '1px solid #eaf3ff' }}><td>{t}</td><td align="center">{c.insert}</td><td align="center">{c.update}</td><td align="center">{c.same}</td><td align="center">{c.conflict}</td></tr>)}</tbody></table>
      {sim.items.some(i => i.action === 'conflict') && <><h3>Separados para revisão</h3><ul>{sim.items.filter(i => i.action === 'conflict').map(i => <li key={i.table + i.id}><strong>{i.label}</strong> — {i.reason}</li>)}</ul></>}
    </section>}
    {log.length > 0 && <section className="management-list" style={{ marginBottom: 20 }}><h2>Registro desta sessão</h2><ul style={{ fontSize: 13, lineHeight: 1.6 }}>{log.map((l, i) => <li key={i}>{l}</li>)}</ul></section>}
    <section className="management-list"><h2>Lotes importados</h2>
      {history.length === 0 ? <p className="management-empty">Nenhum lote ainda.</p> : history.map(b => <div key={b.id} className="management-person"><div><strong>{b.source || 'Lote'} · {new Date(b.created_at).toLocaleString('pt-BR')}</strong><span>{b.status === 'desfeita' ? `Desfeito em ${new Date(b.reverted_at || '').toLocaleString('pt-BR')}` : `Aplicado por ${b.created_by}`} · {Array.isArray(b.summary.conflicts) ? `${(b.summary.conflicts as unknown[]).length} para revisão` : ''}</span></div>{b.status === 'aplicada' && <button type="button" disabled={busy} onClick={() => void undo(b.id)}>Desfazer lote</button>}</div>)}
    </section>
  </main>;
}
