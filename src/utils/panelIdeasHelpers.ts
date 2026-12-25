/**
 * ============================================================================
 * ARCHIVO: src/utils/panelIdeasHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-02 (Fase 2 — Pestañas Duales Notas | Ideas)
 * DESCRIPCIÓN: Helpers puros (0 `any`) para extracción de #hashtags,
 *              contadores por estado, código correlativo y filtrado en vivo.
 * ============================================================================
 */

import type { IdeaRecord } from '../types';

export type TabIdeasIntegrado = 'INBOX' | 'INCUBACION' | 'PROCESADAS';

export interface IdeaConversionPayload {
  id: string;
  enunciado: string;
  detalle?: string;
}

export interface ResultadoExtraccionHashtags {
  textoLimpio: string;
  etiquetas: string[];
}

export interface ContadoresPanelIdeas {
  inbox: number;
  incubacion: number;
  procesadas: number;
}

const HASHTAG_REGEX = /(?:^|\s)#([a-zA-Z0-9áéíóúÁÉÍÓÚñÑüÜ_-]{1,32})/g;

/**
 * Extrae #hashtags de un texto de captura rápida, normalizándolos en minúsculas
 * y sin duplicados, y devuelve el enunciado limpio.
 */
export function extraerHashtagsDeTexto(texto: string): ResultadoExtraccionHashtags {
  const original = (texto || '').trim();
  if (!original) {
    return { textoLimpio: '', etiquetas: [] };
  }

  const setTags = new Set<string>();
  let match: RegExpExecArray | null = HASHTAG_REGEX.exec(original);
  while (match !== null) {
    const tag = (match[1] || '').trim().toLowerCase();
    if (tag) {
      setTags.add(tag);
    }
    match = HASHTAG_REGEX.exec(original);
  }
  HASHTAG_REGEX.lastIndex = 0;

  const textoSinTags = original
    .replace(HASHTAG_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    textoLimpio: textoSinTags || original,
    etiquetas: Array.from(setTags)
  };
}

/**
 * Genera el código correlativo canónico de Ideas: IDE-YYMMDD-XXXX.
 */
export function generarCodigoIdeaCorrelativo(fecha: Date = new Date()): string {
  const yy = String(fecha.getFullYear()).slice(-2);
  const mm = String(fecha.getMonth() + 1).padStart(2, '0');
  const dd = String(fecha.getDate()).padStart(2, '0');
  const sufijo = Math.random().toString(36).substring(2, 6).toUpperCase().padEnd(4, 'X');
  return `IDE-${yy}${mm}${dd}-${sufijo}`;
}

export function esIdeaProcesada(estado?: string): boolean {
  const upper = (estado || '').toUpperCase();
  return upper === 'CONVERTIDA' || upper === 'DESCARTADA' || upper === 'ARCHIVADA';
}

export function esIdeaIncubacion(estado?: string | null): boolean {
  const upper = (estado || '').trim().toUpperCase();
  return upper === 'INCUBACION' || upper === 'INCUBANDO';
}

export function esIdeaInbox(estado?: string): boolean {
  const upper = (estado || '').toUpperCase();
  return upper === '' || upper === 'CAPTURA' || upper === 'REVISADA';
}

/**
 * Calcula contadores por pestaña del gestor integrado de Ideas.
 */
export function clasificarContadoresIdeas(ideas: IdeaRecord[]): ContadoresPanelIdeas {
  let inbox = 0;
  let incubacion = 0;
  let procesadas = 0;

  for (const idea of ideas) {
    if (esIdeaProcesada(idea.estado)) {
      procesadas += 1;
    } else if (esIdeaIncubacion(idea.estado)) {
      incubacion += 1;
    } else {
      inbox += 1;
    }
  }

  return { inbox, incubacion, procesadas };
}

/**
 * Filtra y ordena ideas por pestaña (`INBOX` | `INCUBACION` | `PROCESADAS`)
 * y texto de búsqueda (enunciado, contexto, código o #etiqueta).
 */
export function filtrarIdeasPanel(
  ideas: IdeaRecord[],
  tab: TabIdeasIntegrado,
  busqueda: string
): IdeaRecord[] {
  const qRaw = (busqueda || '').trim().toLowerCase();
  const qSinHash = qRaw.replace(/^#+/, '');

  return ideas
    .filter((idea) => {
      if (tab === 'INBOX' && !esIdeaInbox(idea.estado)) return false;
      if (tab === 'INCUBACION' && !esIdeaIncubacion(idea.estado)) return false;
      if (tab === 'PROCESADAS' && !esIdeaProcesada(idea.estado)) return false;

      if (!qRaw) return true;

      const enEnunciado = (idea.enunciado_idea || '').toLowerCase().includes(qRaw);
      const enDetalle = (idea.detalle_contexto || '').toLowerCase().includes(qRaw);
      const enCodigo = (idea.codigo_legado || '').toLowerCase().includes(qRaw);
      const enTags =
        Array.isArray(idea.etiquetas) &&
        idea.etiquetas.some((tag) => {
          const t = String(tag).toLowerCase();
          return t.includes(qSinHash) || `#${t}`.includes(qRaw);
        });

      return enEnunciado || enDetalle || enCodigo || enTags;
    })
    .sort((a, b) => {
      const fa = a.updated_at || a.fecha_captura || '';
      const fb = b.updated_at || b.fecha_captura || '';
      return fb.localeCompare(fa);
    });
}
