/**
 * ============================================================================
 * ARCHIVO: src/utils/notasPlantillasHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-03 (Fase 3 — Plantillas 1-Toque y Dictado en Cursor)
 * DESCRIPCIÓN: Catálogo de 5 plantillas base, persistencia de plantillas
 *              personalizadas en `configuracion_usuario` y helper puro de
 *              inserción de dictado en la posición exacta del cursor (0 `any`).
 * ============================================================================
 */

import { obtenerConfiguracion, guardarConfiguracion } from '../db/db';
import { syncManager } from '../services/syncManager';
import { generateSafeUUID } from './uuidGenerator';

export const PLANTILLAS_CUSTOM_CONFIG_KEY = 'pmo_notas_plantillas_custom';

export interface PlantillaNota {
  id: string;
  nombre: string;
  tituloSugerido: string;
  contenidoMarkdown: string;
  checklistItems: string[];
  esCustom?: boolean;
}

export const PLANTILLAS_NOTAS_BASE: readonly PlantillaNota[] = [
  {
    id: 'tpl-checklist-compras',
    nombre: 'Checklist / Compras',
    tituloSugerido: 'Lista de compras',
    contenidoMarkdown: '',
    checklistItems: ['Artículo 1', 'Artículo 2', 'Artículo 3']
  },
  {
    id: 'tpl-minuta-reunion',
    nombre: 'Minuta de Reunión',
    tituloSugerido: 'Minuta de reunión',
    contenidoMarkdown:
      '## Asistentes\n- \n\n## Acuerdos\n- \n\n## Próximos pasos\n- ',
    checklistItems: ['Enviar resumen a participantes', 'Confirmar fecha de seguimiento']
  },
  {
    id: 'tpl-idea-brainstorm',
    nombre: 'Idea / Brainstorm',
    tituloSugerido: 'Exploración de idea',
    contenidoMarkdown:
      '## Contexto\n\n## Hipótesis\n\n## Siguiente experimento\n- ',
    checklistItems: []
  },
  {
    id: 'tpl-diario-reflexion',
    nombre: 'Diario / Reflexión',
    tituloSugerido: 'Reflexión del día',
    contenidoMarkdown:
      '## Logros del día\n- \n\n## Aprendizaje\n- \n\n## Prioridad de mañana\n- ',
    checklistItems: []
  },
  {
    id: 'tpl-resumen-lectura',
    nombre: 'Resumen de Lectura',
    tituloSugerido: 'Resumen de lectura',
    contenidoMarkdown:
      '## Fuente / Autor\n\n## Ideas clave\n- \n\n## Acciones aplicables\n- ',
    checklistItems: []
  }
];

/**
 * Normaliza un arreglo arbitrario proveniente de Dexie/Supabase a `PlantillaNota[]`.
 */
export function normalizarPlantillasCustom(raw: unknown): PlantillaNota[] {
  if (!Array.isArray(raw)) return [];
  const resultado: PlantillaNota[] = [];

  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const nombre = typeof obj.nombre === 'string' ? obj.nombre.trim() : '';
    if (!nombre) continue;

    const id =
      typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : `tpl-custom-${resultado.length + 1}`;
    const tituloSugerido =
      typeof obj.tituloSugerido === 'string' ? obj.tituloSugerido.trim() : nombre;
    const contenidoMarkdown =
      typeof obj.contenidoMarkdown === 'string' ? obj.contenidoMarkdown : '';
    const checklistItems = Array.isArray(obj.checklistItems)
      ? obj.checklistItems
          .map((c) => (typeof c === 'string' ? c.trim() : ''))
          .filter(Boolean)
      : [];

    resultado.push({
      id,
      nombre,
      tituloSugerido,
      contenidoMarkdown,
      checklistItems,
      esCustom: true
    });
  }

  return resultado;
}

export async function cargarPlantillasPersonalizadas(): Promise<PlantillaNota[]> {
  try {
    const raw = await obtenerConfiguracion<unknown>(PLANTILLAS_CUSTOM_CONFIG_KEY, []);
    return normalizarPlantillasCustom(raw);
  } catch {
    return [];
  }
}

export async function guardarPlantillaPersonalizada(
  plantilla: Omit<PlantillaNota, 'id' | 'esCustom'>
): Promise<PlantillaNota[]> {
  const nombreLimpio = plantilla.nombre.trim();
  if (!nombreLimpio) {
    return cargarPlantillasPersonalizadas();
  }

  const actuales = await cargarPlantillasPersonalizadas();
  const nueva: PlantillaNota = {
    id: `tpl-custom-${generateSafeUUID().slice(0, 8)}`,
    nombre: nombreLimpio,
    tituloSugerido: plantilla.tituloSugerido.trim() || nombreLimpio,
    contenidoMarkdown: plantilla.contenidoMarkdown,
    checklistItems: plantilla.checklistItems.map((s) => s.trim()).filter(Boolean),
    esCustom: true
  };

  const actualizadas = [
    ...actuales.filter((p) => p.nombre.toLowerCase() !== nombreLimpio.toLowerCase()),
    nueva
  ];

  await guardarConfiguracion(PLANTILLAS_CUSTOM_CONFIG_KEY, actualizadas);
  void syncManager.syncPendingRecords().catch(() => {});
  return actualizadas;
}

/**
 * Inserta o actualiza texto dictado en la posición `[inicio, fin]` del contenido base
 * preservando estrictamente prefijo y sufijo sin sobrescribir el contenido previo.
 */
export function insertarDictadoEnPosicionCursor(
  textoBase: string,
  inicio: number,
  fin: number,
  transcripcion: string
): string {
  const base = textoBase || '';
  const dictado = (transcripcion || '').trim();
  if (!dictado) return base;

  const safeStart = Math.max(0, Math.min(inicio, base.length));
  const safeEnd = Math.max(safeStart, Math.min(fin, base.length));

  const prefijo = base.slice(0, safeStart);
  const sufijo = base.slice(safeEnd);

  const necesitaEspacioAntes =
    prefijo.length > 0 && !/\s$/.test(prefijo);
  const necesitaEspacioDespues =
    sufijo.length > 0 && !/^\s/.test(sufijo);

  return `${prefijo}${necesitaEspacioAntes ? ' ' : ''}${dictado}${necesitaEspacioDespues ? ' ' : ''}${sufijo}`;
}
