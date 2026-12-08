import type { ReportData } from './report-types';

// Older IndexedDB drafts may predate fields or contain numeric revisions.
// Preserve entered values and File objects; only normalize textual fields.
export function normalizeEngineeringReport(input: ReportData, defaults: ReportData): ReportData {
  const text = (value: unknown) => value == null ? '' : String(value);
  const fields = (value: Record<string, unknown> | undefined, template: object) =>
    Object.fromEntries(Object.keys(template).map(key => [key, text(value?.[key])]));
  const source = input || defaults;
  return {
    ...source,
    cabecalho: fields(source.cabecalho, defaults.cabecalho),
    identificacao: fields(source.identificacao, defaults.identificacao),
    objetivo: text(source.objetivo), escopo: text(source.escopo),
    analiseTecnica: text(source.analiseTecnica), conclusao: text(source.conclusao),
    revisoes: (source.revisoes || []).map(row => fields(row, defaults.revisoes[0])),
    situacoes: (source.situacoes || []).map(row => ({
      ...fields(row, defaults.situacoes[0]),
      fotos: (row.fotos || []).map(photo => ({...photo, legenda: text(photo.legenda)})),
    })),
  } as ReportData;
}
