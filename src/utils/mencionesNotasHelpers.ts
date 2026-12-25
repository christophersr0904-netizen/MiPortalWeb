/**
 * ============================================================================
 * ARCHIVO: src/utils/mencionesNotasHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-05 (Fase 5 — Menciones @, Backlinks y Parsers IA)
 * DESCRIPCIÓN: Motor puro (0 `any`, 0 emojis) para detección de menciones @ en
 *              cursor, inferencia de entidad, backlinks Nota ↔ Nota y parsers
 *              estrictos de respuestas IA de Notas e Ideas.
 * ============================================================================
 */

import type { NotaRecord, TipoEntidadVinculable, VinculoEntidad } from '../types';

export const REGEX_MENCION_ENTIDAD =
  /@(?:PROY|PRO|TAR|HIT|WP|ACT|MET|GAS|ING|IDE|NOT)-[A-Za-z0-9_-]+/g;

export interface QueryMencionCursor {
  activo: boolean;
  query: string;
  startIndex: number;
}

export interface TareaExtraidaIA {
  titulo: string;
  prioridad: 'P1' | 'P2' | 'P3' | 'P4';
  fecha_sugerida?: string;
}

export interface ClasificacionIdeaIA {
  destino: 'TAREA' | 'PROYECTO' | 'HABITO' | 'NOTA';
  titulo_sugerido: string;
  motivo: string;
}

/**
 * Detecta si el cursor está escribiendo una mención `@query` tras inicio de línea
 * o espacio en blanco. Ignora correos electrónicos como `user@mail.com`.
 */
export function detectarQueryMencionEnCursor(
  texto: string,
  cursorPos: number
): QueryMencionCursor {
  const textoSeguro = texto || '';
  const safePos = Math.max(0, Math.min(cursorPos, textoSeguro.length));
  const charDespues = safePos < textoSeguro.length ? textoSeguro[safePos] : '';

  // Evitar corromper tokens existentes al editar en medio de @PRO|Y-001
  if (charDespues && !/^[\s)\],.:;!?]$/.test(charDespues)) {
    return { activo: false, query: '', startIndex: -1 };
  }

  const antes = textoSeguro.slice(0, safePos);

  const match = /(?:^|[\s(["',:])@([A-Za-z0-9áéíóúÁÉÍÓÚñÑüÜ_-]{0,32})$/.exec(antes);
  if (!match) {
    return { activo: false, query: '', startIndex: -1 };
  }

  const query = match[1] || '';
  const startIndex = safePos - query.length - 1; // índice exacto del '@'
  return {
    activo: true,
    query,
    startIndex
  };
}

/**
 * Infiere el `TipoEntidadVinculable` canónico a partir de un código (con o sin `@`).
 */
export function inferirTipoEntidadDesdeCodigo(codigo: string): TipoEntidadVinculable {
  const limpio = (codigo || '').trim().replace(/^@+/, '').toUpperCase();
  if (limpio.startsWith('PROY-') || limpio.startsWith('PRO-')) return 'PROYECTO';
  if (limpio.startsWith('TAR-')) return 'TAREA';
  if (limpio.startsWith('HIT-') || limpio.startsWith('WP-')) return 'HITO';
  if (limpio.startsWith('ACT-')) return 'HABITO';
  if (limpio.startsWith('MET-')) return 'META';
  if (limpio.startsWith('GAS-')) return 'GASTO';
  if (limpio.startsWith('ING-')) return 'INGRESO';
  if (limpio.startsWith('IDE-')) return 'IDEA';
  if (limpio.startsWith('NOT-')) return 'NOTA';
  return 'PROYECTO';
}

/**
 * Extrae los códigos únicos mencionados en un texto Markdown (sin duplicados, preservando orden).
 */
export function extraerMencionesUnicasDeTexto(texto: string): string[] {
  if (!texto) return [];
  const regexLocal = new RegExp(REGEX_MENCION_ENTIDAD.source, 'g');
  const matches = texto.match(regexLocal);
  if (!matches) return [];
  const unicos = new Set<string>();
  for (const m of matches) {
    unicos.add(m.replace(/^@+/, '').toUpperCase());
  }
  return Array.from(unicos);
}

/**
 * Fusiona un vínculo de entidad en la lista sin duplicar por código (case-insensitive).
 */
export function fusionarEnlaceSinDuplicados(
  enlaces: readonly VinculoEntidad[],
  nuevo: VinculoEntidad
): VinculoEntidad[] {
  const codigoNorm = (nuevo.codigo || '').trim().toUpperCase();
  if (!codigoNorm) return [...enlaces];
  const yaExiste = enlaces.some(
    (e) => (e.codigo || '').trim().toUpperCase() === codigoNorm
  );
  if (yaExiste) return [...enlaces];
  return [
    ...enlaces,
    {
      tipo: nuevo.tipo,
      codigo: nuevo.codigo.trim(),
      titulo: (nuevo.titulo || nuevo.codigo).trim(),
      id_entidad: nuevo.id_entidad
    }
  ];
}

/**
 * Calcula los backlinks de una nota: otras notas (distintas de `codigoNotaActual`)
 * que la referencian explícitamente en `enlaces_entidades_json` o vía `@NOT-...` en su Markdown.
 */
export function calcularBacklinksDeNota(
  codigoNotaActual: string,
  todasLasNotas: readonly NotaRecord[]
): NotaRecord[] {
  const target = (codigoNotaActual || '').trim().toUpperCase();
  if (!target) return [];

  return todasLasNotas.filter((otra) => {
    const codOtra = (otra.codigo_legado || '').trim().toUpperCase();
    if (!codOtra || codOtra === target) return false;

    const enEnlaces =
      Array.isArray(otra.enlaces_entidades_json) &&
      otra.enlaces_entidades_json.some(
        (e) => (e.codigo || '').trim().toUpperCase() === target
      );
    if (enEnlaces) return true;

    const menciones = extraerMencionesUnicasDeTexto(otra.contenido_markdown || '');
    return menciones.includes(target);
  });
}

function extraerBloqueJsonLimpio(rawText: string): string | null {
  const texto = (rawText || '').trim();
  if (!texto) return null;

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(texto);
  if (fenceMatch?.[1]) {
    return fenceMatch[1].trim();
  }

  const idxObj = texto.indexOf('{');
  const idxArr = texto.indexOf('[');
  let start = -1;
  let endChar = '}';

  if (idxArr !== -1 && (idxObj === -1 || idxArr < idxObj)) {
    start = idxArr;
    endChar = ']';
  } else if (idxObj !== -1) {
    start = idxObj;
    endChar = '}';
  }

  if (start === -1) return null;
  const end = texto.lastIndexOf(endChar);
  if (end <= start) return null;
  return texto.slice(start, end + 1).trim();
}

/**
 * Parsea la respuesta IA de `nota_a_checklist` a un arreglo limpio de ítems string.
 */
export function parsearChecklistDesdeIA(rawText: string): string[] {
  const bloque = extraerBloqueJsonLimpio(rawText);
  if (!bloque) return [];

  try {
    const parsed: unknown = JSON.parse(bloque);
    const lista: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).items)
      ? ((parsed as Record<string, unknown>).items as unknown[])
      : [];

    const resultado: string[] = [];
    const vistos = new Set<string>();
    for (const item of lista) {
      const texto =
        typeof item === 'string'
          ? item.trim()
          : item && typeof item === 'object' && typeof (item as Record<string, unknown>).texto === 'string'
          ? String((item as Record<string, unknown>).texto).trim()
          : '';
      if (texto && !vistos.has(texto.toLowerCase())) {
        vistos.add(texto.toLowerCase());
        resultado.push(texto);
      }
    }
    return resultado;
  } catch {
    return [];
  }
}

/**
 * Parsea la respuesta IA de `extraer_tareas_nota` a tareas tipadas con prioridad P1..P4.
 */
export function parsearTareasDesdeIA(rawText: string): TareaExtraidaIA[] {
  const bloque = extraerBloqueJsonLimpio(rawText);
  if (!bloque) return [];

  try {
    const parsed: unknown = JSON.parse(bloque);
    const lista: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).tareas)
      ? ((parsed as Record<string, unknown>).tareas as unknown[])
      : [];

    const resultado: TareaExtraidaIA[] = [];
    for (const item of lista) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const titulo =
        typeof obj.titulo === 'string'
          ? obj.titulo.trim()
          : typeof obj.nombre === 'string'
          ? obj.nombre.trim()
          : '';
      if (!titulo) continue;

      const prioRaw = String(obj.prioridad || 'P2').toUpperCase();
      let prioridad: 'P1' | 'P2' | 'P3' | 'P4' = 'P2';
      if (prioRaw.includes('P1') || prioRaw.includes('ALTA')) prioridad = 'P1';
      else if (prioRaw.includes('P3')) prioridad = 'P3';
      else if (prioRaw.includes('P4') || prioRaw.includes('BAJA')) prioridad = 'P4';

      const fechaRaw = typeof obj.fecha_sugerida === 'string' ? obj.fecha_sugerida.trim() : '';
      const fecha_sugerida = /^\d{4}-\d{2}-\d{2}$/.test(fechaRaw) ? fechaRaw : undefined;

      resultado.push({
        titulo,
        prioridad,
        ...(fecha_sugerida ? { fecha_sugerida } : {})
      });
    }
    return resultado;
  } catch {
    return [];
  }
}

/**
 * Parsea la respuesta IA de `clasificar_idea` a una sugerencia tipada.
 */
export function parsearClasificacionIdeaIA(rawText: string): ClasificacionIdeaIA | null {
  const bloque = extraerBloqueJsonLimpio(rawText);
  if (!bloque) return null;

  try {
    const parsed: unknown = JSON.parse(bloque);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;

    const destRaw = String(obj.destino || '').trim().toUpperCase();
    const destino =
      destRaw === 'TAREA' || destRaw === 'PROYECTO' || destRaw === 'HABITO' || destRaw === 'NOTA'
        ? destRaw
        : null;
    if (!destino) return null;

    const titulo_sugerido =
      typeof obj.titulo_sugerido === 'string' && obj.titulo_sugerido.trim()
        ? obj.titulo_sugerido.trim()
        : '';
    const motivo =
      typeof obj.motivo === 'string' && obj.motivo.trim()
        ? obj.motivo.trim()
        : 'Clasificación sugerida por IA.';

    return { destino, titulo_sugerido, motivo };
  } catch {
    return null;
  }
}

export type DestinoNavegacionEntidad =
  | 'NOTA'
  | 'IDEA'
  | 'HITO'
  | 'PROYECTO'
  | 'TAREA'
  | 'HABITO'
  | 'META'
  | 'EVENTO_GCAL'
  | 'FINANZAS';

/**
 * Resuelve de forma determinista el destino de navegación para el bus global
 * `pmo:abrir-entidad` combinando `tipo` y prefijo de `codigo`.
 */
export function resolverDestinoNavegacionEntidad(vinculo: {
  tipo?: string;
  codigo: string;
}): DestinoNavegacionEntidad {
  const t = (vinculo.tipo || '').trim().toUpperCase();
  const cod = (vinculo.codigo || '').trim().replace(/^@+/, '').toUpperCase();

  if (t === 'NOTA' || cod.startsWith('NOT-')) return 'NOTA';
  if (t === 'IDEA' || cod.startsWith('IDE-')) return 'IDEA';
  if (t === 'HITO' || cod.startsWith('HIT-') || cod.startsWith('WP-')) return 'HITO';
  if (t === 'EVENTO_GCAL' || cod.startsWith('GCAL:')) return 'EVENTO_GCAL';
  if (t === 'META' || cod.startsWith('MET-')) return 'META';
  if (t === 'TAREA' || cod.startsWith('TAR-')) return 'TAREA';
  if (t === 'HABITO' || t === 'ACTIVIDAD' || cod.startsWith('ACT-')) return 'HABITO';
  if (
    t === 'GASTO' ||
    t === 'INGRESO' ||
    t === 'CUOTA' ||
    t === 'FINANZAS' ||
    cod.startsWith('GAS-') ||
    cod.startsWith('ING-') ||
    cod.startsWith('CUO-')
  ) {
    return 'FINANZAS';
  }
  return 'PROYECTO';
}
