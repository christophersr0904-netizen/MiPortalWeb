/**
 * ============================================================================
 * ARCHIVO: src/services/tareasService.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYNC-44-EXEC
 * DESCRIPCIÓN: Servicio de negocio centralizado para el ciclo de vida de Tareas,
 *              subtareas asociadas, omni-sincronización en tiempo real hacia
 *              Supabase y Google Calendar API v3 polimórfico.
 * ============================================================================
 */

import { db, registrarTombstone } from '../db/db';
import type { ActividadPersonal, IdeaRecord, SubtareaPaso, TareaRecord } from '../types';
import { syncManager } from './syncManager';
import {
  sincronizarTareaCalendar,
  type ResultadoCalendarSync
} from './calendarSyncService';
import { generarCodigoCorrelativoSeguro } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuidGenerator';
import { formatFechaIsoLocal } from '../utils/timeFormatters';

export interface OpcionesCrearTarea extends Partial<TareaRecord> {
  subtareas?: Array<{ descripcion_paso: string; completado?: boolean }>;
}

export interface ResultadoOperacionTarea {
  tarea: TareaRecord;
  calendarResult?: ResultadoCalendarSync;
}

/**
 * 1. CREAR TAREA
 * Persiste en Dexie con `sync_status = 'pending'`, vincula subtareas, sincroniza
 * con Google Calendar si está agendada y dispara `syncManager.syncPendingRecords()` instantáneamente.
 */
const MAX_HORAS_TAREA = 10000;
const MAX_COSTO_REAL_PEN = 100000000;

function clampFiniteNonNegative(val: unknown, fallback: number, max: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : fallback;
}

function formatearErrorLog(err: unknown): unknown {
  return import.meta.env.DEV ? err : err instanceof Error ? err.message : 'Error interno';
}

export async function crearTarea(
  datos: OpcionesCrearTarea
): Promise<ResultadoOperacionTarea> {
  const nowIso = new Date().toISOString();
  const esCompletadaInicial = String(datos.estado_tarea || '').includes('04_') || String(datos.estado_tarea || '').toLowerCase().includes('completad');
  const fechaCompletadoInicial = datos.fecha_completado || (esCompletadaInicial ? formatFechaIsoLocal(new Date()) : undefined);
  const codigoLegadoFinal =
    datos.codigo_legado || (await generarCodigoCorrelativoSeguro(db.tareas, 'TAR', 3));
  const idFinal = datos.id || generateSafeUUID();

  const tareaPayload: TareaRecord = {
    id: idFinal,
    user_id: datos.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegadoFinal,
    proyecto_codigo: datos.proyecto_codigo !== undefined ? datos.proyecto_codigo : '',
    hito_codigo: datos.hito_codigo || undefined,
    id_dependencia: datos.id_dependencia || undefined,
    nombre_tarea_actividad: (datos.nombre_tarea_actividad || 'Nueva Tarea').trim(),
    estado_tarea: datos.estado_tarea || '02_Por_Hacer',
    prioridad_eisenhower: datos.prioridad_eisenhower || '02_P2_Media',
    nivel_energia_requerido: datos.nivel_energia_requerido || 'Media_Operativa',
    horas_estimadas:
      datos.horas_estimadas === undefined || datos.horas_estimadas === null
        ? 1
        : clampFiniteNonNegative(datos.horas_estimadas, 1, MAX_HORAS_TAREA),
    horas_reales: clampFiniteNonNegative(datos.horas_reales, 0, MAX_HORAS_TAREA),
    fecha_programada: datos.fecha_programada || formatFechaIsoLocal(new Date()),
    fecha_completado: fechaCompletadoInicial,
    hora_inicio: datos.hora_inicio?.trim() || undefined,
    agendado_calendar: datos.agendado_calendar === 'No' ? 'No' : 'Sí',
    es_mav: Boolean(datos.es_mav),
    costo_real_pen: clampFiniteNonNegative(datos.costo_real_pen, 0, MAX_COSTO_REAL_PEN),
    responsable_ejecutor: datos.responsable_ejecutor?.trim() || 'Christopher',
    notas_impedimentos: datos.notas_impedimentos?.trim() || undefined,
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.tareas.add(tareaPayload);

  // Persistir subtareas asociadas si se proporcionaron
  if (datos.subtareas && datos.subtareas.length > 0) {
    let subIndex = await db.subtareas_pasos.count();
    for (let i = 0; i < datos.subtareas.length; i++) {
      const item = datos.subtareas[i];
      subIndex++;
      const subPayload: SubtareaPaso = {
        id: generateSafeUUID(),
        user_id: tareaPayload.user_id,
        codigo_legado: `SUB-${String(subIndex).padStart(3, '0')}`,
        id_padre_vinculado: codigoLegadoFinal,
        tipo_padre: 'TAREA',
        numero_paso: i + 1,
        descripcion_paso: item.descripcion_paso.trim(),
        completado: Boolean(item.completado),
        version: 1,
        updated_at: nowIso,
        sync_status: 'pending'
      };
      await db.subtareas_pasos.add(subPayload);
    }
  }

  // Sincronización polimórfica hacia Google Calendar API v3
  let calendarResult: ResultadoCalendarSync | undefined;
  if (tareaPayload.agendado_calendar === 'Sí') {
    calendarResult = await sincronizarTareaCalendar(tareaPayload, 'UPSERT').catch((err) => {
      console.warn('[tareasService] Error al sincronizar creación en Google Calendar:', formatearErrorLog(err));
      return undefined;
    });
  }

  // Disparo inmediato de Omni-Sincronización hacia Supabase Realtime
  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[tareasService] Error en syncManager.syncPendingRecords tras crear tarea:', formatearErrorLog(err));
  });

  return { tarea: tareaPayload, calendarResult };
}

const CAMPOS_SOLO_ESTADO_CIERRE = new Set<string>([
  'estado_tarea',
  'fecha_completado',
  'hora_completado',
  'sync_status',
  'updated_at',
  'version'
]);

type WhereClauseConAnyOf<T> = {
  anyOf?: (keys: string[]) => { toArray: () => Promise<T[]> };
  equals: (key: string) => { toArray: () => Promise<T[]> };
};

/**
 * 2. ACTUALIZAR TAREA
 * Persiste cambios en Dexie forzando `sync_status = 'pending'`, incrementa versión,
 * sincroniza Google Calendar solo si hay cambios de agenda/contenido (nunca al solo
 * marcar como completada) y dispara `syncPendingRecords()`.
 */
export async function actualizarTarea(
  tareaId: string,
  cambios: Partial<TareaRecord>,
  opciones?: { omitirSyncCalendar?: boolean }
): Promise<ResultadoOperacionTarea> {
  const tareaActual = await db.tareas.get(tareaId).catch(() => undefined);
  const nowIso = new Date().toISOString();
  const versionActual = Math.max(1, Number((tareaActual as (TareaRecord & { version?: number }) | undefined)?.version) || 1);

  const cambiosSanitizados: Partial<TareaRecord> = { ...cambios };
  if (cambios.horas_estimadas !== undefined) {
    cambiosSanitizados.horas_estimadas = clampFiniteNonNegative(
      cambios.horas_estimadas,
      clampFiniteNonNegative(tareaActual?.horas_estimadas, 1, MAX_HORAS_TAREA),
      MAX_HORAS_TAREA
    );
  }
  if (cambios.horas_reales !== undefined) {
    cambiosSanitizados.horas_reales = clampFiniteNonNegative(
      cambios.horas_reales,
      clampFiniteNonNegative(tareaActual?.horas_reales, 0, MAX_HORAS_TAREA),
      MAX_HORAS_TAREA
    );
  }
  if (cambios.costo_real_pen !== undefined) {
    cambiosSanitizados.costo_real_pen = clampFiniteNonNegative(
      cambios.costo_real_pen,
      clampFiniteNonNegative(tareaActual?.costo_real_pen, 0, MAX_COSTO_REAL_PEN),
      MAX_COSTO_REAL_PEN
    );
  }

  const updates: Partial<TareaRecord> & { version: number; sync_status: 'pending'; updated_at: string } = {
    ...cambiosSanitizados,
    version: versionActual + 1,
    sync_status: 'pending',
    updated_at: nowIso
  };

  // REQ-METRICS-EXECUTION-02 / REQ-CALENDARIO-09: Gestión automática de fecha_completado y hora_completado local
  if (cambios.estado_tarea !== undefined) {
    const st = String(cambios.estado_tarea).toLowerCase();
    const esComp = st.includes('04_') || st.includes('completad') || st === 'hecho' || st === 'terminado';
    if (esComp) {
      const ahoraLocal = new Date();
      if (!cambios.fecha_completado && !tareaActual?.fecha_completado) {
        updates.fecha_completado = formatFechaIsoLocal(ahoraLocal);
      }
      if (cambios.hora_completado === undefined && !tareaActual?.hora_completado) {
        updates.hora_completado = `${String(ahoraLocal.getHours()).padStart(2, '0')}:${String(
          ahoraLocal.getMinutes()
        ).padStart(2, '0')}`;
      }
    } else {
      if (cambios.fecha_completado === undefined) {
        updates.fecha_completado = '';
      }
      if (cambios.hora_completado === undefined) {
        updates.hora_completado = undefined;
      }
    }
  }

  await db.tareas.update(tareaId, updates as Partial<TareaRecord>);

  const tareaActualizada: TareaRecord = {
    ...(tareaActual || {}),
    ...updates
  } as TareaRecord;

  // REQ-FIX-CALENDARIO-GCAL-02: Omitir UPSERT en Google Calendar cuando solo cambia estado/cierre
  const clavesCambio = Object.keys(cambios).filter(
    (k) => (cambios as Record<string, unknown>)[k] !== undefined
  );
  const esSoloCambioEstadoOCierre =
    clavesCambio.length > 0 && clavesCambio.every((k) => CAMPOS_SOLO_ESTADO_CIERRE.has(k));

  // Sincronización polimórfica en Google Calendar (Actualizar o Eliminar si desmarcó Calendar)
  let calendarResult: ResultadoCalendarSync | undefined;
  if (
    !opciones?.omitirSyncCalendar &&
    !esSoloCambioEstadoOCierre &&
    (tareaActualizada.agendado_calendar === 'Sí' || Boolean(tareaActual?.id_evento_calendar))
  ) {
    calendarResult = await sincronizarTareaCalendar(tareaActualizada, 'UPSERT').catch((err) => {
      console.warn('[tareasService] Error al sincronizar actualización en Google Calendar:', formatearErrorLog(err));
      return undefined;
    });
  }

  // Disparo inmediato de Omni-Sincronización hacia Supabase Realtime
  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[tareasService] Error en syncManager.syncPendingRecords tras actualizar tarea:', formatearErrorLog(err));
  });

  return { tarea: tareaActualizada, calendarResult };
}

/**
 * 3. ELIMINAR TAREA
 * Registra tombstone, limpia subtareas, elimina de Google Calendar y propaga a la nube.
 */
export async function eliminarTarea(
  tareaId: string,
  codigoLegado?: string
): Promise<{ success: boolean; calendarResult?: ResultadoCalendarSync }> {
  const tareaActual = await db.tareas.get(tareaId).catch(() => undefined);
  const codLegado = codigoLegado || tareaActual?.codigo_legado;
  const padresRef = Array.from(new Set([codLegado, tareaId].filter(Boolean) as string[]));

  // Limpiar subtareas vinculadas (soporta búsqueda por código legado y por UUID)
  if (padresRef.length > 0 && db.subtareas_pasos && typeof db.subtareas_pasos.where === 'function') {
    try {
      const whereClause = db.subtareas_pasos.where('id_padre_vinculado') as unknown as WhereClauseConAnyOf<SubtareaPaso>;
      const subs = await (typeof whereClause.anyOf === 'function'
        ? whereClause.anyOf(padresRef)
        : whereClause.equals(codLegado || tareaId)
      )
        .toArray()
        .catch(() => []);
      for (const sub of subs) {
        await registrarTombstone('subtareas_pasos', sub.id);
        await db.subtareas_pasos.delete(sub.id).catch(() => {});
      }
    } catch (err) {
      console.warn('[tareasService] Error al limpiar subtareas vinculadas:', formatearErrorLog(err));
    }
  }

  // Desvincular gastos vinculados a la tarea (en paridad con Postgres ON DELETE SET NULL)
  if (padresRef.length > 0 && db.gastos && typeof db.gastos.where === 'function') {
    try {
      const whereClauseGasto = db.gastos.where('id_origen_vinculado') as unknown as WhereClauseConAnyOf<{ id: string; tipo_origen?: string }>;
      const gastosVinculados = await (typeof whereClauseGasto.anyOf === 'function'
        ? whereClauseGasto.anyOf(padresRef)
        : whereClauseGasto.equals(codLegado || tareaId)
      )
        .toArray()
        .catch(() => []);

      for (const gasto of gastosVinculados) {
        if (gasto.tipo_origen === 'TAREA' || gasto.tipo_origen === 'TAREA_PROYECTO') {
          await db.gastos.update(gasto.id, {
            id_origen_vinculado: undefined,
            id_tarea: undefined,
            tipo_origen: undefined,
            updated_at: new Date().toISOString(),
            sync_status: 'pending'
          });
        }
      }
    } catch (err) {
      console.warn('[tareasService] Error al desvincular gastos de tarea eliminada:', formatearErrorLog(err));
    }
  }

  // Limpiar vínculos multi-proyecto asociados a esta tarea (REQ-PORTAFOLIO-07)
  if (padresRef.length > 0 && db.tareas_proyectos_vinculos && typeof db.tareas_proyectos_vinculos.where === 'function') {
    try {
      const whereClauseVinc = db.tareas_proyectos_vinculos.where('tarea_id') as unknown as WhereClauseConAnyOf<{ id: string }>;
      const vinculos = await (typeof whereClauseVinc.anyOf === 'function'
        ? whereClauseVinc.anyOf(padresRef)
        : whereClauseVinc.equals(tareaId)
      )
        .toArray()
        .catch(() => []);
      for (const vinc of vinculos) {
        await registrarTombstone('tareas_proyectos_vinculos', vinc.id);
        await db.tareas_proyectos_vinculos.delete(vinc.id).catch(() => {});
      }
    } catch (err) {
      console.warn('[tareasService] Error al limpiar vínculos multi-proyecto de tarea eliminada:', formatearErrorLog(err));
    }
  }

  // Registrar tombstone / sync_deletions de la tarea principal
  await registrarTombstone('tareas', tareaId);

  await db.tareas.delete(tareaId);

  // Sincronización de eliminación en Google Calendar
  let calendarResult: ResultadoCalendarSync | undefined;
  if (
    tareaActual &&
    (tareaActual.agendado_calendar === 'Sí' || Boolean(tareaActual.id_evento_calendar))
  ) {
    calendarResult = await sincronizarTareaCalendar(tareaActual, 'DELETE').catch((err) => {
      console.warn('[tareasService] Error al sincronizar eliminación en Google Calendar:', formatearErrorLog(err));
      return undefined;
    });
  }

  // Disparo inmediato de Omni-Sincronización hacia Supabase Realtime
  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[tareasService] Error en syncManager.syncPendingRecords tras eliminar tarea:', formatearErrorLog(err));
  });

  return { success: true, calendarResult };
}

/**
 * Generador offline sin colisión en paridad con WidgetIdeasBubble (IDE-YYMMDD-XXXX).
 */
function generarCodigoIdeaOffline(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).substring(2, 6).toUpperCase().padEnd(4, 'X');
  return `IDE-${yy}${mm}${dd}-${rand}`;
}

/**
 * Archiva la tarea origen tras convertirla a otra entidad (sin tombstone para
 * conservar recuperabilidad en Bóveda) y limpia su evento de Google Calendar si existía.
 */
async function archivarTareaOrigenTrasConversion(
  tarea: TareaRecord,
  nowIso: string
): Promise<void> {
  const versionActual = Math.max(
    1,
    Number((tarea as TareaRecord & { version?: number }).version) || 1
  );

  await db.tareas.update(tarea.id, {
    estado_tarea: '05_Archivado',
    archivado: true,
    agendado_calendar: 'No',
    id_evento_calendar: '',
    version: versionActual + 1,
    updated_at: nowIso,
    sync_status: 'pending'
  } as Partial<TareaRecord>);

  if (tarea.id_evento_calendar) {
    try {
      await sincronizarTareaCalendar(tarea, 'DELETE');
    } catch (err) {
      console.warn('[tareasService] Error no bloqueante al limpiar evento GCal tras conversión:', formatearErrorLog(err));
    }
  }
}

/**
 * 4. CONVERTIR TAREA → HÁBITO / ACTIVIDAD PERSONAL (REQ-KANBAN-09)
 * Crea una actividad en `db.actividades_personales` con `sync_status: 'pending'`
 * y archiva la tarea origen en `db.tareas` (sin tombstone).
 */
export async function convertirTareaAHabito(
  tareaId: string
): Promise<{ actividadId: string; codigoLegado: string }> {
  const tarea = await db.tareas.get(tareaId);
  if (!tarea) {
    throw new Error(`No se encontró la tarea ${tareaId} para convertir a hábito.`);
  }

  const nowIso = new Date().toISOString();
  const actividadId = generateSafeUUID();
  const codigoLegado = await generarCodigoCorrelativoSeguro(db.actividades_personales, 'ACT', 3);

  const nuevaActividad: ActividadPersonal = {
    id: actividadId,
    user_id: tarea.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegado,
    nombre_actividad: (tarea.nombre_tarea_actividad || 'Actividad convertida').trim(),
    tipo_compromiso: 'HABITUAL',
    categoria_vida: '',
    frecuencia_ciclo: 'DIARIA',
    estado: '01_Backlog',
    racha_actual: 0,
    fecha_programada: tarea.fecha_programada || formatFechaIsoLocal(new Date()),
    hora_inicio: tarea.hora_inicio || '',
    duracion_horas: Math.max(0.25, Number(tarea.horas_estimadas) || 0.5),
    agendado_calendar: 'No',
    notas_checklist: tarea.notas_impedimentos?.trim() || '',
    created_at: nowIso,
    updated_at: nowIso,
    version: 1,
    sync_status: 'pending'
  };

  await db.actividades_personales.add(nuevaActividad);
  await archivarTareaOrigenTrasConversion(tarea, nowIso);

  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[tareasService] Error en syncPendingRecords tras convertir tarea a hábito:', formatearErrorLog(err));
  });

  return { actividadId, codigoLegado };
}

/**
 * 5. CONVERTIR TAREA → IDEA EN INBOX (REQ-KANBAN-09)
 * Crea una idea en `db.ideas` con formato offline `IDE-YYMMDD-XXXX` y `sync_status: 'pending'`,
 * archivando la tarea origen en `db.tareas` (sin tombstone).
 */
export async function convertirTareaAIdea(
  tareaId: string
): Promise<{ ideaId: string; codigoLegado: string }> {
  const tarea = await db.tareas.get(tareaId);
  if (!tarea) {
    throw new Error(`No se encontró la tarea ${tareaId} para devolver a idea.`);
  }

  const nowIso = new Date().toISOString();
  const ideaId = generateSafeUUID();
  const codigoLegado = generarCodigoIdeaOffline();
  const notasPrevias = tarea.notas_impedimentos?.trim() || '';
  const referenciaOrigen = `[Devuelta desde ${tarea.codigo_legado || tarea.id}]`;
  const detalleContexto = notasPrevias
    ? `${notasPrevias}\n\n${referenciaOrigen}`
    : referenciaOrigen;

  const nuevaIdea: IdeaRecord = {
    id: ideaId,
    user_id: tarea.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegado,
    enunciado_idea: (tarea.nombre_tarea_actividad || 'Idea devuelta').trim(),
    detalle_contexto: detalleContexto,
    tipo_captura: 'TEXTO',
    url_adjunto_drive: '',
    estado: 'CAPTURA',
    fecha_captura: nowIso,
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.ideas.add(nuevaIdea);
  await archivarTareaOrigenTrasConversion(tarea, nowIso);

  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[tareasService] Error en syncPendingRecords tras convertir tarea a idea:', formatearErrorLog(err));
  });

  return { ideaId, codigoLegado };
}
