/**
 * ============================================================================
 * ARCHIVO: src/hooks/useCalendarEngine.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FEAT-CAL-01 (Motor Unificado de Calendario Maestro)
 * DESCRIPCIÓN: Hook reactivo que unifica Tareas, Actividades, Hábitos, Hitos WBS,
 *              Gastos e Ingresos desde Dexie acotado al rango visible, con
 *              proyección de recurrencias RFC-5545 y layout de solapamientos.
 * ============================================================================
 */

import { useState, useMemo, useCallback, useEffect, useRef, useContext } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { UndoDeleteContext } from '../context/UndoDeleteContext';
import { syncManager } from '../services/syncManager';
import { completarActividadPersonalLocal } from '../services/habitosService';
import { conmutarHitoPlanLocal } from '../services/metasService';
import { crearTarea } from '../services/tareasService';
import { crearGastoDetallado } from '../services/gastosService';
import { crearIngresoDetallado } from '../services/ingresosService';
import {
  generarEventosTarjetasEnRango,
  type EventoTarjetaCalendario
} from '../utils/tarjetasCalendarioHelpers';
import {
  consultarEstadoGoogleCalendarBackend,
  listarEventosExternosGoogleCalendar,
  obtenerEstadoConexionGoogleCalendar,
  obtenerGoogleEventId,
  obtenerTokenGoogleCalendar,
  sincronizarActividadCalendar,
  sincronizarCreacionCalendar,
  sincronizarEliminacionCalendar,
  sincronizarGastoCalendar,
  sincronizarIngresoCalendar,
  sincronizarPendientesHaciaGoogleCalendar,
  sincronizarTareaCalendar,
  suscribirEstadoGoogleCalendar,
  type GoogleCalendarExternalEvent,
  type ResultadoCalendarSync,
  type ResultadoPushRetroactivoGcal
} from '../services/calendarSyncService';
import { esElementoArchivado, generarCodigoCorrelativoSeguro } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuidGenerator';
import {
  evaluarOcurrenciaEnFecha,
  normalizarFechaIso,
  normalizarHora24
} from '../utils/recurrenceEngine';
import { formatFechaIsoLocal } from '../utils/timeFormatters';
import { formatearMontoMoneda, sumarMinutosAHora } from './useDailySchedule';
import type {
  TareaRecord,
  ActividadPersonal,
  HitoWbsRecord,
  HitoPlanRecord,
  MetaPlanRecord,
  CuotaRecord,
  GastoRecord,
  IngresoRecord
} from '../types';

export type CalendarEntityType =
  | 'tarea'
  | 'actividad'
  | 'habito'
  | 'hito'
  | 'gasto'
  | 'ingreso'
  | 'externo_gcal';

export type CalendarViewMode = 'semana' | 'dia' | 'mes';

export type CalendarRawRef =
  | { kind: 'tarea'; record: TareaRecord }
  | { kind: 'actividad'; record: ActividadPersonal }
  | { kind: 'habito'; record: ActividadPersonal }
  | { kind: 'hito'; record: HitoWbsRecord }
  | { kind: 'hito_plan'; record: HitoPlanRecord }
  | { kind: 'meta_plan'; record: MetaPlanRecord }
  | { kind: 'cuota'; record: CuotaRecord }
  | { kind: 'gasto'; record: GastoRecord }
  | { kind: 'ingreso'; record: IngresoRecord }
  | { kind: 'tarjeta_tc'; record: EventoTarjetaCalendario }
  | { kind: 'externo_gcal'; record: GoogleCalendarExternalEvent };

export type GcalExternoEstado = 'idle' | 'loading' | 'connected' | 'disconnected';

export interface CargaDiariaInfo {
  horasComprometidas: number;
  capacidadHoras: number;
  porcentaje: number;
  nivel: 'normal' | 'alta' | 'sobrecarga';
}

export type QuickCreateCalendarParams =
  | {
    tipo: 'tarea';
    titulo: string;
    fecha: string;
    horaInicio: string;
    duracionMinutos: number;
  }
  | {
    tipo: 'actividad';
    titulo: string;
    fecha: string;
    horaInicio: string;
    duracionMinutos: number;
  }
  | {
    tipo: 'gasto';
    titulo: string;
    fecha: string;
    horaInicio?: string;
    monto: number;
    moneda?: 'PEN' | 'USD' | 'EUR';
  }
  | {
    tipo: 'ingreso';
    titulo: string;
    fecha: string;
    horaInicio?: string;
    monto: number;
    moneda?: 'PEN' | 'USD' | 'EUR';
  };

export interface QuickCreateCalendarResult {
  ok: boolean;
  calendarResult?: ResultadoCalendarSync;
}

export interface TareaUndoSnapshot {
  fecha_programada?: string;
  hora_inicio?: string;
  horas_estimadas?: number;
  estado_tarea: TareaRecord['estado_tarea'];
  fecha_completado?: string;
}

export interface ActividadUndoSnapshot {
  fecha_programada: string;
  hora_inicio?: string;
  duracion_horas: number;
  estado: ActividadPersonal['estado'];
  racha_actual: number;
  ultima_fecha_completado?: string;
  proxima_fecha_programada?: string;
  historial_fechas?: string[];
}

export interface GastoUndoSnapshot {
  fecha_gasto: string;
  hora_inicio?: string;
  estado_pago: GastoRecord['estado_pago'];
  fecha_ejecucion_real?: string;
}

export interface IngresoUndoSnapshot {
  fecha_ingreso: string;
  hora_inicio?: string;
  estado_cobro: IngresoRecord['estado_cobro'];
  fecha_ejecucion_real?: string;
}

export type CalendarUndoEntry =
  | {
    entidad: 'tarea';
    id: string;
    etiqueta: string;
    snapshot: TareaUndoSnapshot;
  }
  | {
    entidad: 'actividad' | 'habito';
    id: string;
    etiqueta: string;
    snapshot: ActividadUndoSnapshot;
  }
  | {
    entidad: 'gasto';
    id: string;
    etiqueta: string;
    snapshot: GastoUndoSnapshot;
    propagarGcal?: boolean;
  }
  | {
    entidad: 'ingreso';
    id: string;
    etiqueta: string;
    snapshot: IngresoUndoSnapshot;
    propagarGcal?: boolean;
  };

const MAX_UNDO_STACK = 20;

export interface CalendarEventItem {
  id: string;
  sourceId: string;
  entidad: CalendarEntityType;
  codigoLegado: string;
  titulo: string;
  subtitulo?: string;
  fecha: string; // YYYY-MM-DD
  horaInicio?: string; // HH:mm
  horaFin?: string; // HH:mm
  duracionMinutos?: number;
  allDay: boolean;
  completado: boolean;
  prioridad?: string;
  estado?: string;
  agendadoCalendar?: boolean;
  rawRef: CalendarRawRef;
}

export interface PositionedCalendarEvent extends CalendarEventItem {
  startMinutes: number;
  endMinutes: number;
  columnIndex: number;
  totalColumns: number;
}

export interface VisibleDateRange {
  inicioIso: string;
  finIso: string;
  fechas: string[];
}

export type CalendarEntityFilters = Record<CalendarEntityType, boolean>;

export const DEFAULT_ENTITY_FILTERS: CalendarEntityFilters = {
  tarea: true,
  actividad: true,
  habito: true,
  hito: true,
  gasto: true,
  ingreso: true,
  externo_gcal: true
};

/**
 * Crea una fecha local al mediodía (12:00) para evitar desfases DST/UTC.
 */
export function crearFechaMediodia(d: Date = new Date()): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
}

/**
 * Obtiene el lunes de la semana correspondiente a `fecha`.
 */
export function obtenerLunesDeSemana(fecha: Date): Date {
  const base = crearFechaMediodia(fecha);
  const diaSemana = base.getDay(); // 0 = Domingo, 1 = Lunes, ...
  const offset = diaSemana === 0 ? -6 : 1 - diaSemana;
  base.setDate(base.getDate() + offset);
  return base;
}

/**
 * Calcula el rango de fechas ISO visibles para la vista actual (Día, Semana o Mes).
 */
export function obtenerRangoVisible(
  fechaAncla: Date,
  vista: CalendarViewMode
): VisibleDateRange {
  const base = crearFechaMediodia(fechaAncla);

  if (vista === 'dia') {
    const iso = formatFechaIsoLocal(base);
    return { inicioIso: iso, finIso: iso, fechas: [iso] };
  }

  if (vista === 'semana') {
    const lunes = obtenerLunesDeSemana(base);
    const fechas: string[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(lunes);
      d.setDate(lunes.getDate() + i);
      fechas.push(formatFechaIsoLocal(d));
    }
    return {
      inicioIso: fechas[0],
      finIso: fechas[fechas.length - 1],
      fechas
    };
  }

  // Vista Mes: matriz completa de lunes a domingo cubriendo todo el mes
  const primerDiaMes = new Date(base.getFullYear(), base.getMonth(), 1, 12, 0, 0);
  const ultimoDiaMes = new Date(base.getFullYear(), base.getMonth() + 1, 0, 12, 0, 0);
  const inicioGrid = obtenerLunesDeSemana(primerDiaMes);
  const finGridBase = obtenerLunesDeSemana(ultimoDiaMes);
  finGridBase.setDate(finGridBase.getDate() + 6);

  const fechas: string[] = [];
  const cursor = new Date(inicioGrid);
  while (cursor <= finGridBase) {
    fechas.push(formatFechaIsoLocal(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }

  return {
    inicioIso: fechas[0],
    finIso: fechas[fechas.length - 1],
    fechas
  };
}

/**
 * Convierte 'HH:mm' a minutos desde las 00:00.
 */
export function horaAMinutos(hora?: string): number {
  if (!hora || !hora.includes(':')) return 8 * 60;
  const [hStr, mStr] = hora.split(':');
  const h = Math.min(23, Math.max(0, parseInt(hStr, 10) || 0));
  const m = Math.min(59, Math.max(0, parseInt(mStr, 10) || 0));
  return h * 60 + m;
}

/**
 * Valida si una cadena de hora contiene un horario explícito HH:mm.
 */
function tieneHoraExplicita(raw?: string | null): boolean {
  if (!raw) return false;
  return /^\d{1,2}:\d{2}/.test(String(raw).trim());
}

/**
 * Ajusta una cantidad de minutos al múltiplo de 15 minutos más cercano dentro de un rango.
 */
export function snapMinutos15(
  minutos: number,
  minClamp: number = 5 * 60,
  maxClamp: number = 23 * 60 + 45
): number {
  const snapped = Math.round(minutos / 15) * 15;
  return Math.min(maxClamp, Math.max(minClamp, snapped));
}

/**
 * Convierte minutos desde las 00:00 a formato 'HH:mm'.
 */
export function minutosAHoraStr(minutos: number): string {
  const clamped = Math.min(23 * 60 + 59, Math.max(0, Math.round(minutos)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export interface CalendarSlotPrefill {
  titulo?: string;
  fecha: string;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
  duracionHoras: number;
  monto?: string;
}

export interface NormalizedSlotRange {
  startMin: number;
  endMin: number;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
  duracionHoras: number;
}

/**
 * Normaliza una selección o arrastre de rango horario en la grilla del calendario
 * (descendente, ascendente o clic simple), aplicando snap de 15 min, ordenamiento
 * min/max, límites 05:00–24:00 y duración mínima válida (30 min en clic simple /
 * arrastre nulo; mínimo 15 min en arrastre corto o junto a medianoche).
 */
export function normalizarRangoSeleccionCalendario(
  anchorMin: number,
  currentMin: number,
  hasDragged: boolean = true,
  minGridMin: number = 5 * 60,
  maxGridMin: number = 24 * 60
): NormalizedSlotRange {
  const safeAnchor = snapMinutos15(anchorMin, minGridMin, maxGridMin - 15);
  const safeCurrent = hasDragged
    ? snapMinutos15(currentMin, minGridMin, maxGridMin)
    : safeAnchor;

  const startMin = Math.min(safeAnchor, safeCurrent);
  const rawEnd = Math.max(safeAnchor, safeCurrent);
  const endMin = Math.min(
    maxGridMin,
    !hasDragged || rawEnd - startMin < 15 ? startMin + 30 : rawEnd
  );
  const duracionMinutos = Math.max(15, endMin - startMin);
  const duracionHoras = Number((duracionMinutos / 60).toFixed(2));

  return {
    startMin,
    endMin,
    horaInicio: minutosAHoraStr(startMin),
    horaFin: endMin >= 24 * 60 ? '23:59' : minutosAHoraStr(endMin),
    duracionMinutos,
    duracionHoras
  };
}

/**
 * Evalúa si una actividad o hábito debe proyectarse en `fechaIso` dentro del Calendario Interno.
 * REQ-FIX-CALENDARIO-GCAL-02: Para hábitos/actividades recurrentes ya completados hoy (cuya
 * `fecha_programada` avanzó al siguiente ciclo), preserva la visibilidad histórica en las fechas
 * registradas en `mapaLogsCumplimiento`, `historial_fechas` o `ultima_fecha_completado`.
 */
export function evaluarProyeccionActividadEnCalendario(
  act: ActividadPersonal,
  fechaIso: string,
  mapaLogsCumplimiento: ReadonlySet<string>,
  historialSet: ReadonlySet<string>,
  ultimaCompIso: string
): { visible: boolean; completadoEnFecha: boolean } {
  const esHabito =
    act.tipo_compromiso === 'HABITUAL' ||
    (Boolean(act.frecuencia_ciclo) && act.frecuencia_ciclo !== 'NINGUNA');

  const tieneRegistroCompletadoEnFecha =
    mapaLogsCumplimiento.has(`${act.id}::${fechaIso}`) ||
    historialSet.has(fechaIso) ||
    ultimaCompIso === fechaIso;

  const ocurrePorRegla = evaluarOcurrenciaEnFecha(act, fechaIso);

  if (esHabito) {
    return {
      visible: ocurrePorRegla || tieneRegistroCompletadoEnFecha,
      completadoEnFecha: tieneRegistroCompletadoEnFecha
    };
  }

  return {
    visible: ocurrePorRegla,
    completadoEnFecha: act.estado === '04_Completado' || tieneRegistroCompletadoEnFecha
  };
}

/**
 * Calcula un rango horario reprogramado con snap de 15 minutos y duración mínima de 15 min.
 */
export function calcularRangoReprogramado(
  inicioMinutos: number,
  duracionMinutos: number
): {
  inicioMin: number;
  finMin: number;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
  horasDecimal: number;
} {
  const inicioSnapped = snapMinutos15(inicioMinutos, 0, 23 * 60 + 45);
  const durSnapped = Math.max(15, Math.round(duracionMinutos / 15) * 15);
  const finMin = Math.min(24 * 60, inicioSnapped + durSnapped);
  const durReal = Math.max(15, finMin - inicioSnapped);
  const horasDecimal = Math.round((durReal / 60) * 100) / 100;

  return {
    inicioMin: inicioSnapped,
    finMin,
    horaInicio: minutosAHoraStr(inicioSnapped),
    horaFin: finMin >= 24 * 60 ? '23:59' : minutosAHoraStr(finMin),
    duracionMinutos: durReal,
    horasDecimal
  };
}

/**
 * Peso numérico de prioridad para ordenar el panel "Por Agendar".
 */
export function pesoPrioridadTarea(prioridad?: string): number {
  const p = (prioridad || '').toUpperCase();
  if (p.includes('Q1') || p.includes('P1') || p.includes('CRITIC') || p.includes('URGENTE')) return 1;
  if (p.includes('Q2') || p.includes('P2') || p.includes('ALTA')) return 2;
  if (p.includes('Q3') || p.includes('P3') || p.includes('MEDIA')) return 3;
  return 4;
}

/**
 * Clasifica las tareas activas en dos grupos mutuamente excluyentes para el panel "Por Agendar":
 * 1. `tareasVencidasReprogramar`: pendientes/en progreso con fecha programada < `hoyIso`.
 * 2. `tareasSinHora`: pendientes/en progreso sin `hora_inicio` que no están vencidas.
 */
export function clasificarTareasBacklog(
  tareas: TareaRecord[],
  hoyIso: string
): {
  tareasVencidasReprogramar: TareaRecord[];
  tareasSinHora: TareaRecord[];
} {
  const vencidas: TareaRecord[] = [];
  const sinHora: TareaRecord[] = [];

  for (const t of tareas) {
    if (
      t.estado_tarea === '04_Completado' ||
      t.estado_tarea === '05_Archivado' ||
      esElementoArchivado(t, 'tareas')
    ) {
      continue;
    }

    const fIso = normalizarFechaIso(t.fecha_programada);
    if (fIso && fIso < hoyIso) {
      vencidas.push(t);
    } else if (!tieneHoraExplicita(t.hora_inicio)) {
      sinHora.push(t);
    }
  }

  const ordenar = (a: TareaRecord, b: TareaRecord): number => {
    const pA = pesoPrioridadTarea(a.prioridad_eisenhower || a.Prioridad_Eisenhower);
    const pB = pesoPrioridadTarea(b.prioridad_eisenhower || b.Prioridad_Eisenhower);
    if (pA !== pB) return pA - pB;

    const fA = normalizarFechaIso(a.fecha_programada) || '9999-12-31';
    const fB = normalizarFechaIso(b.fecha_programada) || '9999-12-31';
    return fA.localeCompare(fB);
  };

  vencidas.sort(ordenar);
  sinHora.sort(ordenar);

  return {
    tareasVencidasReprogramar: vencidas,
    tareasSinHora: sinHora
  };
}

/**
 * Calcula la duración en minutos para proyectar una actividad/hábito en el Calendario Interno
 * (REQ-FIX-CALENDARIO-DURACION-1MIN). Si `duracion_horas` es `<= 0` o no existe (Micro),
 * retorna `1` minuto representativo (`HH:mm` -> `HH:mm+1`); si es explícita (`> 0`), la respeta.
 */
export function calcularDuracionActividadMinutos(duracionHoras?: number | null): number {
  const h = Number(duracionHoras);
  if (!Number.isFinite(h) || h <= 0) return 1;
  return Math.max(1, Math.round(h * 60));
}

/**
 * Proyecta un Gasto o Ingreso en la grilla horaria del Calendario Interno (REQ-FIX-SYNC-3WAY-01).
 * Si posee `hora_inicio` explícita, se proyecta como bloque horario estándar de 30 min (`allDay: false`).
 * Si carece de `hora_inicio`, mantiene proyección `allDay: true` en la franja superior.
 */
export function proyectarFinanzaEnCalendario(
  record: Pick<GastoRecord | IngresoRecord, 'hora_inicio'>
): {
  allDay: boolean;
  horaInicio?: string;
  horaFin?: string;
  duracionMinutos?: number;
} {
  if (!tieneHoraExplicita(record.hora_inicio)) {
    return {
      allDay: true,
      horaInicio: undefined,
      horaFin: undefined,
      duracionMinutos: undefined
    };
  }

  const horaInicio = normalizarHora24(record.hora_inicio, '09:00');
  const duracionMinutos = 30;
  const horaFin = sumarMinutosAHora(horaInicio, duracionMinutos);

  return {
    allDay: false,
    horaInicio,
    horaFin,
    duracionMinutos
  };
}

/**
 * Limpia `hora_inicio` de una tarea en Dexie para devolverla al panel "Por Agendar",
 * elimina su bloque horario de Google Calendar si estaba vinculada (REQ-FIX-SYNC-3WAY-01)
 * y dispara la sincronización bidireccional en segundo plano.
 */
export async function devolverTareaABacklogLocal(tareaId: string): Promise<boolean> {
  if (!tareaId) return false;
  try {
    const tareaActual = await db.tareas.get(tareaId).catch(() => undefined);
    const tieneVinculoGcal = Boolean(
      tareaActual &&
      (tareaActual.agendado_calendar === 'Sí' ||
        Boolean(tareaActual.id_evento_calendar && tareaActual.id_evento_calendar.trim() !== '') ||
        Boolean(obtenerGoogleEventId(tareaActual)))
    );

    const nowIso = new Date().toISOString();
    await db.tareas.update(tareaId, {
      hora_inicio: '',
      ...(tieneVinculoGcal ? { id_evento_calendar: undefined } : {}),
      updated_at: nowIso,
      sync_status: 'pending'
    });

    if (tareaActual && tieneVinculoGcal) {
      await sincronizarEliminacionCalendar(tareaActual, 'ALL').catch(() => { });
    }

    void syncManager.sincronizarTodo().catch(() => { });
    return true;
  } catch (err) {
    console.error('[useCalendarEngine] Error al devolver tarea a Por Agendar:', err);
    return false;
  }
}

/**
 * Propaga silenciosamente cambios de fecha/hora/duración a Google Calendar API v3
 * solo si la entidad está vinculada (`agendado_calendar === 'Sí'`, `agendar_calendar === true`
 * o `id_evento_calendar`) y existe token OAuth vigente (cero popups, degradación silenciosa offline).
 */
export async function propagarCambioAGoogleCalendar(
  entidad: 'tarea' | 'actividad' | 'habito' | 'gasto' | 'ingreso',
  registro?: TareaRecord | ActividadPersonal | GastoRecord | IngresoRecord | null
): Promise<void> {
  if (!registro) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const tieneBanderaAgendar =
    'agendar_calendar' in registro && Boolean(registro.agendar_calendar);
  const tieneVinculoGcal =
    registro.agendado_calendar === 'Sí' ||
    tieneBanderaAgendar ||
    Boolean(registro.id_evento_calendar && registro.id_evento_calendar.trim() !== '') ||
    Boolean(obtenerGoogleEventId(registro));
  if (!tieneVinculoGcal) return;

  try {
    const token = await obtenerTokenGoogleCalendar();
    if (!token) return;

    if (entidad === 'tarea') {
      await sincronizarTareaCalendar(registro as TareaRecord, 'UPSERT');
    } else if (entidad === 'gasto') {
      await sincronizarGastoCalendar(registro as GastoRecord, 'UPSERT');
    } else if (entidad === 'ingreso') {
      await sincronizarIngresoCalendar(registro as IngresoRecord, 'UPSERT');
    } else {
      await sincronizarActividadCalendar(registro as ActividadPersonal, 'UPSERT');
    }
  } catch {
    // Degradación silenciosa: nunca bloquear la grilla ni mostrar errores intrusivos
  }
}

/**
 * Reprograma fecha y `hora_inicio` de un Gasto o Ingreso en Dexie (`sync_status: 'pending'`),
 * propaga el `PATCH` a Google Calendar si está vinculado y dispara `syncManager.sincronizarTodo()`
 * (REQ-FIX-SYNC-3WAY-01).
 */
export async function reprogramarFinanzaLocal(
  tipo: 'gasto' | 'ingreso',
  id: string,
  nuevaFecha: string,
  nuevaHoraInicio: string
): Promise<boolean> {
  const fechaNorm = normalizarFechaIso(nuevaFecha);
  if (!id || !fechaNorm) return false;

  const rangoCalc = calcularRangoReprogramado(horaAMinutos(nuevaHoraInicio), 30);
  const nowIso = new Date().toISOString();

  try {
    if (tipo === 'gasto') {
      const prev = await db.gastos.get(id);
      await db.gastos.update(id, {
        fecha_gasto: fechaNorm,
        hora_inicio: rangoCalc.horaInicio,
        updated_at: nowIso,
        sync_status: 'pending'
      });

      if (prev) {
        const actualizado: GastoRecord = {
          ...prev,
          fecha_gasto: fechaNorm,
          hora_inicio: rangoCalc.horaInicio,
          updated_at: nowIso,
          sync_status: 'pending'
        };
        void propagarCambioAGoogleCalendar('gasto', actualizado);
      }
    } else {
      const prev = await db.ingresos.get(id);
      await db.ingresos.update(id, {
        fecha_ingreso: fechaNorm,
        hora_inicio: rangoCalc.horaInicio,
        updated_at: nowIso,
        sync_status: 'pending'
      });

      if (prev) {
        const actualizado: IngresoRecord = {
          ...prev,
          fecha_ingreso: fechaNorm,
          hora_inicio: rangoCalc.horaInicio,
          updated_at: nowIso,
          sync_status: 'pending'
        };
        void propagarCambioAGoogleCalendar('ingreso', actualizado);
      }
    }

    void syncManager.sincronizarTodo().catch(() => { });
    return true;
  } catch (err) {
    console.error(`[useCalendarEngine] Error al reprogramar ${tipo}:`, err);
    return false;
  }
}

/**
 * Creación rápida unificada de las 4 entidades desde el Calendario Interno
 * (REQ-FIX-CAL-INTERNO-GCAL-01).
 * Aguarda la sincronización hacia Google Calendar API v3 antes de empujar a Supabase
 * para garantizar que `id_evento_calendar` persista sin race conditions y retornar el
 * diagnóstico exacto (`calendarResult`) a la UI.
 */
export async function crearEventoRapidoLocal(
  params: QuickCreateCalendarParams
): Promise<QuickCreateCalendarResult> {
  const tituloLimpio = params.titulo.trim();
  const fechaNorm = normalizarFechaIso(params.fecha);
  if (!tituloLimpio || !fechaNorm) return { ok: false };

  try {
    let calendarResult: ResultadoCalendarSync | undefined;

    if (params.tipo === 'tarea') {
      const rangoCalc = calcularRangoReprogramado(
        horaAMinutos(params.horaInicio),
        params.duracionMinutos
      );
      const resTarea = await crearTarea({
        nombre_tarea_actividad: tituloLimpio,
        proyecto_codigo: '',
        hito_codigo: '',
        fecha_programada: fechaNorm,
        hora_inicio: rangoCalc.horaInicio,
        horas_estimadas: rangoCalc.horasDecimal,
        estado_tarea: '02_Por_Hacer',
        agendado_calendar: 'Sí'
      });
      calendarResult = resTarea.calendarResult;
    } else if (params.tipo === 'actividad') {
      const esMicro = !Number.isFinite(params.duracionMinutos) || params.duracionMinutos <= 0;
      const inicioSnapMin = snapMinutos15(horaAMinutos(params.horaInicio), 0, 23 * 60 + 45);
      const rangoCalc = esMicro
        ? { horaInicio: minutosAHoraStr(inicioSnapMin), horasDecimal: 0 }
        : calcularRangoReprogramado(horaAMinutos(params.horaInicio), params.duracionMinutos);
      const nowIso = new Date().toISOString();
      const codigoLegado = await generarCodigoCorrelativoSeguro(
        db.actividades_personales,
        'ACT',
        3
      );
      const nuevaActividad: ActividadPersonal = {
        id: generateSafeUUID(),
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegado,
        nombre_actividad: tituloLimpio,
        tipo_compromiso: 'PUNTUAL',
        categoria_vida: '',
        estado: '02_Por_Hacer',
        racha_actual: 0,
        fecha_programada: fechaNorm,
        hora_inicio: rangoCalc.horaInicio,
        duracion_horas: rangoCalc.horasDecimal,
        agendado_calendar: 'Sí',
        frecuencia_ciclo: 'NINGUNA',
        created_at: nowIso,
        updated_at: nowIso,
        version: 1,
        sync_status: 'pending'
      };
      await db.actividades_personales.put(nuevaActividad);
      calendarResult = await sincronizarCreacionCalendar(nuevaActividad).catch((err) => {
        console.warn('[useCalendarEngine] Error al sincronizar actividad rápida con Google Calendar:', err);
        return undefined;
      });
      void syncManager.sincronizarTodo().catch(() => { });
    } else if (params.tipo === 'gasto') {
      const montoSeguro = Math.max(0, Number(params.monto) || 0);
      const horaNorm = normalizarHora24(params.horaInicio, '09:00');
      const resGasto = await crearGastoDetallado({
        descripcion_gasto: tituloLimpio,
        fecha_gasto: fechaNorm,
        hora_inicio: horaNorm,
        monto_original: montoSeguro,
        monto_pen: montoSeguro,
        moneda_original: params.moneda || 'PEN',
        tipo_cambio: 1,
        estado_pago: 'PENDIENTE',
        tipo_origen: 'Personal',
        categoria_gasto: 'General',
        agendar_calendar: true,
        agendado_calendar: 'Sí'
      });
      calendarResult = resGasto.calendarResult;
      void syncManager.sincronizarTodo().catch(() => { });
    } else if (params.tipo === 'ingreso') {
      const montoSeguro = Math.max(0, Number(params.monto) || 0);
      const horaNorm = normalizarHora24(params.horaInicio, '09:00');
      const resIngreso = await crearIngresoDetallado({
        descripcion_ingreso: tituloLimpio,
        fecha_ingreso: fechaNorm,
        hora_inicio: horaNorm,
        monto_original: montoSeguro,
        monto_pen: montoSeguro,
        moneda_original: params.moneda || 'PEN',
        tipo_cambio: 1,
        estado_cobro: 'PENDIENTE',
        tipo_origen: 'Honorario',
        categoria_ingreso: 'Principal',
        agendar_calendar: true,
        agendado_calendar: 'Sí'
      });
      calendarResult = resIngreso.calendarResult;
      void syncManager.sincronizarTodo().catch(() => { });
    }

    return { ok: true, calendarResult };
  } catch (err) {
    console.error('[useCalendarEngine] Error al crear evento rápido:', err);
    return { ok: false };
  }
}

/**
 * Restaura en Dexie el snapshot previo de un `CalendarUndoEntry`, marca `sync_status: 'pending'`,
 * dispara sincronización multi-dispositivo y propaga la reversión a Google Calendar.
 */
export async function aplicarUndoEntryLocal(entry: CalendarUndoEntry): Promise<boolean> {
  const nowIso = new Date().toISOString();

  try {
    if (entry.entidad === 'tarea') {
      await db.tareas.update(entry.id, {
        fecha_programada: entry.snapshot.fecha_programada,
        hora_inicio: entry.snapshot.hora_inicio,
        horas_estimadas: entry.snapshot.horas_estimadas,
        estado_tarea: entry.snapshot.estado_tarea,
        fecha_completado: entry.snapshot.fecha_completado,
        updated_at: nowIso,
        sync_status: 'pending'
      });

      const tareaRestaurada = await db.tareas.get(entry.id);
      if (tareaRestaurada) {
        void propagarCambioAGoogleCalendar('tarea', tareaRestaurada);
      }
    } else if (entry.entidad === 'gasto') {
      await db.gastos.update(entry.id, {
        fecha_gasto: entry.snapshot.fecha_gasto,
        hora_inicio: entry.snapshot.hora_inicio,
        estado_pago: entry.snapshot.estado_pago,
        fecha_ejecucion_real: entry.snapshot.fecha_ejecucion_real,
        updated_at: nowIso,
        sync_status: 'pending'
      });

      if (entry.propagarGcal !== false) {
        const gastoRestaurado = await db.gastos.get(entry.id);
        if (gastoRestaurado) {
          void propagarCambioAGoogleCalendar('gasto', gastoRestaurado);
        }
      }
    } else if (entry.entidad === 'ingreso') {
      await db.ingresos.update(entry.id, {
        fecha_ingreso: entry.snapshot.fecha_ingreso,
        hora_inicio: entry.snapshot.hora_inicio,
        estado_cobro: entry.snapshot.estado_cobro,
        fecha_ejecucion_real: entry.snapshot.fecha_ejecucion_real,
        updated_at: nowIso,
        sync_status: 'pending'
      });

      if (entry.propagarGcal !== false) {
        const ingresoRestaurado = await db.ingresos.get(entry.id);
        if (ingresoRestaurado) {
          void propagarCambioAGoogleCalendar('ingreso', ingresoRestaurado);
        }
      }
    } else {
      await db.actividades_personales.update(entry.id, {
        fecha_programada: entry.snapshot.fecha_programada,
        hora_inicio: entry.snapshot.hora_inicio,
        duracion_horas: entry.snapshot.duracion_horas,
        estado: entry.snapshot.estado,
        racha_actual: entry.snapshot.racha_actual,
        ultima_fecha_completado: entry.snapshot.ultima_fecha_completado,
        proxima_fecha_programada: entry.snapshot.proxima_fecha_programada,
        historial_fechas: entry.snapshot.historial_fechas,
        updated_at: nowIso,
        sync_status: 'pending'
      });

      const actRestaurada = await db.actividades_personales.get(entry.id);
      if (actRestaurada) {
        void propagarCambioAGoogleCalendar(entry.entidad, actRestaurada);
      }
    }

    void syncManager.sincronizarTodo().catch(() => { });
    return true;
  } catch (err) {
    console.error('[useCalendarEngine] Error al restaurar snapshot Undo:', err);
    return false;
  }
}

/**
 * Calcula la carga horaria diaria comprometida vs capacidad base (default 8h)
 * sumando bloques horarios activos (no all-day) de Tareas, Actividades, Hábitos y GCal externo.
 */
export function calcularCargaDiariaPorFecha(
  fechas: string[],
  eventos: CalendarEventItem[],
  capacidadHoras: number = 8
): Record<string, CargaDiariaInfo> {
  const minutosPorFecha: Record<string, number> = {};
  for (const f of fechas) {
    minutosPorFecha[f] = 0;
  }

  for (const ev of eventos) {
    if (ev.allDay) continue;
    if (
      ev.entidad !== 'tarea' &&
      ev.entidad !== 'actividad' &&
      ev.entidad !== 'habito' &&
      ev.entidad !== 'externo_gcal'
    ) {
      continue;
    }
    if (minutosPorFecha[ev.fecha] === undefined) continue;
    minutosPorFecha[ev.fecha] += Math.max(0, ev.duracionMinutos ?? 60);
  }

  const capSegura = Math.max(1, capacidadHoras);
  const resultado: Record<string, CargaDiariaInfo> = {};

  for (const f of fechas) {
    const horasComprometidas = Math.round(((minutosPorFecha[f] || 0) / 60) * 10) / 10;
    const porcentaje = Math.round((horasComprometidas / capSegura) * 100);
    const nivel: CargaDiariaInfo['nivel'] =
      porcentaje > 100 ? 'sobrecarga' : porcentaje > 75 ? 'alta' : 'normal';

    resultado[f] = {
      horasComprometidas,
      capacidadHoras: capSegura,
      porcentaje,
      nivel
    };
  }

  return resultado;
}

/**
 * Calcula columnas y anchos para eventos horarios solapados dentro de un mismo día.
 * Algoritmo determinista por clusters de solapamiento.
 */
export function calcularLayoutSolapados(
  eventosDia: CalendarEventItem[]
): PositionedCalendarEvent[] {
  const timed = eventosDia
    .filter((ev) => !ev.allDay && ev.horaInicio)
    .map((ev) => {
      const startMinutes = horaAMinutos(ev.horaInicio);
      const dur = Math.max(25, ev.duracionMinutos ?? 60);
      const endMinutes = Math.min(24 * 60, startMinutes + dur);
      return { ev, startMinutes, endMinutes };
    })
    .sort((a, b) => {
      if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
      return b.endMinutes - a.endMinutes;
    });

  const resultado: PositionedCalendarEvent[] = [];
  let cluster: Array<{ ev: CalendarEventItem; startMinutes: number; endMinutes: number }> = [];
  let clusterEnd = -1;

  const procesarCluster = (
    items: Array<{ ev: CalendarEventItem; startMinutes: number; endMinutes: number }>
  ) => {
    if (items.length === 0) return;
    const columnasFin: number[] = [];
    const asignados: Array<{
      ev: CalendarEventItem;
      startMinutes: number;
      endMinutes: number;
      columnIndex: number;
    }> = [];

    for (const item of items) {
      let colIdx = -1;
      for (let c = 0; c < columnasFin.length; c++) {
        if (columnasFin[c] <= item.startMinutes) {
          colIdx = c;
          break;
        }
      }
      if (colIdx === -1) {
        colIdx = columnasFin.length;
        columnasFin.push(item.endMinutes);
      } else {
        columnasFin[colIdx] = item.endMinutes;
      }
      asignados.push({ ...item, columnIndex: colIdx });
    }

    const totalColumns = Math.max(1, columnasFin.length);
    for (const a of asignados) {
      resultado.push({
        ...a.ev,
        startMinutes: a.startMinutes,
        endMinutes: a.endMinutes,
        columnIndex: a.columnIndex,
        totalColumns
      });
    }
  };

  for (const item of timed) {
    if (cluster.length === 0) {
      cluster.push(item);
      clusterEnd = item.endMinutes;
    } else if (item.startMinutes < clusterEnd) {
      cluster.push(item);
      clusterEnd = Math.max(clusterEnd, item.endMinutes);
    } else {
      procesarCluster(cluster);
      cluster = [item];
      clusterEnd = item.endMinutes;
    }
  }
  procesarCluster(cluster);

  return resultado;
}

export function useCalendarEngine(vistaInicial: CalendarViewMode = 'semana') {
  const [fechaAncla, setFechaAncla] = useState<Date>(() => crearFechaMediodia(new Date()));
  const [vista, setVista] = useState<CalendarViewMode>(vistaInicial);
  const [filtrosEntidad, setFiltrosEntidad] = useState<CalendarEntityFilters>(DEFAULT_ENTITY_FILTERS);

  const rango = useMemo(() => obtenerRangoVisible(fechaAncla, vista), [fechaAncla, vista]);
  const { inicioIso, finIso, fechas } = rango;

  // Controles de navegación temporal
  const irAHoy = useCallback(() => {
    setFechaAncla(crearFechaMediodia(new Date()));
  }, []);

  const irAnterior = useCallback(() => {
    setFechaAncla((prev) => {
      const next = crearFechaMediodia(prev);
      if (vista === 'dia') {
        next.setDate(next.getDate() - 1);
      } else if (vista === 'semana') {
        next.setDate(next.getDate() - 7);
      } else {
        next.setMonth(next.getMonth() - 1);
      }
      return next;
    });
  }, [vista]);

  const irSiguiente = useCallback(() => {
    setFechaAncla((prev) => {
      const next = crearFechaMediodia(prev);
      if (vista === 'dia') {
        next.setDate(next.getDate() + 1);
      } else if (vista === 'semana') {
        next.setDate(next.getDate() + 7);
      } else {
        next.setMonth(next.getMonth() + 1);
      }
      return next;
    });
  }, [vista]);

  const seleccionarFecha = useCallback((fechaIso: string) => {
    const norm = normalizarFechaIso(fechaIso);
    if (!norm) return;
    const [y, m, d] = norm.split('-').map(Number);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d)) {
      setFechaAncla(new Date(y, m - 1, d, 12, 0, 0));
    }
  }, []);

  const toggleFiltroEntidad = useCallback((entidad: CalendarEntityType) => {
    setFiltrosEntidad((prev) => ({ ...prev, [entidad]: !prev[entidad] }));
  }, []);

  const resetFiltros = useCallback(() => {
    setFiltrosEntidad(DEFAULT_ENTITY_FILTERS);
  }, []);

  // ============================================================================
  // CONSULTAS REACTIVAS DEXIE ACOTADAS AL RANGO VISIBLE [inicioIso, finIso]
  // ============================================================================
  const rangoFinUpper = `${finIso}\uffff`;

  const tareasRango = useLiveQuery(
    () =>
      db.tareas
        .where('fecha_programada')
        .between(inicioIso, rangoFinUpper, true, true)
        .filter((t) => t.estado_tarea !== '05_Archivado')
        .toArray(),
    [inicioIso, rangoFinUpper],
    []
  );

  // Las actividades recurrentes pueden tener fecha_programada anterior al rango visible.
  // Se filtra sin .where('estado') ni esElementoArchivado (> 10d) para preservar trazabilidad histórica.
  const actividadesActivas = useLiveQuery(
    () =>
      db.actividades_personales
        .filter((a) => a.estado !== '05_Archivado')
        .toArray(),
    [],
    []
  );

  const metasPlanesActivas = useLiveQuery(
    () =>
      db.metas_planes
        .filter((m) => m.estado !== '04_Archivado' && m.estado !== '05_Archivado')
        .toArray(),
    [],
    []
  );

  const hitosPlanesActivos = useLiveQuery(
    () => db.planes_accion_hitos.toArray(),
    [],
    []
  );

  const cuotasRango = useLiveQuery(
    () =>
      db.cuotas
        .where('fecha_vencimiento')
        .between(inicioIso, rangoFinUpper, true, true)
        .toArray(),
    [inicioIso, rangoFinUpper],
    []
  );

  const logsHabitosRango = useLiveQuery(
    () =>
      db.habito_cumplimiento_logs
        .where('fecha_registro')
        .between(inicioIso, rangoFinUpper, true, true)
        .toArray(),
    [inicioIso, rangoFinUpper],
    []
  );

  const hitosRango = useLiveQuery(
    () =>
      db.hitos_wbs
        .where('fecha_limite')
        .between(inicioIso, rangoFinUpper, true, true)
        .toArray(),
    [inicioIso, rangoFinUpper],
    []
  );

  const gastosRango = useLiveQuery(
    () =>
      db.gastos
        .where('fecha_gasto')
        .between(inicioIso, rangoFinUpper, true, true)
        .filter((g) => String(g.estado_pago || '').toUpperCase() !== '05_ARCHIVADO')
        .toArray(),
    [inicioIso, rangoFinUpper],
    []
  );

  const ingresosRango = useLiveQuery(
    () =>
      db.ingresos
        .where('fecha_ingreso')
        .between(inicioIso, rangoFinUpper, true, true)
        .filter((i) => String(i.estado_cobro || '').toUpperCase() !== '05_ARCHIVADO')
        .toArray(),
    [inicioIso, rangoFinUpper],
    []
  );

  const cuentasFinancieras = useLiveQuery(
    async () => {
      if (!db.cuentas_financieras) return [];
      return db.cuentas_financieras.toArray().catch(() => []);
    },
    [],
    []
  );

  const transferenciasFinancieras = useLiveQuery(
    async () => {
      if (!db.transferencias_financieras) return [];
      return db.transferencias_financieras.toArray().catch(() => []);
    },
    [],
    []
  );

  // Tareas activas para clasificar el panel "Por Agendar" en Vencidas vs Sin hora (REQ-UX-CAL-05)
  const tareasActivasBacklogRaw = useLiveQuery(
    () =>
      db.tareas
        .filter(
          (t) =>
            t.estado_tarea !== '04_Completado' &&
            t.estado_tarea !== '05_Archivado' &&
            !esElementoArchivado(t, 'tareas')
        )
        .toArray(),
    [],
    []
  );

  const hoyIsoActual = formatFechaIsoLocal(new Date());

  const { tareasVencidasReprogramar, tareasSinHora } = useMemo(
    () => clasificarTareasBacklog(tareasActivasBacklogRaw, hoyIsoActual),
    [tareasActivasBacklogRaw, hoyIsoActual]
  );

  const tareasPorAgendar = useMemo<TareaRecord[]>(
    () => [...tareasVencidasReprogramar, ...tareasSinHora],
    [tareasVencidasReprogramar, tareasSinHora]
  );

  // ============================================================================
  // LECTURA NO BLOQUEANTE DE EVENTOS EXTERNOS GOOGLE CALENDAR (REQ-FEAT-CAL-03 / CAL-06)
  // ============================================================================
  const [eventosExternosGcal, setEventosExternosGcal] = useState<GoogleCalendarExternalEvent[]>([]);
  const [gcalExternoEstado, setGcalExternoEstado] = useState<GcalExternoEstado>('idle');
  const cacheExternosRef = useRef<Map<string, GoogleCalendarExternalEvent[]>>(new Map());
  const inFlightRangeRef = useRef<string | null>(null);
  const manualRefreshPendingRef = useRef<boolean>(false);
  const syncBidireccionalEnCursoRef = useRef<boolean>(false);
  const [refreshTickGcal, setRefreshTickGcal] = useState(0);

  /**
   * Sincronización bidireccional explícita (REQ-FEAT-GCAL-SYNC-BIDIRECCIONAL-01):
   * - Paso A: Push retroactivo anti-duplicados con reconciliación `pmoId` (Interno -> Google Calendar).
   * - Paso B: Pull fresco de eventos externos en el rango visible (Google Calendar -> Interno).
   */
  const sincronizarGoogleCalendarBidireccional = useCallback(async (): Promise<ResultadoPushRetroactivoGcal> => {
    if (syncBidireccionalEnCursoRef.current) {
      return { ok: true, subidos: 0, reconciliados: 0, errores: 0 };
    }

    const rangeKey = `${inicioIso}::${finIso}`;
    syncBidireccionalEnCursoRef.current = true;
    cacheExternosRef.current.delete(rangeKey);
    inFlightRangeRef.current = rangeKey;
    setGcalExternoEstado('loading');

    try {
      // Paso A: Push retroactivo con pre-check remoto anti-duplicados
      const pushRes = await sincronizarPendientesHaciaGoogleCalendar();

      // Paso B: Pull de eventos externos del rango visible
      if (pushRes.offline) {
        setGcalExternoEstado('disconnected');
        return pushRes;
      }

      if (pushRes.requiereAuth) {
        setEventosExternosGcal([]);
        setGcalExternoEstado('disconnected');
        return pushRes;
      }

      const items = await listarEventosExternosGoogleCalendar(inicioIso, finIso);
      const estadoAuth = obtenerEstadoConexionGoogleCalendar();
      if (estadoAuth.conectado) {
        cacheExternosRef.current.set(rangeKey, items);
        setEventosExternosGcal(items);
        setGcalExternoEstado('connected');
      } else {
        setEventosExternosGcal([]);
        setGcalExternoEstado('disconnected');
      }

      return pushRes;
    } catch {
      const estadoAuth = obtenerEstadoConexionGoogleCalendar();
      setGcalExternoEstado(estadoAuth.conectado ? 'connected' : 'disconnected');
      return { ok: false, subidos: 0, reconciliados: 0, errores: 1 };
    } finally {
      syncBidireccionalEnCursoRef.current = false;
      if (inFlightRangeRef.current === rangeKey) {
        inFlightRangeRef.current = null;
      }
    }
  }, [inicioIso, finIso]);

  const recargarEventosExternos = useCallback(() => {
    void sincronizarGoogleCalendarBidireccional();
  }, [sincronizarGoogleCalendarBidireccional]);

  useEffect(() => {
    return suscribirEstadoGoogleCalendar((estado) => {
      if (estado.conectado) {
        cacheExternosRef.current.clear();
        inFlightRangeRef.current = null;
        setRefreshTickGcal((prev) => prev + 1);
      } else {
        cacheExternosRef.current.clear();
        inFlightRangeRef.current = null;
        setEventosExternosGcal([]);
        setGcalExternoEstado('disconnected');
      }
    });
  }, []);

  useEffect(() => {
    let cancelado = false;
    const rangeKey = `${inicioIso}::${finIso}`;
    const esManual = manualRefreshPendingRef.current;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      manualRefreshPendingRef.current = false;
      setGcalExternoEstado('disconnected');
      return;
    }

    // Evitar disparos duplicados concurrentes del mismo rango
    if (!esManual && inFlightRangeRef.current === rangeKey) {
      return;
    }

    const cached = cacheExternosRef.current.get(rangeKey);
    if (cached && !esManual) {
      setEventosExternosGcal(cached);
      setGcalExternoEstado('connected');
      return;
    }

    // Si no hay sesión activa y no es refresco manual explícito, no spamear requests
    const estadoPrevio = obtenerEstadoConexionGoogleCalendar();
    if (!estadoPrevio.conectado && !esManual) {
      setEventosExternosGcal([]);
      setGcalExternoEstado('disconnected');
      return;
    }

    manualRefreshPendingRef.current = false;
    inFlightRangeRef.current = rangeKey;
    setGcalExternoEstado('loading');

    const cargarExternos = async () => {
      if (esManual && !estadoPrevio.conectado) {
        await consultarEstadoGoogleCalendarBackend().catch(() => { });
      }
      return listarEventosExternosGoogleCalendar(inicioIso, finIso);
    };

    void cargarExternos()
      .then((items) => {
        if (cancelado) return;
        const estadoAuth = obtenerEstadoConexionGoogleCalendar();
        if (estadoAuth.conectado) {
          cacheExternosRef.current.set(rangeKey, items);
          setEventosExternosGcal(items);
          setGcalExternoEstado('connected');
        } else {
          setEventosExternosGcal([]);
          setGcalExternoEstado('disconnected');
        }
      })
      .finally(() => {
        if (inFlightRangeRef.current === rangeKey) {
          inFlightRangeRef.current = null;
        }
      });

    return () => {
      cancelado = true;
    };
  }, [inicioIso, finIso, refreshTickGcal]);

  // Mapa rápido de logs de cumplimiento por habito_id + fecha_registro
  const mapaLogsCumplimiento = useMemo(() => {
    const set = new Set<string>();
    for (const log of logsHabitosRango) {
      if (log.completado && log.habito_id && log.fecha_registro) {
        set.add(`${log.habito_id}::${normalizarFechaIso(log.fecha_registro)}`);
      }
    }
    return set;
  }, [logsHabitosRango]);

  // ============================================================================
  // NORMALIZACIÓN Y UNIFICACIÓN DE EVENTOS EN CalendarEventItem[]
  // ============================================================================
  const todosEventos = useMemo<CalendarEventItem[]>(() => {
    const items: CalendarEventItem[] = [];
    const fechasSet = new Set(fechas);

    // 1. TAREAS (con hora -> grilla horaria; sin hora -> franja All-Day)
    for (const t of tareasRango) {
      const fIso = normalizarFechaIso(t.fecha_programada);
      if (!fIso || !fechasSet.has(fIso)) continue;
      const conHora = tieneHoraExplicita(t.hora_inicio);
      const horaInicio = conHora ? normalizarHora24(t.hora_inicio, '09:00') : undefined;
      const durMin = Math.max(15, Math.round((Number(t.horas_estimadas) || 1) * 60));
      const horaFin = horaInicio ? sumarMinutosAHora(horaInicio, durMin) : undefined;
      const completado = t.estado_tarea === '04_Completado';

      items.push({
        id: `tarea:${t.id}:${fIso}`,
        sourceId: t.id,
        entidad: 'tarea',
        codigoLegado: t.codigo_legado || 'TAR',
        titulo: t.nombre_tarea_actividad || t.Nombre_Tarea_Actividad || 'Tarea sin título',
        subtitulo: t.proyecto_codigo ? `Proyecto ${t.proyecto_codigo}` : 'Tarea Kanban',
        fecha: fIso,
        horaInicio,
        horaFin,
        duracionMinutos: conHora ? durMin : undefined,
        allDay: !conHora,
        completado,
        prioridad: t.prioridad_eisenhower || t.Prioridad_Eisenhower,
        estado: t.estado_tarea,
        agendadoCalendar: t.agendado_calendar === 'Sí',
        rawRef: { kind: 'tarea', record: t }
      });
    }

    // 2. ACTIVIDADES PERSONALES Y HÁBITOS (proyectados por recurrencia RFC-5545)
    for (const act of actividadesActivas) {
      const esHabito =
        act.tipo_compromiso === 'HABITUAL' ||
        (Boolean(act.frecuencia_ciclo) && act.frecuencia_ciclo !== 'NINGUNA');
      const entidad: 'habito' | 'actividad' = esHabito ? 'habito' : 'actividad';
      const conHora = tieneHoraExplicita(act.hora_inicio);
      const horaInicio = conHora ? normalizarHora24(act.hora_inicio, '08:00') : undefined;
      const durMin = calcularDuracionActividadMinutos(act.duracion_horas);
      const horaFin = horaInicio ? sumarMinutosAHora(horaInicio, durMin) : undefined;
      const historialSet = new Set(
        Array.isArray(act.historial_fechas)
          ? act.historial_fechas.map((f) => normalizarFechaIso(f))
          : []
      );
      const ultimaComp = normalizarFechaIso(act.ultima_fecha_completado);

      for (const fechaIso of fechas) {
        const { visible, completadoEnFecha } = evaluarProyeccionActividadEnCalendario(
          act,
          fechaIso,
          mapaLogsCumplimiento,
          historialSet,
          ultimaComp
        );
        if (!visible) continue;

        items.push({
          id: `${entidad}:${act.id}:${fechaIso}`,
          sourceId: act.id,
          entidad,
          codigoLegado: act.codigo_legado || 'ACT',
          titulo: act.nombre_actividad || 'Actividad',
          subtitulo: esHabito
            ? `Hábito · Racha ${act.racha_actual || 0}d`
            : act.categoria_vida?.replace(/_/g, ' ') || 'Actividad Personal',
          fecha: fechaIso,
          horaInicio,
          horaFin,
          duracionMinutos: conHora ? durMin : undefined,
          allDay: !conHora,
          completado: completadoEnFecha,
          prioridad: undefined,
          estado: completadoEnFecha ? '04_Completado' : act.estado,
          agendadoCalendar: act.agendado_calendar === 'Sí',
          rawRef: esHabito
            ? { kind: 'habito', record: act }
            : { kind: 'actividad', record: act }
        });
      }
    }

    // 3. HITOS WBS (Franja All-Day / Hitos)
    for (const h of hitosRango) {
      const fIso = normalizarFechaIso(h.fecha_limite || h.fecha_limite_plan);
      if (!fIso || !fechasSet.has(fIso)) continue;
      const completado = h.estado === '03_Completado';
      items.push({
        id: `hito:${h.id}:${fIso}`,
        sourceId: h.id,
        entidad: 'hito',
        codigoLegado: h.codigo_legado || h.wbs_code || 'HIT',
        titulo: h.nombre_elemento || h.nombre_hito || h.Nombre_Elemento || 'Hito WBS',
        subtitulo: h.proyecto_codigo
          ? `WBS ${h.wbs_code || ''} · ${h.proyecto_codigo}`.trim()
          : `WBS ${h.wbs_code || 'Hito'}`,
        fecha: fIso,
        allDay: true,
        completado,
        estado: h.estado,
        rawRef: { kind: 'hito', record: h }
      });
    }

    // 3B. HITOS DE PLANES DE ACCIÓN & METAS (Franja All-Day / Hitos)
    const mapaMetasPorId = new Map(metasPlanesActivas.map((m) => [m.id, m]));
    for (const hp of hitosPlanesActivos) {
      const fIso = normalizarFechaIso(hp.fecha_objetivo);
      if (!fIso || !fechasSet.has(fIso)) continue;
      const metaPadre = mapaMetasPorId.get(hp.meta_id);
      items.push({
        id: `hito_plan:${hp.id}:${fIso}`,
        sourceId: hp.id,
        entidad: 'hito',
        codigoLegado: hp.codigo_legado || 'HIT-PLN',
        titulo: hp.titulo_hito || 'Hito de Plan',
        subtitulo: metaPadre ? `Plan · ${metaPadre.nombre_meta}` : 'Hito de Plan Estratégico',
        fecha: fIso,
        allDay: true,
        completado: Boolean(hp.completado),
        estado: hp.completado ? '03_Completado' : '01_Pendiente',
        rawRef: { kind: 'hito_plan', record: hp }
      });
    }

    for (const meta of metasPlanesActivas) {
      const fIso = normalizarFechaIso(meta.fecha_fin);
      if (!fIso || !fechasSet.has(fIso)) continue;
      const completado = meta.estado === '03_Completado';
      items.push({
        id: `meta_plan:${meta.id}:${fIso}`,
        sourceId: meta.id,
        entidad: 'hito',
        codigoLegado: meta.codigo_legado || 'MET',
        titulo: `Meta: ${meta.nombre_meta}`,
        subtitulo: `Fecha objetivo · ${meta.categoria_vida.replace(/_/g, ' ')}`,
        fecha: fIso,
        allDay: true,
        completado,
        estado: meta.estado,
        rawRef: { kind: 'meta_plan', record: meta }
      });
    }

    // 4. GASTOS Y CUOTAS (Vencimientos financieros -> All-Day)
    for (const c of cuotasRango) {
      const fIso = normalizarFechaIso(c.fecha_vencimiento);
      if (!fIso || !fechasSet.has(fIso)) continue;
      const estadoUpper = String(c.estado_cuota || '').toUpperCase();
      const completado = estadoUpper === 'PAGADO' || estadoUpper === 'PAGADA';
      const montoTxt = formatearMontoMoneda(Number(c.monto_cuota || 0), c.moneda || 'PEN');
      items.push({
        id: `cuota:${c.id}:${fIso}`,
        sourceId: c.id,
        entidad: 'gasto',
        codigoLegado: c.codigo_legado || 'CUO',
        titulo: `Cuota ${c.numero_cuota}/${c.total_cuotas} · ${c.entidad_financiera}`,
        subtitulo: `Vencimiento · ${montoTxt}`,
        fecha: fIso,
        allDay: true,
        completado,
        estado: c.estado_cuota,
        agendadoCalendar: true,
        rawRef: { kind: 'cuota', record: c }
      });
    }

    // 4B. TARJETAS DE CRÉDITO (Corte TC y Vencimiento Pago TC -> All-Day no arrastrables)
    const eventosTarjetas = generarEventosTarjetasEnRango({
      cuentas: cuentasFinancieras,
      gastos: gastosRango,
      ingresos: ingresosRango,
      cuotas: cuotasRango,
      transferencias: transferenciasFinancieras,
      fechaInicio: inicioIso,
      fechaFin: finIso
    });
    for (const evTc of eventosTarjetas) {
      if (!fechasSet.has(evTc.fecha)) continue;
      items.push({
        id: evTc.id,
        sourceId: evTc.cuentaId,
        entidad: 'gasto',
        codigoLegado: evTc.codigoLegado,
        titulo: evTc.titulo,
        subtitulo: evTc.tipoEvento === 'PAGO_TC' ? 'Vencimiento Pago TC' : 'Cierre de Ciclo TC',
        fecha: evTc.fecha,
        allDay: true,
        completado: false,
        estado: evTc.tipoEvento,
        rawRef: { kind: 'tarjeta_tc', record: evTc }
      });
    }

    for (const g of gastosRango) {
      const fIso = normalizarFechaIso(g.fecha_gasto);
      if (!fIso || !fechasSet.has(fIso)) continue;
      const completado = g.estado_pago === 'PAGADO';
      const montoTxt = formatearMontoMoneda(
        Number(g.monto_original ?? g.monto_pen ?? 0),
        g.moneda_original || 'PEN'
      );
      const proyeccion = proyectarFinanzaEnCalendario(g);
      items.push({
        id: `gasto:${g.id}:${fIso}`,
        sourceId: g.id,
        entidad: 'gasto',
        codigoLegado: g.codigo_legado || 'GAS',
        titulo: g.descripcion_gasto || g.categoria_gasto || 'Gasto programado',
        subtitulo: `Egreso · ${montoTxt}`,
        fecha: fIso,
        horaInicio: proyeccion.horaInicio,
        horaFin: proyeccion.horaFin,
        duracionMinutos: proyeccion.duracionMinutos,
        allDay: proyeccion.allDay,
        completado,
        estado: g.estado_pago,
        agendadoCalendar:
          g.agendado_calendar === 'Sí' ||
          Boolean(g.agendar_calendar) ||
          Boolean(g.id_evento_calendar),
        rawRef: { kind: 'gasto', record: g }
      });
    }

    // 5. INGRESOS (Bloque horario si posee hora_inicio; fallback All-Day si no tiene)
    for (const ing of ingresosRango) {
      const fIso = normalizarFechaIso(ing.fecha_ingreso);
      if (!fIso || !fechasSet.has(fIso)) continue;
      const completado = ing.estado_cobro === 'COBRADO';
      const montoTxt = formatearMontoMoneda(
        Number(ing.monto_original ?? ing.monto_pen ?? 0),
        ing.moneda_original || 'PEN'
      );
      const proyeccion = proyectarFinanzaEnCalendario(ing);
      items.push({
        id: `ingreso:${ing.id}:${fIso}`,
        sourceId: ing.id,
        entidad: 'ingreso',
        codigoLegado: ing.codigo_legado || 'ING',
        titulo: ing.descripcion_ingreso || ing.categoria_ingreso || 'Ingreso programado',
        subtitulo: `Ingreso · ${montoTxt}`,
        fecha: fIso,
        horaInicio: proyeccion.horaInicio,
        horaFin: proyeccion.horaFin,
        duracionMinutos: proyeccion.duracionMinutos,
        allDay: proyeccion.allDay,
        completado,
        estado: ing.estado_cobro,
        agendadoCalendar:
          ing.agendado_calendar === 'Sí' ||
          Boolean(ing.agendar_calendar) ||
          Boolean(ing.id_evento_calendar),
        rawRef: { kind: 'ingreso', record: ing }
      });
    }

    // 6. EVENTOS EXTERNOS GOOGLE CALENDAR (Solo-Lectura deduplicado)
    for (const ext of eventosExternosGcal) {
      if (!ext.fecha || !fechasSet.has(ext.fecha)) continue;
      items.push({
        id: `externo_gcal:${ext.id}:${ext.fecha}`,
        sourceId: ext.id,
        entidad: 'externo_gcal',
        codigoLegado: 'GCAL',
        titulo: ext.summary,
        subtitulo: ext.location || 'Google Calendar',
        fecha: ext.fecha,
        horaInicio: ext.horaInicio,
        horaFin: ext.horaFin,
        duracionMinutos: ext.duracionMinutos,
        allDay: ext.allDay,
        completado: false,
        estado: ext.status || 'confirmed',
        agendadoCalendar: true,
        rawRef: { kind: 'externo_gcal', record: ext }
      });
    }

    return items;
  }, [
    fechas,
    tareasRango,
    actividadesActivas,
    metasPlanesActivas,
    hitosPlanesActivos,
    cuotasRango,
    hitosRango,
    gastosRango,
    ingresosRango,
    mapaLogsCumplimiento,
    eventosExternosGcal
  ]);

  // Ocultamiento optimista en 0ms para entidades en búfer UndoDelete (REQ-FIX-SYNC-3WAY-01)
  const undoDeleteCtx = useContext(UndoDeleteContext);
  const estaOcultoUndo = undoDeleteCtx?.estaOculto;

  // Aplicar filtros activos por tipo de entidad + exclusión optimista UndoDelete
  const eventosVisibles = useMemo(
    () =>
      todosEventos.filter(
        (ev) =>
          filtrosEntidad[ev.entidad] &&
          (!estaOcultoUndo || (!estaOcultoUndo(ev.sourceId) && !estaOcultoUndo(ev.codigoLegado)))
      ),
    [todosEventos, filtrosEntidad, estaOcultoUndo]
  );

  // Carga diaria comprometida vs capacidad base (8h) (REQ-FEAT-CAL-03)
  const cargaDiariaPorFecha = useMemo(
    () => calcularCargaDiariaPorFecha(fechas, eventosVisibles, 8),
    [fechas, eventosVisibles]
  );

  // Agrupación por fecha para acceso O(1) en grillas (Semana, Día, Mes y Agenda Móvil)
  const eventosPorFecha = useMemo(() => {
    const mapa = new Map<
      string,
      { allDay: CalendarEventItem[]; timed: PositionedCalendarEvent[] }
    >();
    for (const f of fechas) {
      mapa.set(f, { allDay: [], timed: [] });
    }

    const timedPorDia = new Map<string, CalendarEventItem[]>();
    for (const ev of eventosVisibles) {
      const bucket = mapa.get(ev.fecha);
      if (!bucket) continue;
      if (ev.allDay) {
        bucket.allDay.push(ev);
      } else {
        const list = timedPorDia.get(ev.fecha) || [];
        list.push(ev);
        timedPorDia.set(ev.fecha, list);
      }
    }

    for (const [fechaIso, list] of timedPorDia.entries()) {
      const bucket = mapa.get(fechaIso);
      if (bucket) {
        bucket.timed = calcularLayoutSolapados(list);
      }
    }

    return mapa;
  }, [fechas, eventosVisibles]);

  // ============================================================================
  // STACK DE DESHACER (UNDO CTRL+Z, MÁXIMO 20 OPERACIONES) (REQ-FEAT-CAL-07)
  // ============================================================================
  const undoStackRef = useRef<CalendarUndoEntry[]>([]);
  const [undoStackSize, setUndoStackSize] = useState(0);

  const pushUndoEntry = useCallback((entry: CalendarUndoEntry) => {
    const next = [...undoStackRef.current.slice(-(MAX_UNDO_STACK - 1)), entry];
    undoStackRef.current = next;
    setUndoStackSize(next.length);
  }, []);

  const deshacerUltimaAccion = useCallback(async (): Promise<{
    ok: boolean;
    mensaje?: string;
  }> => {
    if (undoStackRef.current.length === 0) {
      return { ok: false };
    }
    const stackCopia = [...undoStackRef.current];
    const ultimo = stackCopia.pop();
    if (!ultimo) return { ok: false };

    undoStackRef.current = stackCopia;
    setUndoStackSize(stackCopia.length);

    const ok = await aplicarUndoEntryLocal(ultimo);
    return ok ? { ok: true, mensaje: ultimo.etiqueta } : { ok: false };
  }, []);

  // Toggle rápido de completado en Dexie + Undo + sincronización en segundo plano
  const toggleCompletarEvento = useCallback(
    async (item: CalendarEventItem): Promise<boolean> => {
      const nowIso = new Date().toISOString();
      const hoyIso = formatFechaIsoLocal(new Date());

      try {
        if (item.rawRef.kind === 'tarea') {
          const prevRec = (await db.tareas.get(item.sourceId)) ?? item.rawRef.record;
          pushUndoEntry({
            entidad: 'tarea',
            id: item.sourceId,
            etiqueta: `Estado de ${prevRec.codigo_legado || item.codigoLegado}`,
            snapshot: {
              fecha_programada: prevRec.fecha_programada,
              hora_inicio: prevRec.hora_inicio,
              horas_estimadas: prevRec.horas_estimadas,
              estado_tarea: prevRec.estado_tarea,
              fecha_completado: prevRec.fecha_completado
            }
          });

          const nuevoEstado = item.completado ? '02_Por_Hacer' : '04_Completado';
          await db.tareas.update(item.sourceId, {
            estado_tarea: nuevoEstado,
            fecha_completado: nuevoEstado === '04_Completado' ? hoyIso : undefined,
            updated_at: nowIso,
            sync_status: 'pending'
          });
        } else if (item.rawRef.kind === 'habito' || item.rawRef.kind === 'actividad') {
          const prevAct =
            (await db.actividades_personales.get(item.sourceId)) ?? item.rawRef.record;
          pushUndoEntry({
            entidad: item.rawRef.kind,
            id: item.sourceId,
            etiqueta: `Estado de ${prevAct.codigo_legado || item.codigoLegado}`,
            snapshot: {
              fecha_programada: prevAct.fecha_programada,
              hora_inicio: prevAct.hora_inicio,
              duracion_horas: prevAct.duracion_horas,
              estado: prevAct.estado,
              racha_actual: prevAct.racha_actual,
              ultima_fecha_completado: prevAct.ultima_fecha_completado,
              proxima_fecha_programada: prevAct.proxima_fecha_programada,
              historial_fechas: prevAct.historial_fechas ? [...prevAct.historial_fechas] : undefined
            }
          });

          await completarActividadPersonalLocal(item.rawRef.record, !item.completado);
        } else if (item.rawRef.kind === 'hito') {
          const nuevoEstado = item.completado ? '01_Pendiente' : '03_Completado';
          await db.hitos_wbs.update(item.sourceId, {
            estado: nuevoEstado,
            fecha_real_fin: nuevoEstado === '03_Completado' ? hoyIso : undefined,
            updated_at: nowIso,
            sync_status: 'pending'
          });
        } else if (item.rawRef.kind === 'hito_plan') {
          await conmutarHitoPlanLocal(item.sourceId, !item.completado);
        } else if (item.rawRef.kind === 'meta_plan') {
          const nuevoEstado = item.completado ? '02_En_Progreso' : '03_Completado';
          await db.metas_planes.update(item.sourceId, {
            estado: nuevoEstado,
            updated_at: nowIso,
            sync_status: 'pending'
          });
        } else if (item.rawRef.kind === 'cuota') {
          const nuevoEstado = item.completado ? 'PENDIENTE' : 'PAGADO';
          await db.cuotas.update(item.sourceId, {
            estado_cuota: nuevoEstado,
            updated_at: nowIso,
            sync_status: 'pending'
          });
        } else if (item.rawRef.kind === 'gasto') {
          const prevGasto = (await db.gastos.get(item.sourceId)) ?? item.rawRef.record;
          pushUndoEntry({
            entidad: 'gasto',
            id: item.sourceId,
            etiqueta: `Estado de ${prevGasto.codigo_legado || item.codigoLegado}`,
            propagarGcal: false,
            snapshot: {
              fecha_gasto: prevGasto.fecha_gasto,
              hora_inicio: prevGasto.hora_inicio,
              estado_pago: prevGasto.estado_pago,
              fecha_ejecucion_real: prevGasto.fecha_ejecucion_real
            }
          });
          const nuevoEstado = item.completado ? 'PENDIENTE' : 'PAGADO';
          await db.gastos.update(item.sourceId, {
            estado_pago: nuevoEstado,
            fecha_ejecucion_real: nuevoEstado === 'PAGADO' ? hoyIso : undefined,
            updated_at: nowIso,
            sync_status: 'pending'
          });
        } else if (item.rawRef.kind === 'ingreso') {
          const prevIngreso = (await db.ingresos.get(item.sourceId)) ?? item.rawRef.record;
          pushUndoEntry({
            entidad: 'ingreso',
            id: item.sourceId,
            etiqueta: `Estado de ${prevIngreso.codigo_legado || item.codigoLegado}`,
            propagarGcal: false,
            snapshot: {
              fecha_ingreso: prevIngreso.fecha_ingreso,
              hora_inicio: prevIngreso.hora_inicio,
              estado_cobro: prevIngreso.estado_cobro,
              fecha_ejecucion_real: prevIngreso.fecha_ejecucion_real
            }
          });
          const nuevoEstado = item.completado ? 'PENDIENTE' : 'COBRADO';
          await db.ingresos.update(item.sourceId, {
            estado_cobro: nuevoEstado,
            fecha_ejecucion_real: nuevoEstado === 'COBRADO' ? hoyIso : undefined,
            updated_at: nowIso,
            sync_status: 'pending'
          });
        }

        void syncManager.sincronizarTodo().catch(() => { });
        return true;
      } catch (err) {
        console.error('[useCalendarEngine] Error al actualizar estado del evento:', err);
        return false;
      }
    },
    [pushUndoEntry]
  );

  // Reprogramación optimista en Dexie por Drag & Drop o Resize + Undo + Propagación GCal (REQ-FEAT-CAL-02 / CAL-07)
  const reprogramarEvento = useCallback(
    async (
      evento: CalendarEventItem,
      nuevaFecha: string,
      nuevaHoraInicio: string,
      nuevaDuracionMinutos?: number
    ): Promise<boolean> => {
      const fechaNorm = normalizarFechaIso(nuevaFecha);
      if (!fechaNorm) return false;

      const inicioMin = horaAMinutos(nuevaHoraInicio);
      const durBase = nuevaDuracionMinutos ?? evento.duracionMinutos ?? 60;
      const rangoCalc = calcularRangoReprogramado(inicioMin, durBase);
      const nowIso = new Date().toISOString();
      const esSoloResize =
        fechaNorm === evento.fecha && rangoCalc.horaInicio === evento.horaInicio;

      try {
        if (evento.rawRef.kind === 'tarea') {
          const prevRec = (await db.tareas.get(evento.sourceId)) ?? evento.rawRef.record;
          pushUndoEntry({
            entidad: 'tarea',
            id: evento.sourceId,
            etiqueta: `${esSoloResize ? 'Duración' : 'Reprogramación'} de ${prevRec.codigo_legado || evento.codigoLegado}`,
            snapshot: {
              fecha_programada: prevRec.fecha_programada,
              hora_inicio: prevRec.hora_inicio,
              horas_estimadas: prevRec.horas_estimadas,
              estado_tarea: prevRec.estado_tarea,
              fecha_completado: prevRec.fecha_completado
            }
          });

          await db.tareas.update(evento.sourceId, {
            fecha_programada: fechaNorm,
            hora_inicio: rangoCalc.horaInicio,
            horas_estimadas: rangoCalc.horasDecimal,
            updated_at: nowIso,
            sync_status: 'pending'
          });

          const tareaActualizada: TareaRecord = {
            ...prevRec,
            fecha_programada: fechaNorm,
            hora_inicio: rangoCalc.horaInicio,
            horas_estimadas: rangoCalc.horasDecimal,
            updated_at: nowIso,
            sync_status: 'pending'
          };
          void propagarCambioAGoogleCalendar('tarea', tareaActualizada);
        } else if (evento.rawRef.kind === 'actividad' || evento.rawRef.kind === 'habito') {
          const prevAct =
            (await db.actividades_personales.get(evento.sourceId)) ?? evento.rawRef.record;
          pushUndoEntry({
            entidad: evento.rawRef.kind,
            id: evento.sourceId,
            etiqueta: `${esSoloResize ? 'Duración' : 'Reprogramación'} de ${prevAct.codigo_legado || evento.codigoLegado}`,
            snapshot: {
              fecha_programada: prevAct.fecha_programada,
              hora_inicio: prevAct.hora_inicio,
              duracion_horas: prevAct.duracion_horas,
              estado: prevAct.estado,
              racha_actual: prevAct.racha_actual,
              ultima_fecha_completado: prevAct.ultima_fecha_completado,
              proxima_fecha_programada: prevAct.proxima_fecha_programada,
              historial_fechas: prevAct.historial_fechas ? [...prevAct.historial_fechas] : undefined
            }
          });

          const esMicroPreservado =
            !esSoloResize &&
            (Number(prevAct.duracion_horas) || 0) <= 0 &&
            (nuevaDuracionMinutos === undefined || nuevaDuracionMinutos <= 1);
          const duracionHorasFinal = esMicroPreservado ? 0 : rangoCalc.horasDecimal;

          await db.actividades_personales.update(evento.sourceId, {
            fecha_programada: fechaNorm,
            hora_inicio: rangoCalc.horaInicio,
            duracion_horas: duracionHorasFinal,
            updated_at: nowIso,
            sync_status: 'pending'
          });

          const actActualizada: ActividadPersonal = {
            ...prevAct,
            fecha_programada: fechaNorm,
            hora_inicio: rangoCalc.horaInicio,
            duracion_horas: duracionHorasFinal,
            updated_at: nowIso,
            sync_status: 'pending'
          };
          void propagarCambioAGoogleCalendar(evento.rawRef.kind, actActualizada);
        } else if (evento.rawRef.kind === 'gasto') {
          const prevGasto = (await db.gastos.get(evento.sourceId)) ?? evento.rawRef.record;
          pushUndoEntry({
            entidad: 'gasto',
            id: evento.sourceId,
            etiqueta: `Reprogramación de ${prevGasto.codigo_legado || evento.codigoLegado}`,
            propagarGcal: true,
            snapshot: {
              fecha_gasto: prevGasto.fecha_gasto,
              hora_inicio: prevGasto.hora_inicio,
              estado_pago: prevGasto.estado_pago,
              fecha_ejecucion_real: prevGasto.fecha_ejecucion_real
            }
          });
          return reprogramarFinanzaLocal('gasto', evento.sourceId, fechaNorm, rangoCalc.horaInicio);
        } else if (evento.rawRef.kind === 'ingreso') {
          const prevIngreso = (await db.ingresos.get(evento.sourceId)) ?? evento.rawRef.record;
          pushUndoEntry({
            entidad: 'ingreso',
            id: evento.sourceId,
            etiqueta: `Reprogramación de ${prevIngreso.codigo_legado || evento.codigoLegado}`,
            propagarGcal: true,
            snapshot: {
              fecha_ingreso: prevIngreso.fecha_ingreso,
              hora_inicio: prevIngreso.hora_inicio,
              estado_cobro: prevIngreso.estado_cobro,
              fecha_ejecucion_real: prevIngreso.fecha_ejecucion_real
            }
          });
          return reprogramarFinanzaLocal('ingreso', evento.sourceId, fechaNorm, rangoCalc.horaInicio);
        } else {
          return false;
        }

        void syncManager.sincronizarTodo().catch(() => { });
        return true;
      } catch (err) {
        console.error('[useCalendarEngine] Error al reprogramar evento:', err);
        return false;
      }
    },
    [pushUndoEntry]
  );

  // Agendar tarea desde el panel lateral "Por Agendar" hacia un bloque horario + Undo + GCal (REQ-FEAT-CAL-02 / CAL-07)
  const agendarTareaDesdeBacklog = useCallback(
    async (
      tareaId: string,
      fecha: string,
      horaInicio: string,
      duracionMinutos?: number
    ): Promise<boolean> => {
      const fechaNorm = normalizarFechaIso(fecha);
      if (!tareaId || !fechaNorm) return false;

      try {
        const tareaActual = await db.tareas.get(tareaId);
        if (!tareaActual) return false;

        pushUndoEntry({
          entidad: 'tarea',
          id: tareaId,
          etiqueta: `Agendar ${tareaActual.codigo_legado || 'tarea'}`,
          snapshot: {
            fecha_programada: tareaActual.fecha_programada,
            hora_inicio: tareaActual.hora_inicio,
            horas_estimadas: tareaActual.horas_estimadas,
            estado_tarea: tareaActual.estado_tarea,
            fecha_completado: tareaActual.fecha_completado
          }
        });

        const duracionBase =
          duracionMinutos ??
          Math.max(30, Math.round((Number(tareaActual.horas_estimadas) || 1) * 60));
        const rangoCalc = calcularRangoReprogramado(horaAMinutos(horaInicio), duracionBase);
        const nowIso = new Date().toISOString();

        await db.tareas.update(tareaId, {
          fecha_programada: fechaNorm,
          hora_inicio: rangoCalc.horaInicio,
          horas_estimadas: rangoCalc.horasDecimal,
          agendado_calendar: 'Sí',
          updated_at: nowIso,
          sync_status: 'pending'
        });

        const tareaActualizada: TareaRecord = {
          ...tareaActual,
          fecha_programada: fechaNorm,
          hora_inicio: rangoCalc.horaInicio,
          horas_estimadas: rangoCalc.horasDecimal,
          agendado_calendar: 'Sí',
          updated_at: nowIso,
          sync_status: 'pending'
        };
        void propagarCambioAGoogleCalendar('tarea', tareaActualizada);
        void syncManager.sincronizarTodo().catch(() => { });
        return true;
      } catch (err) {
        console.error('[useCalendarEngine] Error al agendar tarea desde backlog:', err);
        return false;
      }
    },
    [pushUndoEntry]
  );

  // Creación rápida de las 4 entidades desde el Calendario (REQ-FEAT-CAL-02 / REQ-FIX-CAL-INTERNO-GCAL-01)
  const crearEventoRapido = useCallback(
    async (params: QuickCreateCalendarParams): Promise<QuickCreateCalendarResult> => {
      return crearEventoRapidoLocal(params);
    },
    []
  );

  // Devolver tarea agendada a "Por Agendar" limpiando su hora_inicio + Undo (REQ-UX-CAL-05 / CAL-07)
  const devolverTareaABacklog = useCallback(
    async (tareaId: string): Promise<boolean> => {
      if (!tareaId) return false;
      const tareaActual = await db.tareas.get(tareaId);
      if (tareaActual) {
        pushUndoEntry({
          entidad: 'tarea',
          id: tareaId,
          etiqueta: `Devolver ${tareaActual.codigo_legado || 'tarea'} a Por Agendar`,
          snapshot: {
            fecha_programada: tareaActual.fecha_programada,
            hora_inicio: tareaActual.hora_inicio,
            horas_estimadas: tareaActual.horas_estimadas,
            estado_tarea: tareaActual.estado_tarea,
            fecha_completado: tareaActual.fecha_completado
          }
        });
      }
      return devolverTareaABacklogLocal(tareaId);
    },
    [pushUndoEntry]
  );

  return {
    fechaAncla,
    vista,
    setVista,
    rango,
    filtrosEntidad,
    toggleFiltroEntidad,
    resetFiltros,
    irAHoy,
    irAnterior,
    irSiguiente,
    irAFecha: seleccionarFecha,
    seleccionarFecha,
    todosEventos,
    eventosVisibles,
    eventosPorFecha,
    tareasPorAgendar,
    tareasVencidasReprogramar,
    tareasSinHora,
    cargaDiariaPorFecha,
    gcalExternoEstado,
    recargarEventosExternos,
    sincronizarGoogleCalendarBidireccional,
    puedeDeshacer: undoStackSize > 0,
    deshacerUltimaAccion,
    toggleCompletarEvento,
    reprogramarEvento,
    agendarTareaDesdeBacklog,
    devolverTareaABacklog,
    crearEventoRapido
  };
}
