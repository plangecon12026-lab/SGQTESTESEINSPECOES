import { managementIdentity, ownerApiGuard, validOrigin } from '../../../management-auth';
import { env } from '../../../../db/platform';
import { plan, apply, addFiles, rollback, batches, type Reservation } from '../../../../db/qist-import';

// Rotina privada de importação incremental (somente o responsável). Os dados chegam do navegador dele;
// nada do pacote é gravado no repositório ou publicado.
export const maxDuration = 60;
const json = (v: unknown, status = 200) => Response.json(v, { status, headers: { 'Cache-Control': 'no-store' } });
const KEY = /^(contracts\/[a-z][a-z0-9_]{0,48}\/)?(sgq-photos|rnc-import|reports)\/[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const MIME: Record<string, string> = { pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls: 'application/vnd.ms-excel', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const validKey = (k: unknown): k is string => typeof k === 'string' && k.length <= 300 && KEY.test(k) && !k.includes('..');

export async function GET() {
  const denied = await ownerApiGuard(); if (denied) return denied;
  return json({ batches: (await batches()).map(b => ({ ...b, summary: JSON.parse(String(b.summary)) })) });
}

export async function POST(request: Request) {
  const denied = await ownerApiGuard(); if (denied) return denied;
  const type = request.headers.get('content-type') || '';
  const sameOrigin = request.headers.get('origin') === new URL(request.url).origin;
  if (type.startsWith('multipart/form-data') ? !sameOrigin : !validOrigin(request)) return json({ error: 'Requisição inválida.' }, 403);
  const user = await managementIdentity();
  try {
    if (type.startsWith('multipart/form-data')) {
      // Envio de um anexo pelo próprio servidor (arquivos pequenos ou ambiente local).
      const form = await request.formData(), key = form.get('key'), file = form.get('file');
      if (!validKey(key) || !(file instanceof File) || file.size === 0 || file.size > (process.env.STORAGE_LOCAL_DIR ? 50 : 4) * 1024 * 1024) return json({ error: 'Anexo inválido.' }, 400);
      if (await env.BUCKET.stat(key)) return json({ ok: true, existed: true });
      const ext = key.split('.').pop()?.toLowerCase() || '';
      await env.BUCKET.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: MIME[ext] || file.type || 'application/octet-stream' } });
      return json({ ok: true, existed: false });
    }
    const body = await request.json() as { action?: string; tables?: Record<string, Record<string, unknown>[]>; source?: string; reservations?: Reservation[]; files?: { key: string; bytes: number }[]; keys?: string[]; batchId?: string; key?: string };
    if (body.action === 'simulate' || body.action === 'apply') {
      if (!body.tables || typeof body.tables !== 'object') return json({ error: 'Envie as tabelas do pacote.' }, 400);
      if (body.action === 'simulate') {
        const r = await plan(body.tables);
        return json({ summary: r.summary, errors: r.errors, items: r.items.filter(i => i.action !== 'same').map(i => ({ table: i.table, id: i.id, action: i.action, label: i.label, reason: i.reason })) });
      }
      const r = await apply(body.tables, { by: user?.email || 'responsável', source: String(body.source || '').slice(0, 200), reservations: body.reservations });
      return json({ batchId: r.id, summary: r.result.summary, inserted: r.undo.inserted.length, updated: r.undo.updated.length, counters: r.undo.counters.length });
    }
    if (body.action === 'check-files') {
      const files = (body.files || []).slice(0, 200);
      if (!files.every(f => validKey(f.key))) return json({ error: 'Chave de anexo inválida.' }, 400);
      const result = await Promise.all(files.map(async f => { const s = await env.BUCKET.stat(f.key); return { key: f.key, exists: !!s, size: s?.size ?? null, ok: !!s && (s.size === f.bytes || s.size < 0) }; }));
      return json({ files: result });
    }
    if (body.action === 'upload-url') {
      if (!validKey(body.key)) return json({ error: 'Chave de anexo inválida.' }, 400);
      if (await env.BUCKET.stat(body.key)) return json({ existed: true });
      const signed = await env.BUCKET.signedUpload(body.key);
      return json(signed ? { url: signed.url } : { direct: true });
    }
    if (body.action === 'files-uploaded') {
      if (!body.batchId || !(body.keys || []).every(validKey)) return json({ error: 'Lote ou anexos inválidos.' }, 400);
      return json({ files: await addFiles(body.batchId, body.keys || []) });
    }
    if (body.action === 'rollback') {
      if (!body.batchId) return json({ error: 'Informe o lote.' }, 400);
      const files = await rollback(body.batchId);
      for (let i = 0; i < files.length; i += 100) await env.BUCKET.delete(files.slice(i, i + 100)).catch(e => console.error('rollback-files', e));
      return json({ ok: true, files: files.length });
    }
    return json({ error: 'Ação inválida.' }, 400);
  } catch (error) {
    console.error('importacao', error);
    return json({ error: error instanceof Error ? error.message : 'Falha na importação.' }, 500);
  }
}
