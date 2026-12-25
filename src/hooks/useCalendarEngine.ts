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
import { db, guardarConfiguracion, registrarTombstone } from '../db/db';
import { UndoDeleteContext } from '../context/UndoDeleteContext';
import { syncManager } from '../services/syncManager';
import {
  completarActividadPersonalLocal,
  editarActividadConAlcance
} from '../services/habitosService';
import { conmutarHitoPlanLocal } from '../services/metasService';
import { actualizarTarea, crearTarea } from '../services/tareasService';
import { actualizarGasto, crearGastoDetallado } from '../services/gastosService';
import { actualizarIngreso, crearIngresoDetallado } from '../services/ingresosService';
import { conciliarCuotaConGasto, revertirCuotaYGasto } from '../services/cuotasService';
import {
  CALENDARIO_CONFIG_KEY,
  normalizarPreferenciasCalendario,
  type CalendarioPreferenciasConfig
} from '../utils/calendarConfigHelpers';
import {
  calcularMontoPenPorMoneda,
  normalizarMonedaProyecto,
  type MonedaProyecto
} from '../utils/monedaHelpers';
import {
  generarEventosTarjetasEnRango,
  type EventoTarjetaCalendario
} from '../utils/tarjetasCalendarioHelpers';
import {
  construirMarcadoresEjecucionReal,
  type MarcadorEjecucionReal
} from '../utils/calendarMarcadoresHelpers';

export type { MarcadorEjecucionReal };
import {
  actualizarEventoExternoGoogleCalendar,
  consultarEstadoGoogleCalendarBackend,
  crearEventoExternoGoogleCalendar,
  eliminarEventoExternoGoogleCalendar,
  listarEventosExternosGoogleCalendar,
  obtenerEstadoConexionGoogleCalendar,
  obtenerGoogleEventId,
  obtenerTokenGoogleCalendar,
  reconciliarCambiosRemotosPmoDesdeGoogleCalendar,
  sincronizarActividadCalendar,
  sincronizarCreacionCalendar,
  sincronizarEliminacionCalendar,
  sincronizarGastoCalendar,
  sincronizarIngresoCalendar,
  sincronizarPendientesHaciaGoogleCalendar,
  sincronizarTareaCalendar,
  suscribirEstadoGoogleCalendar,
  type GoogleCalendarExternalEvent,
  type PayloadActualizarEventoExternoGCal,
  type PayloadCrearEventoExternoGCal,
  type ResultadoCalendarSync,
  type ResultadoPushRetroactivoGcal
} from '../services/calendarSyncService';
import {
  esElementoArchivado,
  generarCodigoCorrelativoSeguro,
  validarDoDSubtareas
} from '../utils/entityNormalizer';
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
  IngresoRecord,
  HabitoLogRecord,
  AlcanceRecurrencia,
  RegistroSuenoRecord,
  SiestaRecord,
  PlanSuenoConfig
} from '../types';
import {
  normalizarPlanSuenoConfig,
  SUENO_CONFIG_KEY
} from '../utils/suenoConfigHelpers';
import { resolverRegistroEfectivoPorFecha } from '../utils/suenoHelpers';
import { desplazarFechaIso } from '../utils/suenoUiHelpers';
import {
  construirEventosSiestaCalendario,
  construirFranjasSuenoCalendario,
  type FranjaSuenoCalendario
} from '../utils/calendarSuenoHelpers';

export type CalendarEntityType =
  | 'tarea'
  | 'actividad'
  | 'habito'
  | 'hito'
  | 'gasto'
  | 'ingreso'
  | 'externo_gcal'
  | 'sueno';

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
  | { kind: 'externo_gcal'; record: GoogleCalendarExternalEvent }
  | { kind: 'sueno_siesta'; record: RegistroSuenoRecord; siesta: SiestaRecord };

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
  createdId?: string;
  codigoLegado?: string;
  calendarResult?: ResultadoCalendarSync;
}

export interface ToggleCompletarEventoOpciones {
  forzarDoD?: boolean;
}

export interface ToggleCompletarEventoResult {
  ok: boolean;
  bloqueadoDoD?: boolean;
  subtareasPendientes?: number;
  subtareasTotal?: number;
  noCompletable?: boolean;
}

export interface ReprogramarEventoResult {
  ok: boolean;
  requiereAlcance?: boolean;
}

export function esActividadRecurrenteCalendario(act?: Partial<ActividadPersonal> | null): boolean {
  if (!act) return false;
  const freq = String(act.frecuencia_ciclo || '').trim().toUpperCase();
  const tieneFreq = Boolean(freq && freq !== 'NINGUNA' && freq !== 'PUNTUAL');
  const tieneRegla = Boolean(act.regla_repeticion && act.regla_repeticion.trim() !== '');
  const esHabitual = act.tipo_compromiso === 'HABITUAL';
  return tieneFreq || tieneRegla || esHabitual;
}

export interface TareaUndoSnapshot {
  fecha_programada?: string;
  hora_inicio?: string;
  horas_estimadas?: number;
  estado_tarea: TareaRecord['estado_tarea'];
  fecha_completado?: string;
  hora_completado?: string;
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
  fechaOcurrencia?: string;
  logPrevio?: HabitoLogRecord | null;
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

export interface CuotaUndoSnapshot {
  estado_cuota: CuotaRecord['estado_cuota'];
}

export interface HitoUndoSnapshot {
  estado: HitoWbsRecord['estado'];
  fecha_real_fin?: string;
}

export interface HitoPlanUndoSnapshot {
  completado: boolean;
}

export interface MetaPlanUndoSnapshot {
  estado: MetaPlanRecord['estado'];
}

export type CalendarUndoEntry =
  | {
    accion?: 'restaurar';
    entidad: 'tarea';
    id: string;
    etiqueta: string;
    snapshot: TareaUndoSnapshot;
  }
  | {
    accion?: 'restaurar';
    entidad: 'actividad' | 'habito';
    id: string;
    etiqueta: string;
    snapshot: ActividadUndoSnapshot;
  }
  | {
    accion?: 'restaurar';
    entidad: 'gasto';
    id: string;
    etiqueta: string;
    snapshot: GastoUndoSnapshot;
    propagarGcal?: boolean;
  }
  | {
    accion?: 'restaurar';
    entidad: 'ingreso';
    id: string;
    etiqueta: string;
    snapshot: IngresoUndoSnapshot;
    propagarGcal?: boolean;
  }
  | {
    accion?: 'restaurar';
    entidad: 'cuota';
    id: string;
    etiqueta: string;
    snapshot: CuotaUndoSnapshot;
  }
  | {
    accion?: 'restaurar';
    entidad: 'hito';
    id: string;
    etiqueta: string;
    snapshot: HitoUndoSnapshot;
  }
  | {
    accion?: 'restaurar';
    entidad: 'hito_plan';
    id: string;
    etiqueta: string;
    snapshot: HitoPlanUndoSnapshot;
  }
  | {
    accion?: 'restaurar';
    entidad: 'meta_plan';
    id: string;
    etiqueta: string;
    snapshot: MetaPlanUndoSnapshot;
  }
  | {
    accion?: 'restaurar';
    entidad: 'externo_gcal';
    id: string;
    etiqueta: string;
    snapshot: {
      titulo: string;
      fecha: string;
      horaInicio?: string;
      duracionMinutos?: number;
      allDay?: boolean;
      descripcion?: string;
      ubicacion?: string;
      etag?: string;
    };
  }
  | {
    accion: 'crear';
    entidad: 'tarea' | 'actividad' | 'gasto' | 'ingreso';
    id: string;
    etiqueta: string;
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
  externo_gcal: true,
  sueno: true
};

// Constantes estables de fallback vacío para evitar nuevas referencias `[]` en hidratación (REQ-FLUIDEZ-04)
const EMPTY_TAREAS: TareaRecord[] = [];
const EMPTY_ACTIVIDADES: ActividadPersonal[] = [];
const EMPTY_METAS_PLANES: MetaPlanRecord[] = [];
const EMPTY_HITOS_PLAN: HitoPlanRecord[] = [];
const EMPTY_CUOTAS: CuotaRecord[] = [];
const EMPTY_LOGS_HABITO: HabitoLogRecord[] = [];
const EMPTY_HITOS_WBS: HitoWbsRecord[] = [];
const EMPTY_GASTOS: GastoRecord[] = [];
const EMPTY_INGRESOS: IngresoRecord[] = [];
const EMPTY_REGISTROS_SUENO: RegistroSuenoRecord[] = [];
const EMPTY_CUENTAS_FINANCIERAS: import('../types').CuentaFinancieraRecord[] = [];
const EMPTY_TRANSFERENCIAS_FINANCIERAS: import('../types').TransferenciaFinancieraRecord[] = [];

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
 * Construye los mapas de indexación de `habito_cumplimiento_logs` (REQ-CALENDARIO-08):
 * - `mapaLogsCumplimiento`: indexado estrictamente por `fecha_programada_original` (fallback `fecha_registro`).
 * - `fechasEjecucionDesfasadas`: registra `${habito_id}::${fecha_registro}` cuando la ejecución ocurrió
 *   en una fecha distinta a `fecha_programada_original`, impidiendo proyectar o marcar el día de ejecución.
 */
export function construirMapasLogsCumplimiento(logs: readonly HabitoLogRecord[]): {
  mapaLogsCumplimiento: Set<string>;
  fechasEjecucionDesfasadas: Set<string>;
} {
  const mapaLogsCumplimiento = new Set<string>();
  const fechasEjecucionDesfasadas = new Set<string>();

  for (const log of logs || []) {
    if (!log || !log.completado || !log.habito_id) continue;
    const fOrig = normalizarFechaIso(log.fecha_programada_original);
    const fReg = normalizarFechaIso(log.fecha_registro);
    const fechaClave = fOrig || fReg;
    if (fechaClave) {
      mapaLogsCumplimiento.add(`${log.habito_id}::${fechaClave}`);
    }
    if (fOrig && fReg && fOrig !== fReg) {
      fechasEjecucionDesfasadas.add(`${log.habito_id}::${fReg}`);
    }
  }

  return { mapaLogsCumplimiento, fechasEjecucionDesfasadas };
}

/**
 * Evalúa si una actividad o hábito debe proyectarse en `fechaIso` dentro del Calendario Interno.
 * REQ-CALENDARIO-08: Proyección estricta por fecha programada (cero desplazamientos/duplicados
 * hacia la fecha de ejecución real y cero desapariciones al completar antes o después de tiempo).
 */
export function evaluarProyeccionActividadEnCalendario(
  act: ActividadPersonal,
  fechaIso: string,
  mapaLogsCumplimiento: ReadonlySet<string>,
  historialSet: ReadonlySet<string>,
  _ultimaCompIso: string,
  fechasEjecucionDesfasadas?: ReadonlySet<string>
): { visible: boolean; completadoEnFecha: boolean } {
  const esHabito =
    act.tipo_compromiso === 'HABITUAL' ||
    (Boolean(act.frecuencia_ciclo) && act.frecuencia_ciclo !== 'NINGUNA');

  const claveFecha = `${act.id}::${fechaIso}`;
  const tieneLogProgramadoEnFecha = mapaLogsCumplimiento.has(claveFecha);
  const esEjecucionDesfasada =
    Boolean(fechasEjecucionDesfasadas?.has(claveFecha)) && !tieneLogProgramadoEnFecha;
  const tieneHistorialProgramadoEnFecha = !esEjecucionDesfasada && historialSet.has(fechaIso);
  const tieneRegistroProgramadoEnFecha =
    tieneLogProgramadoEnFecha || tieneHistorialProgramadoEnFecha;

  const ocurrePorRegla = evaluarOcurrenciaEnFecha(act, fechaIso);

  if (esHabito) {
    if (ocurrePorRegla) {
      return {
        visible: true,
        completadoEnFecha: tieneRegistroProgramadoEnFecha
      };
    }

    const fProgNorm = normalizarFechaIso(act.fecha_programada);
    const esAnteriorAlCicloActual = !fProgNorm || fechaIso < fProgNorm;
    const visibleHistorico = esAnteriorAlCicloActual && tieneRegistroProgramadoEnFecha;

    return {
      visible: visibleHistorico,
      completadoEnFecha: visibleHistorico
    };
  }

  return {
    visible: ocurrePorRegla,
    completadoEnFecha: act.estado === '04_Completado' || tieneRegistroProgramadoEnFecha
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

    await actualizarTarea(
      tareaId,
      {
        hora_inicio: '',
        ...(tieneVinculoGcal ? { id_evento_calendar: undefined } : {})
      },
      { omitirSyncCalendar: true }
    );

    if (tareaActual && tieneVinculoGcal) {
      await sincronizarEliminacionCalendar(tareaActual, 'ALL').catch(() => { });
    }

    void syncManager.sincronizarTodo().catch(() => { });
    return true;
  } catch (err) {
    if (import.meta.env.DEV) console.error('[useCalendarEngine] Error al devolver tarea a Por Agendar:', err);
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

  try {
    if (tipo === 'gasto') {
      await actualizarGasto(id, {
        fecha_gasto: fechaNorm,
        hora_inicio: rangoCalc.horaInicio
      });
    } else {
      await actualizarIngreso(id, {
        fecha_ingreso: fechaNorm,
        hora_inicio: rangoCalc.horaInicio
      });
    }

    void syncManager.sincronizarTodo().catch(() => { });
    return true;
  } catch (err) {
    if (import.meta.env.DEV) console.error(`[useCalendarEngine] Error al reprogramar ${tipo}:`, err);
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
  params: QuickCreateCalendarParams,
  monedaPredeterminada: MonedaProyecto = 'PEN'
): Promise<QuickCreateCalendarResult> {
  const tituloLimpio = params.titulo.trim();
  const fechaNorm = normalizarFechaIso(params.fecha);
  if (!tituloLimpio || !fechaNorm) return { ok: false };

  try {
    let calendarResult: ResultadoCalendarSync | undefined;
    let createdId: string | undefined;
    let codigoLegado: string | undefined;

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
      createdId = resTarea.tarea.id;
      codigoLegado = resTarea.tarea.codigo_legado;
    } else if (params.tipo === 'actividad') {
      const esMicro = !Number.isFinite(params.duracionMinutos) || params.duracionMinutos <= 0;
      const inicioSnapMin = snapMinutos15(horaAMinutos(params.horaInicio), 0, 23 * 60 + 45);
      const rangoCalc = esMicro
        ? { horaInicio: minutosAHoraStr(inicioSnapMin), horasDecimal: 0 }
        : calcularRangoReprogramado(horaAMinutos(params.horaInicio), params.duracionMinutos);
      const nowIso = new Date().toISOString();
      const codigoLegadoAct = await generarCodigoCorrelativoSeguro(
        db.actividades_personales,
        'ACT',
        3
      );
      const nuevaActividad: ActividadPersonal = {
        id: generateSafeUUID(),
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: codigoLegadoAct,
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
      createdId = nuevaActividad.id;
      codigoLegado = nuevaActividad.codigo_legado;
      calendarResult = await sincronizarCreacionCalendar(nuevaActividad).catch((err) => {
        if (import.meta.env.DEV) console.warn('[useCalendarEngine] Error al sincronizar actividad rápida con Google Calendar:', err);
        return undefined;
      });
      void syncManager.sincronizarTodo().catch(() => { });
    } else if (params.tipo === 'gasto') {
      const montoSeguro = Math.max(0, Number(params.monto) || 0);
      const horaNorm = normalizarHora24(params.horaInicio, '09:00');
      const monedaResuelta = normalizarMonedaProyecto(params.moneda || monedaPredeterminada);
      const { monedaOriginal, tipoCambio, montoPen } = calcularMontoPenPorMoneda(
        montoSeguro,
        monedaResuelta
      );
      const resGasto = await crearGastoDetallado({
        descripcion_gasto: tituloLimpio,
        fecha_gasto: fechaNorm,
        hora_inicio: horaNorm,
        monto_original: montoSeguro,
        monto_pen: montoPen,
        moneda_original: monedaOriginal,
        tipo_cambio: tipoCambio,
        estado_pago: 'PENDIENTE',
        tipo_origen: 'Personal',
        categoria_gasto: 'General',
        agendar_calendar: true,
        agendado_calendar: 'Sí'
      });
      calendarResult = resGasto.calendarResult;
      createdId = resGasto.gasto.id;
      codigoLegado = resGasto.gasto.codigo_legado;
      void syncManager.sincronizarTodo().catch(() => { });
    } else if (params.tipo === 'ingreso') {
      const montoSeguro = Math.max(0, Number(params.monto) || 0);
      const horaNorm = normalizarHora24(params.horaInicio, '09:00');
      const monedaResuelta = normalizarMonedaProyecto(params.moneda || monedaPredeterminada);
      const { monedaOriginal, tipoCambio, montoPen } = calcularMontoPenPorMoneda(
        montoSeguro,
        monedaResuelta
      );
      const resIngreso = await crearIngresoDetallado({
        descripcion_ingreso: tituloLimpio,
        fecha_ingreso: fechaNorm,
        hora_inicio: horaNorm,
        monto_original: montoSeguro,
        monto_pen: montoPen,
        moneda_original: monedaOriginal,
        tipo_cambio: tipoCambio,
        estado_cobro: 'PENDIENTE',
        tipo_origen: 'Honorario',
        categoria_ingreso: 'Principal',
        agendar_calendar: true,
        agendado_calendar: 'Sí'
      });
      calendarResult = resIngreso.calendarResult;
      createdId = resIngreso.ingreso.id;
      codigoLegado = resIngreso.ingreso.codigo_legado;
      void syncManager.sincronizarTodo().catch(() => { });
    }

    return { ok: true, createdId, codigoLegado, calendarResult };
  } catch (err) {
    if (import.meta.env.DEV) console.error('[useCalendarEngine] Error al crear evento rápido:', err);
    return { ok: false };
  }
}

/**
 * Restaura en Dexie el snapshot previo de un `CalendarUndoEntry`, marca `sync_status: 'pending'`,
 * revierte logs de cumplimiento o elimina creaciones recientes con tombstone,
 * dispara sincronización multi-dispositivo y propaga la reversión a Google Calendar.
 */
export async function aplicarUndoEntryLocal(entry: CalendarUndoEntry): Promise<boolean> {
  const nowIso = new Date().toISOString();

  try {
    if (entry.accion === 'crear') {
      if (entry.entidad === 'tarea') {
        const reg = await db.tareas.get(entry.id).catch(() => undefined);
        await registrarTombstone('tareas', entry.id);
        await db.tareas.delete(entry.id);
        if (reg && (reg.id_evento_calendar || obtenerGoogleEventId(reg))) {
          void sincronizarEliminacionCalendar(reg, 'ALL').catch(() => { });
        }
      } else if (entry.entidad === 'actividad') {
        const reg = await db.actividades_personales.get(entry.id).catch(() => undefined);
        await registrarTombstone('actividades_personales', entry.id);
        await db.actividades_personales.delete(entry.id);
        if (reg && (reg.id_evento_calendar || obtenerGoogleEventId(reg))) {
          void sincronizarEliminacionCalendar(reg, 'ALL').catch(() => { });
        }
      } else if (entry.entidad === 'gasto') {
        const reg = await db.gastos.get(entry.id).catch(() => undefined);
        await registrarTombstone('gastos', entry.id);
        await db.gastos.delete(entry.id);
        if (reg) {
          void sincronizarGastoCalendar(reg, 'DELETE').catch(() => { });
        }
      } else if (entry.entidad === 'ingreso') {
        const reg = await db.ingresos.get(entry.id).catch(() => undefined);
        await registrarTombstone('ingresos', entry.id);
        await db.ingresos.delete(entry.id);
        if (reg) {
          void sincronizarIngresoCalendar(reg, 'DELETE').catch(() => { });
        }
      }

      void syncManager.syncPendingRecords().catch(() => { });
      return true;
    }

    if (entry.entidad === 'tarea') {
      const prevTarea = await db.tareas.get(entry.id).catch(() => undefined);
      await db.tareas.update(entry.id, {
        fecha_programada: entry.snapshot.fecha_programada,
        hora_inicio: entry.snapshot.hora_inicio,
        horas_estimadas: entry.snapshot.horas_estimadas,
        estado_tarea: entry.snapshot.estado_tarea,
        fecha_completado: entry.snapshot.fecha_completado,
        hora_completado: entry.snapshot.hora_completado,
        updated_at: nowIso,
        version: (prevTarea?.version || 1) + 1,
        sync_status: 'pending'
      });

      const tareaRestaurada = await db.tareas.get(entry.id);
      if (tareaRestaurada) {
        void propagarCambioAGoogleCalendar('tarea', tareaRestaurada);
      }
    } else if (entry.entidad === 'gasto') {
      await actualizarGasto(entry.id, {
        fecha_gasto: entry.snapshot.fecha_gasto,
        hora_inicio: entry.snapshot.hora_inicio,
        estado_pago: entry.snapshot.estado_pago,
        fecha_ejecucion_real: entry.snapshot.fecha_ejecucion_real,
        agendar_calendar: entry.propagarGcal !== false
      });
    } else if (entry.entidad === 'ingreso') {
      await actualizarIngreso(entry.id, {
        fecha_ingreso: entry.snapshot.fecha_ingreso,
        hora_inicio: entry.snapshot.hora_inicio,
        estado_cobro: entry.snapshot.estado_cobro,
        fecha_ejecucion_real: entry.snapshot.fecha_ejecucion_real,
        agendar_calendar: entry.propagarGcal !== false
      });
    } else if (entry.entidad === 'cuota') {
      if (String(entry.snapshot.estado_cuota || '').toUpperCase() === 'PAGADO') {
        await conciliarCuotaConGasto(entry.id);
      } else {
        const est = String(entry.snapshot.estado_cuota || '').toUpperCase() === 'VENCIDA' ? 'VENCIDA' : 'PENDIENTE';
        await revertirCuotaYGasto(entry.id, est);
      }
    } else if (entry.entidad === 'hito') {
      const prevHito = await db.hitos_wbs.get(entry.id).catch(() => undefined);
      await db.hitos_wbs.update(entry.id, {
        estado: entry.snapshot.estado,
        fecha_real_fin: entry.snapshot.fecha_real_fin,
        updated_at: nowIso,
        version: (prevHito?.version || 1) + 1,
        sync_status: 'pending'
      });
    } else if (entry.entidad === 'hito_plan') {
      const prevHitoPlan = await db.planes_accion_hitos.get(entry.id).catch(() => undefined);
      await db.planes_accion_hitos.update(entry.id, {
        completado: entry.snapshot.completado,
        updated_at: nowIso,
        version: (prevHitoPlan?.version || 1) + 1,
        sync_status: 'pending'
      });
    } else if (entry.entidad === 'meta_plan') {
      const prevMeta = await db.metas_planes.get(entry.id).catch(() => undefined);
      await db.metas_planes.update(entry.id, {
        estado: entry.snapshot.estado,
        updated_at: nowIso,
        version: (prevMeta?.version || 1) + 1,
        sync_status: 'pending'
      });
    } else if (entry.entidad === 'externo_gcal') {
      const restaurado = await actualizarEventoExternoGoogleCalendar(entry.id, {
        titulo: entry.snapshot.titulo,
        fecha: entry.snapshot.fecha,
        horaInicio: entry.snapshot.allDay ? undefined : entry.snapshot.horaInicio,
        duracionMinutos: entry.snapshot.allDay ? undefined : entry.snapshot.duracionMinutos,
        allDay: entry.snapshot.allDay,
        descripcion: entry.snapshot.descripcion,
        ubicacion: entry.snapshot.ubicacion,
        etag: entry.snapshot.etag
      });
      return Boolean(restaurado);
    } else {
      const prevAct = await db.actividades_personales.get(entry.id).catch(() => undefined);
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
        version: (prevAct?.version || 1) + 1,
        sync_status: 'pending'
      });

      // REQ-CALENDARIO-01: Revertir también `habito_cumplimiento_logs` si el Undo viene de un check-in
      if (entry.snapshot.fechaOcurrencia) {
        if (entry.snapshot.logPrevio) {
          await db.habito_cumplimiento_logs.put({
            ...entry.snapshot.logPrevio,
            updated_at: nowIso,
            sync_status: 'pending'
          });
        } else {
          const logsAEliminar = await db.habito_cumplimiento_logs
            .where('habito_id')
            .equals(entry.id)
            .filter((l) => {
              const fOrig = normalizarFechaIso(l.fecha_programada_original);
              const fReg = normalizarFechaIso(l.fecha_registro);
              return fOrig ? fOrig === entry.snapshot.fechaOcurrencia : fReg === entry.snapshot.fechaOcurrencia;
            })
            .toArray()
            .catch(() => [] as HabitoLogRecord[]);
          for (const log of logsAEliminar) {
            await registrarTombstone('habito_cumplimiento_logs', log.id);
            await db.habito_cumplimiento_logs.delete(log.id);
          }
        }
      }

      const actRestaurada = await db.actividades_personales.get(entry.id);
      if (actRestaurada) {
        void propagarCambioAGoogleCalendar(entry.entidad, actRestaurada);
      }
    }

    void syncManager.sincronizarTodo().catch(() => { });
    return true;
  } catch (err) {
    if (import.meta.env.DEV) console.error('[useCalendarEngine] Error al restaurar snapshot Undo:', err);
    return false;
  }
}

/**
 * Helper puro/directo para validar DoD y completar un evento del calendario.
 * Permite prueba unitaria directa y reutilización desde `useCalendarEngine`.
 */
export async function toggleCompletarEventoLocal(
  item: CalendarEventItem,
  opciones?: ToggleCompletarEventoOpciones,
  onPushUndo?: (entry: CalendarUndoEntry) => void
): Promise<ToggleCompletarEventoResult> {
  if (item.rawRef.kind === 'tarjeta_tc' || item.rawRef.kind === 'externo_gcal') {
    return { ok: false, noCompletable: true };
  }

  const nowIso = new Date().toISOString();
  const hoyIso = formatFechaIsoLocal(new Date());

  try {
    if (item.rawRef.kind === 'tarea') {
      const prevRec = (await db.tareas.get(item.sourceId)) ?? item.rawRef.record;
      const nuevoEstado = item.completado ? '02_Por_Hacer' : '04_Completado';

      if (nuevoEstado === '04_Completado' && !opciones?.forzarDoD) {
        const subtareas = await db.subtareas_pasos.toArray().catch(() => []);
        const idClaveDoD = prevRec.codigo_legado || item.codigoLegado || item.sourceId;
        const resultadoDoD = validarDoDSubtareas(idClaveDoD, subtareas);
        if (!resultadoDoD.valido) {
          return {
            ok: false,
            bloqueadoDoD: true,
            subtareasPendientes: resultadoDoD.pendientes,
            subtareasTotal: resultadoDoD.total
          };
        }
      }

      const ahoraLocal = new Date();
      const horaLocalActual = `${String(ahoraLocal.getHours()).padStart(2, '0')}:${String(
        ahoraLocal.getMinutes()
      ).padStart(2, '0')}`;

      onPushUndo?.({
        entidad: 'tarea',
        id: item.sourceId,
        etiqueta: `Estado de ${prevRec.codigo_legado || item.codigoLegado}`,
        snapshot: {
          fecha_programada: prevRec.fecha_programada,
          hora_inicio: prevRec.hora_inicio,
          horas_estimadas: prevRec.horas_estimadas,
          estado_tarea: prevRec.estado_tarea,
          fecha_completado: prevRec.fecha_completado,
          hora_completado: prevRec.hora_completado
        }
      });

      await actualizarTarea(item.sourceId, {
        estado_tarea: nuevoEstado,
        fecha_completado: nuevoEstado === '04_Completado' ? hoyIso : '',
        hora_completado: nuevoEstado === '04_Completado' ? horaLocalActual : undefined
      });
    } else if (item.rawRef.kind === 'habito' || item.rawRef.kind === 'actividad') {
      const prevAct =
        (await db.actividades_personales.get(item.sourceId)) ?? item.rawRef.record;
      const fechaOcurrencia = item.fecha || hoyIso;
      const logPrevio = await db.habito_cumplimiento_logs
        .where('habito_id')
        .equals(item.sourceId)
        .filter((l) => {
          const fOrig = normalizarFechaIso(l.fecha_programada_original);
          const fReg = normalizarFechaIso(l.fecha_registro);
          return fOrig ? fOrig === fechaOcurrencia : fReg === fechaOcurrencia;
        })
        .first()
        .catch(() => undefined);

      onPushUndo?.({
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
          historial_fechas: prevAct.historial_fechas ? [...prevAct.historial_fechas] : undefined,
          fechaOcurrencia,
          logPrevio: logPrevio ?? null
        }
      });

      await completarActividadPersonalLocal(
        item.rawRef.record,
        !item.completado,
        'AVANZAR_UN_PASO',
        fechaOcurrencia
      );
    } else if (item.rawRef.kind === 'hito') {
      const prevHito = (await db.hitos_wbs.get(item.sourceId)) ?? item.rawRef.record;
      onPushUndo?.({
        entidad: 'hito',
        id: item.sourceId,
        etiqueta: `Estado de ${prevHito.codigo_legado || item.codigoLegado}`,
        snapshot: {
          estado: prevHito.estado,
          fecha_real_fin: prevHito.fecha_real_fin
        }
      });
      const nuevoEstado = item.completado ? '01_Pendiente' : '03_Completado';
      await db.hitos_wbs.update(item.sourceId, {
        estado: nuevoEstado,
        fecha_real_fin: nuevoEstado === '03_Completado' ? hoyIso : undefined,
        updated_at: nowIso,
        version: (prevHito.version || 1) + 1,
        sync_status: 'pending'
      });
      void syncManager.syncPendingRecords().catch(() => {});
    } else if (item.rawRef.kind === 'hito_plan') {
      const prevHitoPlan = (await db.planes_accion_hitos.get(item.sourceId)) ?? item.rawRef.record;
      onPushUndo?.({
        entidad: 'hito_plan',
        id: item.sourceId,
        etiqueta: `Estado de ${item.titulo}`,
        snapshot: {
          completado: Boolean(prevHitoPlan.completado)
        }
      });
      await conmutarHitoPlanLocal(item.sourceId, !item.completado);
    } else if (item.rawRef.kind === 'meta_plan') {
      const prevMeta = (await db.metas_planes.get(item.sourceId)) ?? item.rawRef.record;
      onPushUndo?.({
        entidad: 'meta_plan',
        id: item.sourceId,
        etiqueta: `Estado de ${prevMeta.codigo_legado || item.codigoLegado}`,
        snapshot: {
          estado: prevMeta.estado
        }
      });
      const nuevoEstado = item.completado ? '02_En_Progreso' : '03_Completado';
      await db.metas_planes.update(item.sourceId, {
        estado: nuevoEstado,
        updated_at: nowIso,
        version: (prevMeta.version || 1) + 1,
        sync_status: 'pending'
      });
      void syncManager.syncPendingRecords().catch(() => {});
    } else if (item.rawRef.kind === 'cuota') {
      const prevCuota = (await db.cuotas.get(item.sourceId)) ?? item.rawRef.record;
      onPushUndo?.({
        entidad: 'cuota',
        id: item.sourceId,
        etiqueta: `Estado de ${prevCuota.codigo_legado || item.codigoLegado}`,
        snapshot: {
          estado_cuota: prevCuota.estado_cuota
        }
      });
      if (item.completado) {
        await revertirCuotaYGasto(item.sourceId, 'PENDIENTE');
      } else {
        await conciliarCuotaConGasto(item.sourceId);
      }
    } else if (item.rawRef.kind === 'gasto') {
      const prevGasto = (await db.gastos.get(item.sourceId)) ?? item.rawRef.record;
      onPushUndo?.({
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
      await actualizarGasto(item.sourceId, {
        estado_pago: nuevoEstado,
        fecha_ejecucion_real: nuevoEstado === 'PAGADO' ? hoyIso : ''
      });
    } else if (item.rawRef.kind === 'ingreso') {
      const prevIngreso = (await db.ingresos.get(item.sourceId)) ?? item.rawRef.record;
      onPushUndo?.({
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
      await actualizarIngreso(item.sourceId, {
        estado_cobro: nuevoEstado,
        fecha_ejecucion_real: nuevoEstado === 'COBRADO' ? hoyIso : ''
      });
    }

    void syncManager.sincronizarTodo().catch(() => { });
    return { ok: true };
  } catch (err) {
    if (import.meta.env.DEV) console.error('[useCalendarEngine] Error al actualizar estado del evento:', err);
    return { ok: false };
  }
}

/**
 * Helper puro/directo para reprogramar un evento en Drag & Drop o Resize.
 * Protege series recurrentes exigiendo `alcance` (`SINGLE` | `FUTURE` | `ALL`)
 * antes de delegar a `editarActividadConAlcance`.
 */
export async function reprogramarEventoLocal(
  evento: CalendarEventItem,
  nuevaFecha: string,
  nuevaHoraInicio: string,
  nuevaDuracionMinutos?: number,
  alcance?: AlcanceRecurrencia,
  onPushUndo?: (entry: CalendarUndoEntry) => void
): Promise<ReprogramarEventoResult> {
  const fechaNorm = normalizarFechaIso(nuevaFecha);
  if (!fechaNorm) return { ok: false };

  const inicioMin = horaAMinutos(nuevaHoraInicio);
  const durBase = nuevaDuracionMinutos ?? evento.duracionMinutos ?? 60;
  const rangoCalc = calcularRangoReprogramado(inicioMin, durBase);
  const nowIso = new Date().toISOString();
  const esSoloResize =
    fechaNorm === evento.fecha && rangoCalc.horaInicio === evento.horaInicio;

  try {
    if (evento.rawRef.kind === 'tarea') {
      const prevRec = (await db.tareas.get(evento.sourceId)) ?? evento.rawRef.record;
      onPushUndo?.({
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

      await actualizarTarea(evento.sourceId, {
        fecha_programada: fechaNorm,
        hora_inicio: rangoCalc.horaInicio,
        horas_estimadas: rangoCalc.horasDecimal
      });
    } else if (evento.rawRef.kind === 'actividad' || evento.rawRef.kind === 'habito') {
      const prevAct =
        (await db.actividades_personales.get(evento.sourceId)) ?? evento.rawRef.record;
      const esRecurrente = esActividadRecurrenteCalendario(prevAct);

      if (esRecurrente && !alcance) {
        return { ok: false, requiereAlcance: true };
      }

      const esMicroPreservado =
        !esSoloResize &&
        (Number(prevAct.duracion_horas) || 0) <= 0 &&
        (nuevaDuracionMinutos === undefined || nuevaDuracionMinutos <= 1);
      const duracionHorasFinal = esMicroPreservado ? 0 : rangoCalc.horasDecimal;

      if (esRecurrente && alcance) {
        if (alcance === 'ALL') {
          onPushUndo?.({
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
        }
        await editarActividadConAlcance(
          prevAct,
          {
            fecha_programada: fechaNorm,
            hora_inicio: rangoCalc.horaInicio,
            duracion_horas: duracionHorasFinal
          },
          alcance,
          evento.fecha
        );
        void syncManager.sincronizarTodo().catch(() => { });
        return { ok: true };
      }

      onPushUndo?.({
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

      const nextVersion = (prevAct.version || 1) + 1;
      await db.actividades_personales.update(evento.sourceId, {
        fecha_programada: fechaNorm,
        hora_inicio: rangoCalc.horaInicio,
        duracion_horas: duracionHorasFinal,
        updated_at: nowIso,
        version: nextVersion,
        sync_status: 'pending'
      });
      void syncManager.syncPendingRecords().catch(() => {});

      const actActualizada: ActividadPersonal = {
        ...prevAct,
        fecha_programada: fechaNorm,
        hora_inicio: rangoCalc.horaInicio,
        duracion_horas: duracionHorasFinal,
        updated_at: nowIso,
        version: nextVersion,
        sync_status: 'pending'
      };
      void propagarCambioAGoogleCalendar(evento.rawRef.kind, actActualizada);
    } else if (evento.rawRef.kind === 'gasto') {
      const prevGasto = (await db.gastos.get(evento.sourceId)) ?? evento.rawRef.record;
      onPushUndo?.({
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
      const ok = await reprogramarFinanzaLocal('gasto', evento.sourceId, fechaNorm, rangoCalc.horaInicio);
      return { ok };
    } else if (evento.rawRef.kind === 'ingreso') {
      const prevIngreso = (await db.ingresos.get(evento.sourceId)) ?? evento.rawRef.record;
      onPushUndo?.({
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
      const ok = await reprogramarFinanzaLocal('ingreso', evento.sourceId, fechaNorm, rangoCalc.horaInicio);
      return { ok };
    } else {
      return { ok: false };
    }

    void syncManager.sincronizarTodo().catch(() => { });
    return { ok: true };
  } catch (err) {
    if (import.meta.env.DEV) console.error('[useCalendarEngine] Error al reprogramar evento:', err);
    return { ok: false };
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
  // CONSULTAS REACTIVAS DEXIE CONSOLIDADAS (REQ-FLUIDEZ-04: 16 -> 2 useLiveQuery)
  // Todas las lecturas se lanzan síncronamente dentro de Promise.all([...])
  // para preservar la detección automática de dependencias de dexie-react-hooks.
  // ============================================================================
  const rangoFinUpper = `${finIso}\uffff`;
  const inicioSuenoRango = useMemo(() => desplazarFechaIso(inicioIso, -1), [inicioIso]);
  const finSuenoRango = useMemo(() => desplazarFechaIso(finIso, 1), [finIso]);

  const datosGlobalesCalendario = useLiveQuery(
    () =>
      Promise.all([
        db.actividades_personales
          .filter((a) => a.estado !== '05_Archivado')
          .toArray(),
        db.metas_planes
          .filter((m) => m.estado !== '04_Archivado' && m.estado !== '05_Archivado')
          .toArray(),
        db.planes_accion_hitos.toArray(),
        db.cuentas_financieras ? db.cuentas_financieras.toArray().catch(() => []) : Promise.resolve([]),
        db.transferencias_financieras ? db.transferencias_financieras.toArray().catch(() => []) : Promise.resolve([]),
        db.tareas
          .filter(
            (t) =>
              t.estado_tarea !== '04_Completado' &&
              t.estado_tarea !== '05_Archivado' &&
              !esElementoArchivado(t, 'tareas')
          )
          .toArray(),
        db.configuracion_usuario && typeof db.configuracion_usuario.get === 'function'
          ? db.configuracion_usuario.get(CALENDARIO_CONFIG_KEY).catch(() => undefined)
          : Promise.resolve(undefined),
        db.configuracion_usuario && typeof db.configuracion_usuario.get === 'function'
          ? db.configuracion_usuario.get(SUENO_CONFIG_KEY).catch(() => undefined)
          : Promise.resolve(undefined)
      ]),
    []
  );

  const datosRangoCalendario = useLiveQuery(
    () =>
      Promise.all([
        db.tareas
          .where('fecha_programada')
          .between(inicioIso, rangoFinUpper, true, true)
          .filter((t) => t.estado_tarea !== '05_Archivado')
          .toArray(),
        db.tareas
          .filter((t) => {
            if (t.estado_tarea !== '04_Completado' || !t.hora_completado) return false;
            const fComp = normalizarFechaIso(t.fecha_completado);
            return Boolean(fComp && fComp >= inicioIso && fComp <= finIso);
          })
          .toArray(),
        db.cuotas
          .where('fecha_vencimiento')
          .between(
            (() => {
              const p = inicioIso.split('-').map(Number);
              if (p.length !== 3) return inicioIso;
              const d = new Date(p[0], p[1] - 1, p[2] - 65);
              return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            })(),
            rangoFinUpper,
            true,
            true
          )
          .toArray(),
        db.habito_cumplimiento_logs
          .filter((l) => {
            const fOrig = normalizarFechaIso(l.fecha_programada_original);
            const fReg = normalizarFechaIso(l.fecha_registro);
            const origEnRango = Boolean(fOrig && fOrig >= inicioIso && fOrig <= finIso);
            const regEnRango = Boolean(fReg && fReg >= inicioIso && fReg <= finIso);
            return origEnRango || regEnRango;
          })
          .toArray(),
        db.hitos_wbs
          .where('fecha_limite')
          .between(inicioIso, rangoFinUpper, true, true)
          .toArray(),
        db.gastos
          .where('fecha_gasto')
          .between(
            (() => {
              const p = inicioIso.split('-').map(Number);
              if (p.length !== 3) return inicioIso;
              const d = new Date(p[0], p[1] - 1, p[2] - 65);
              return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            })(),
            rangoFinUpper,
            true,
            true
          )
          .filter((g) => String(g.estado_pago || '').toUpperCase() !== '05_ARCHIVADO')
          .toArray(),
        db.ingresos
          .where('fecha_ingreso')
          .between(
            (() => {
              const p = inicioIso.split('-').map(Number);
              if (p.length !== 3) return inicioIso;
              const d = new Date(p[0], p[1] - 1, p[2] - 65);
              return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            })(),
            rangoFinUpper,
            true,
            true
          )
          .filter((i) => String(i.estado_cobro || '').toUpperCase() !== '05_ARCHIVADO')
          .toArray(),
        db.registros_sueno
          ? db.registros_sueno
              .where('fecha_clave')
              .between(inicioSuenoRango, finSuenoRango, true, true)
              .toArray()
              .catch(() => [])
          : Promise.resolve([])
      ]),
    [inicioIso, finIso, rangoFinUpper, inicioSuenoRango, finSuenoRango]
  );

  const actividadesActivas = datosGlobalesCalendario?.[0] ?? EMPTY_ACTIVIDADES;
  const metasPlanesActivas = datosGlobalesCalendario?.[1] ?? EMPTY_METAS_PLANES;
  const hitosPlanesActivos = datosGlobalesCalendario?.[2] ?? EMPTY_HITOS_PLAN;
  const cuentasFinancieras = datosGlobalesCalendario?.[3] ?? EMPTY_CUENTAS_FINANCIERAS;
  const transferenciasFinancieras = datosGlobalesCalendario?.[4] ?? EMPTY_TRANSFERENCIAS_FINANCIERAS;
  const tareasActivasBacklogRaw = datosGlobalesCalendario?.[5] ?? EMPTY_TAREAS;
  const configCalendarioRaw = datosGlobalesCalendario?.[6];
  const configSuenoRaw = datosGlobalesCalendario?.[7];

  const tareasRango = datosRangoCalendario?.[0] ?? EMPTY_TAREAS;
  const tareasCompletadasEnRango = datosRangoCalendario?.[1] ?? EMPTY_TAREAS;
  const cuotasRango = datosRangoCalendario?.[2] ?? EMPTY_CUOTAS;
  const logsHabitosRango = datosRangoCalendario?.[3] ?? EMPTY_LOGS_HABITO;
  const hitosRango = datosRangoCalendario?.[4] ?? EMPTY_HITOS_WBS;
  const gastosRango = datosRangoCalendario?.[5] ?? EMPTY_GASTOS;
  const ingresosRango = datosRangoCalendario?.[6] ?? EMPTY_INGRESOS;
  const registrosSuenoRango = datosRangoCalendario?.[7] ?? EMPTY_REGISTROS_SUENO;

  const preferenciasCalendario = useMemo<CalendarioPreferenciasConfig>(
    () => normalizarPreferenciasCalendario(configCalendarioRaw?.valor),
    [configCalendarioRaw]
  );

  const guardarPreferenciasCalendario = useCallback(
    async (parcial: Partial<CalendarioPreferenciasConfig>): Promise<CalendarioPreferenciasConfig> => {
      const siguiente = normalizarPreferenciasCalendario({
        ...preferenciasCalendario,
        ...parcial
      });
      await guardarConfiguracion(CALENDARIO_CONFIG_KEY, siguiente);
      void syncManager.syncPendingRecords().catch(() => { });
      return siguiente;
    },
    [preferenciasCalendario]
  );

  const planSuenoConfig = useMemo<PlanSuenoConfig>(
    () => normalizarPlanSuenoConfig(configSuenoRaw?.valor),
    [configSuenoRaw]
  );

  const mapaRegistrosSuenoRango = useMemo(
    () => resolverRegistroEfectivoPorFecha(registrosSuenoRango),
    [registrosSuenoRango]
  );

  const franjasSuenoPorFecha = useMemo<Record<string, FranjaSuenoCalendario[]>>(
    () => construirFranjasSuenoCalendario(fechas, mapaRegistrosSuenoRango, planSuenoConfig),
    [fechas, mapaRegistrosSuenoRango, planSuenoConfig]
  );

  const siestasPorFecha = useMemo<Record<string, SiestaRecord[]>>(() => {
    const mapa: Record<string, SiestaRecord[]> = {};
    for (const f of fechas) {
      const reg = mapaRegistrosSuenoRango.get(f);
      mapa[f] = Array.isArray(reg?.siestas_json) ? reg.siestas_json : [];
    }
    return mapa;
  }, [fechas, mapaRegistrosSuenoRango]);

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

      // Paso B: Pull LWW de eventos PMO editados en Google Calendar + eventos externos del rango visible
      const [items] = await Promise.all([
        listarEventosExternosGoogleCalendar(inicioIso, finIso),
        reconciliarCambiosRemotosPmoDesdeGoogleCalendar(inicioIso, finIso).catch(() => ({ actualizados: 0 }))
      ]);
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

  // Auto-refresh ligero al recuperar foco/visibilidad con throttle mínimo de 60s (REQ-CALENDARIO-04)
  const ultimoAutoRefreshGcalRef = useRef<number>(0);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const dispararSiConectado = () => {
      if (document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!obtenerEstadoConexionGoogleCalendar().conectado) return;
      const ahora = Date.now();
      if (ahora - ultimoAutoRefreshGcalRef.current < 60_000) return;
      ultimoAutoRefreshGcalRef.current = ahora;
      void sincronizarGoogleCalendarBidireccional().catch(() => { });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') dispararSiConectado();
    };
    window.addEventListener('focus', dispararSiConectado);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', dispararSiConectado);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [sincronizarGoogleCalendarBidireccional]);

  // Locks síncronos anti-doble clic (REQ-CALENDARIO-12)
  const actionLocksRef = useRef<Set<string>>(new Set());
  const undoBusyRef = useRef<boolean>(false);

  // CRUD Reactivo sobre eventos externos de Google Calendar (REQ-CALENDARIO-04 / CALENDARIO-12)
  const crearEventoGCal = useCallback(
    async (payload: PayloadCrearEventoExternoGCal): Promise<GoogleCalendarExternalEvent | null> => {
      const lockKey = 'gcal:create';
      if (actionLocksRef.current.has(lockKey)) return null;
      actionLocksRef.current.add(lockKey);
      try {
        const creado = await crearEventoExternoGoogleCalendar(payload);
        if (!creado) return null;
        const rangeKey = `${inicioIso}::${finIso}`;
        setEventosExternosGcal((prev) => {
          const next = [...prev.filter((e) => e.id !== creado.id), creado];
          cacheExternosRef.current.set(rangeKey, next);
          return next;
        });
        return creado;
      } finally {
        actionLocksRef.current.delete(lockKey);
      }
    },
    [inicioIso, finIso]
  );

  const editarEventoGCal = useCallback(
    async (
      eventId: string,
      payload: PayloadActualizarEventoExternoGCal
    ): Promise<GoogleCalendarExternalEvent | null> => {
      const lockKey = `gcal:edit:${eventId}`;
      if (actionLocksRef.current.has(lockKey)) return null;
      actionLocksRef.current.add(lockKey);
      const rangeKey = `${inicioIso}::${finIso}`;
      const durMin = Math.max(5, Math.min(1440, Math.round(payload.duracionMinutos ?? 60)));
      let itemPrevio: GoogleCalendarExternalEvent | null = null;

      try {
        // Actualización optimista funcional capturando solo el ítem afectado
        setEventosExternosGcal((prev) => {
          const found = prev.find((ev) => ev.id === eventId) || null;
          itemPrevio = found;
          const next = prev.map((ev) =>
            ev.id === eventId
              ? {
                  ...ev,
                  ...(payload.titulo !== undefined ? { summary: payload.titulo.trim() || ev.summary } : {}),
                  ...(payload.ubicacion !== undefined ? { location: payload.ubicacion.trim() } : {}),
                  ...(payload.descripcion !== undefined ? { description: payload.descripcion } : {}),
                  fecha: payload.fecha,
                  allDay: Boolean(payload.allDay),
                  horaInicio: payload.allDay ? undefined : payload.horaInicio || ev.horaInicio,
                  horaFin: payload.allDay
                    ? undefined
                    : sumarMinutosAHora(payload.horaInicio || ev.horaInicio || '09:00', durMin),
                  duracionMinutos: payload.allDay ? undefined : durMin
                }
              : ev
          );
          cacheExternosRef.current.set(rangeKey, next);
          return next;
        });

        const actualizado = await actualizarEventoExternoGoogleCalendar(eventId, payload);
        if (!actualizado) {
          // Rollback funcional del único ítem afectado (sin pisar mutaciones concurrentes)
          if (itemPrevio) {
            const restored = itemPrevio;
            setEventosExternosGcal((prev) => {
              const next = prev.map((ev) => (ev.id === eventId ? restored : ev));
              cacheExternosRef.current.set(rangeKey, next);
              return next;
            });
          }
          return null;
        }

        setEventosExternosGcal((prev) => {
          const next = prev.map((ev) => (ev.id === eventId ? actualizado : ev));
          cacheExternosRef.current.set(rangeKey, next);
          return next;
        });
        return actualizado;
      } finally {
        actionLocksRef.current.delete(lockKey);
      }
    },
    [inicioIso, finIso]
  );

  const eliminarEventoGCal = useCallback(
    async (eventId: string): Promise<boolean> => {
      const lockKey = `gcal:delete:${eventId}`;
      if (actionLocksRef.current.has(lockKey)) return false;
      actionLocksRef.current.add(lockKey);
      const rangeKey = `${inicioIso}::${finIso}`;
      let itemEliminado: GoogleCalendarExternalEvent | null = null;

      try {
        setEventosExternosGcal((prev) => {
          itemEliminado = prev.find((ev) => ev.id === eventId) || null;
          const next = prev.filter((ev) => ev.id !== eventId);
          cacheExternosRef.current.set(rangeKey, next);
          return next;
        });

        const ok = await eliminarEventoExternoGoogleCalendar(eventId);
        if (!ok) {
          if (itemEliminado) {
            const restored = itemEliminado;
            setEventosExternosGcal((prev) => {
              const next = [...prev.filter((ev) => ev.id !== eventId), restored];
              cacheExternosRef.current.set(rangeKey, next);
              return next;
            });
          }
          return false;
        }
        return true;
      } finally {
        actionLocksRef.current.delete(lockKey);
      }
    },
    [inicioIso, finIso]
  );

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

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;

    const cargarExternos = async () => {
      if (esManual && !estadoPrevio.conectado) {
        await consultarEstadoGoogleCalendarBackend().catch(() => { });
      }
      return listarEventosExternosGoogleCalendar(inicioIso, finIso, controller?.signal);
    };

    void cargarExternos()
      .then((items) => {
        if (cancelado || controller?.signal.aborted) return;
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
      controller?.abort();
    };
  }, [inicioIso, finIso, refreshTickGcal]);

  // Mapa rápido de logs de cumplimiento indexado por fecha programada original (REQ-CALENDARIO-08)
  const { mapaLogsCumplimiento, fechasEjecucionDesfasadas } = useMemo(
    () => construirMapasLogsCumplimiento(logsHabitosRango),
    [logsHabitosRango]
  );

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
          ultimaComp,
          fechasEjecucionDesfasadas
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

    // 10. Siestas registradas (REQ-SUENO-03: solo siestas entran como bloques; las franjas AMANECER/NOCHE van en capa de fondo)
    const eventosSiestas = construirEventosSiestaCalendario(
      Array.from(mapaRegistrosSuenoRango.values()),
      fechasSet
    );
    items.push(...eventosSiestas);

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
    cuentasFinancieras,
    transferenciasFinancieras,
    inicioIso,
    finIso,
    mapaLogsCumplimiento,
    fechasEjecucionDesfasadas,
    eventosExternosGcal,
    mapaRegistrosSuenoRango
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

  // Carga diaria comprometida vs capacidad configurada (REQ-FEAT-CAL-03 / REQ-CALENDARIO-01)
  const cargaDiariaPorFecha = useMemo(
    () => calcularCargaDiariaPorFecha(fechas, eventosVisibles, preferenciasCalendario.capacidadDiariaHoras),
    [fechas, eventosVisibles, preferenciasCalendario.capacidadDiariaHoras]
  );

  // Capa desacoplada de marcadores de ejecución real fuera de horario (REQ-CALENDARIO-09)
  // NO entra en eventosPorFecha, calcularCargaDiariaPorFecha, calcularLayoutSolapados ni calcularHuecosLibresDia.
  const marcadoresEjecucionPorFecha = useMemo<Map<string, MarcadorEjecucionReal[]>>(() => {
    const actividadesPorId = new Map<string, ActividadPersonal>();
    for (const act of actividadesActivas) {
      if (act?.id) actividadesPorId.set(act.id, act);
    }
    const tareasCombinadas = new Map<string, TareaRecord>();
    for (const t of tareasRango) {
      if (t?.id) tareasCombinadas.set(t.id, t);
    }
    for (const t of tareasCompletadasEnRango) {
      if (t?.id) tareasCombinadas.set(t.id, t);
    }

    const baseMapa = construirMarcadoresEjecucionReal({
      logsHabitos: logsHabitosRango,
      actividadesPorId,
      tareas: Array.from(tareasCombinadas.values()),
      fechasVisibles: new Set(fechas)
    });

    // Respetar filtros activos de capa (tarea / habito / actividad) sin mezclar con bloques programados
    const filtrado = new Map<string, MarcadorEjecucionReal[]>();
    for (const [fechaIso, lista] of baseMapa.entries()) {
      const visibles = lista.filter((m) => filtrosEntidad[m.entidad]);
      if (visibles.length > 0) {
        filtrado.set(fechaIso, visibles);
      }
    }
    return filtrado;
  }, [
    logsHabitosRango,
    actividadesActivas,
    tareasRango,
    tareasCompletadasEnRango,
    fechas,
    filtrosEntidad
  ]);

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
    if (undoBusyRef.current || undoStackRef.current.length === 0) {
      return { ok: false };
    }
    undoBusyRef.current = true;
    try {
      const stackCopia = [...undoStackRef.current];
      const ultimo = stackCopia.pop();
      if (!ultimo) return { ok: false };

      undoStackRef.current = stackCopia;
      setUndoStackSize(stackCopia.length);

      const ok = await aplicarUndoEntryLocal(ultimo);
      if (ok && ultimo.entidad === 'externo_gcal') {
        cacheExternosRef.current.clear();
        setRefreshTickGcal((prev) => prev + 1);
      }
      return ok ? { ok: true, mensaje: ultimo.etiqueta } : { ok: false };
    } finally {
      undoBusyRef.current = false;
    }
  }, []);

  // Toggle rápido de completado en Dexie + DoD + Servicios Canónicos + Undo (REQ-CALENDARIO-01 / 12)
  const toggleCompletarEvento = useCallback(
    async (
      item: CalendarEventItem,
      opciones?: ToggleCompletarEventoOpciones
    ): Promise<ToggleCompletarEventoResult> => {
      if (item.entidad === 'sueno') {
        return { ok: false };
      }
      const lockKey = `toggle:${item.entidad}:${item.sourceId}`;
      if (actionLocksRef.current.has(lockKey)) {
        return { ok: false };
      }
      actionLocksRef.current.add(lockKey);
      try {
        return await toggleCompletarEventoLocal(item, opciones, pushUndoEntry);
      } finally {
        actionLocksRef.current.delete(lockKey);
      }
    },
    [pushUndoEntry]
  );

  // Reprogramación optimista en Dexie por Drag & Drop o Resize + Protección Recurrencias + GCal Externo + Undo (REQ-CALENDARIO-01 / 04 / 12)
  const reprogramarEvento = useCallback(
    async (
      evento: CalendarEventItem,
      nuevaFecha: string,
      nuevaHoraInicio: string,
      nuevaDuracionMinutos?: number,
      alcance?: AlcanceRecurrencia
    ): Promise<ReprogramarEventoResult> => {
      if (evento.entidad === 'sueno') {
        return { ok: false };
      }
      const lockKey = `reprog:${evento.entidad}:${evento.sourceId}`;
      if (actionLocksRef.current.has(lockKey)) {
        return { ok: false };
      }
      actionLocksRef.current.add(lockKey);
      try {
        if (evento.rawRef.kind === 'externo_gcal') {
          const rec = evento.rawRef.record;
          const durFinal = nuevaDuracionMinutos ?? evento.duracionMinutos ?? 60;
          const rangoCalc = calcularRangoReprogramado(horaAMinutos(nuevaHoraInicio), durFinal);
          const actualizado = await editarEventoGCal(rec.id, {
            titulo: rec.summary,
            fecha: nuevaFecha,
            horaInicio: evento.allDay ? undefined : rangoCalc.horaInicio,
            duracionMinutos: evento.allDay ? undefined : rangoCalc.duracionMinutos,
            allDay: evento.allDay,
            descripcion: rec.description,
            ubicacion: rec.location,
            etag: rec.etag
          });
          if (actualizado) {
            pushUndoEntry({
              entidad: 'externo_gcal',
              id: rec.id,
              etiqueta: `Reprogramación de ${rec.summary}`,
              snapshot: {
                titulo: rec.summary,
                fecha: rec.fecha,
                horaInicio: rec.horaInicio,
                duracionMinutos: rec.duracionMinutos,
                allDay: rec.allDay,
                descripcion: rec.description,
                ubicacion: rec.location,
                etag: actualizado.etag
              }
            });
          }
          return { ok: Boolean(actualizado) };
        }
        return await reprogramarEventoLocal(
          evento,
          nuevaFecha,
          nuevaHoraInicio,
          nuevaDuracionMinutos,
          alcance,
          pushUndoEntry
        );
      } finally {
        actionLocksRef.current.delete(lockKey);
      }
    },
    [editarEventoGCal, pushUndoEntry]
  );

  // Agendar tarea desde el panel lateral "Por Agendar" hacia un bloque horario + Undo + GCal (REQ-FEAT-CAL-02 / CAL-07 / CAL-12)
  const agendarTareaDesdeBacklog = useCallback(
    async (
      tareaId: string,
      fecha: string,
      horaInicio: string,
      duracionMinutos?: number
    ): Promise<boolean> => {
      const fechaNorm = normalizarFechaIso(fecha);
      if (!tareaId || !fechaNorm) return false;
      const lockKey = `backlog:agendar:${tareaId}`;
      if (actionLocksRef.current.has(lockKey)) return false;
      actionLocksRef.current.add(lockKey);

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

        await actualizarTarea(tareaId, {
          fecha_programada: fechaNorm,
          hora_inicio: rangoCalc.horaInicio,
          horas_estimadas: rangoCalc.horasDecimal,
          agendado_calendar: 'Sí'
        });
        void syncManager.sincronizarTodo().catch(() => { });
        return true;
      } catch (err) {
        if (import.meta.env.DEV) console.error('[useCalendarEngine] Error al agendar tarea desde backlog:', err);
        return false;
      } finally {
        actionLocksRef.current.delete(lockKey);
      }
    },
    [pushUndoEntry]
  );

  // Creación rápida de las 4 entidades desde el Calendario + Undo (REQ-CALENDARIO-01)
  const crearEventoRapido = useCallback(
    async (params: QuickCreateCalendarParams): Promise<QuickCreateCalendarResult> => {
      const res = await crearEventoRapidoLocal(params, preferenciasCalendario.monedaPredeterminada);
      if (res.ok && res.createdId) {
        const etiquetaTipo =
          params.tipo === 'tarea'
            ? 'tarea'
            : params.tipo === 'actividad'
            ? 'actividad'
            : params.tipo === 'gasto'
            ? 'gasto'
            : 'ingreso';
        pushUndoEntry({
          accion: 'crear',
          entidad: params.tipo,
          id: res.createdId,
          etiqueta: `Creación de ${etiquetaTipo} ${res.codigoLegado || params.titulo.trim()}`
        });
      }
      return res;
    },
    [preferenciasCalendario.monedaPredeterminada, pushUndoEntry]
  );

  // Devolver tarea agendada a "Por Agendar" limpiando su hora_inicio + Undo (REQ-UX-CAL-05 / CAL-07 / CAL-12)
  const devolverTareaABacklog = useCallback(
    async (tareaId: string): Promise<boolean> => {
      if (!tareaId) return false;
      const lockKey = `backlog:devolver:${tareaId}`;
      if (actionLocksRef.current.has(lockKey)) return false;
      actionLocksRef.current.add(lockKey);
      try {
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
        return await devolverTareaABacklogLocal(tareaId);
      } finally {
        actionLocksRef.current.delete(lockKey);
      }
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
    marcadoresEjecucionPorFecha,
    registrosSuenoRango,
    mapaRegistrosSuenoRango,
    planSuenoConfig,
    franjasSuenoPorFecha,
    siestasPorFecha,
    tareasPorAgendar,
    tareasVencidasReprogramar,
    tareasSinHora,
    cargaDiariaPorFecha,
    preferenciasCalendario,
    guardarPreferenciasCalendario,
    gcalExternoEstado,
    recargarEventosExternos,
    sincronizarGoogleCalendarBidireccional,
    puedeDeshacer: undoStackSize > 0,
    deshacerUltimaAccion,
    toggleCompletarEvento,
    reprogramarEvento,
    agendarTareaDesdeBacklog,
    devolverTareaABacklog,
    crearEventoRapido,
    crearEventoGCal,
    editarEventoGCal,
    eliminarEventoGCal
  };
}
