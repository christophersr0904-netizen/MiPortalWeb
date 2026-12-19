/**
 * ============================================================================
 * ARCHIVO: src/utils/calendarMarcadoresHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-CALENDARIO-09 (Fase B — Símbolo Representativo de Ejecución Real)
 * DESCRIPCIÓN: Motor puro (0 `any`) para calcular marcadores ligeros de ejecución
 *              real fuera de horario sin alterar capacidad diaria ni huecos libres.
 * ============================================================================
 */

import { normalizarFechaIso } from './recurrenceEngine';
import type { ActividadPersonal, HabitoLogRecord, TareaRecord } from '../types';

export interface MarcadorEjecucionReal {
  id: string;
  entidad: 'tarea' | 'habito' | 'actividad';
  sourceId: string;
  titulo: string;
  fechaEjecucion: string; // YYYY-MM-DD
  horaEjecucion: string; // HH:mm
  fechaProgramada: string; // YYYY-MM-DD
  horaProgramada?: string; // HH:mm
}

const HORA_ESTRICTA_REGEX = /^(\d{1,2}):(\d{2})/;

function normalizarHoraEstricta(raw?: string | null): string {
  if (!raw) return '';
  const match = HORA_ESTRICTA_REGEX.exec(String(raw).trim());
  if (!match) return '';
  const h = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return '';
  }
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function horaAMinutosSeguro(hora: string): number {
  const [hStr, mStr] = hora.split(':');
  return (Number.parseInt(hStr, 10) || 0) * 60 + (Number.parseInt(mStr, 10) || 0);
}

/**
 * Determina si una ejecución real ocurrió fuera del horario programado:
 * - Retorna `false` si no existe `horaEjecucion` válida.
 * - Retorna `true` si `fechaEjecucion !== fechaProgramada`.
 * - Si coincide el día, retorna `true` si existe `horaProgramada` válida con diferencia `>= umbralMinutos` (default 15).
 */
export function esEjecucionFueraDeHorario(params: {
  fechaProgramada: string;
  horaProgramada?: string;
  fechaEjecucion: string;
  horaEjecucion?: string;
  umbralMinutos?: number;
}): boolean {
  const horaEjec = normalizarHoraEstricta(params.horaEjecucion);
  if (!horaEjec) return false;

  const fProg = normalizarFechaIso(params.fechaProgramada);
  const fEjec = normalizarFechaIso(params.fechaEjecucion);
  if (!fProg || !fEjec) return false;

  if (fEjec !== fProg) {
    return true;
  }

  const horaProg = normalizarHoraEstricta(params.horaProgramada);
  if (!horaProg) return false;

  const umbral = Math.max(1, Math.round(params.umbralMinutos ?? 15));
  const diffMin = Math.abs(horaAMinutosSeguro(horaEjec) - horaAMinutosSeguro(horaProg));
  return diffMin >= umbral;
}

export interface ConstruirMarcadoresParams {
  logsHabitos: readonly HabitoLogRecord[];
  actividadesPorId: ReadonlyMap<string, ActividadPersonal>;
  tareas: readonly TareaRecord[];
  fechasVisibles?: ReadonlySet<string>;
  umbralMinutos?: number;
}

/**
 * Construye el mapa `fechaEjecucion (YYYY-MM-DD) -> MarcadorEjecucionReal[]` ordenado cronológicamente
 * por `horaEjecucion`, combinando logs de cumplimiento de hábitos/actividades y tareas completadas.
 */
export function construirMarcadoresEjecucionReal({
  logsHabitos,
  actividadesPorId,
  tareas,
  fechasVisibles,
  umbralMinutos = 15
}: ConstruirMarcadoresParams): Map<string, MarcadorEjecucionReal[]> {
  const mapa = new Map<string, MarcadorEjecucionReal[]>();
  const vistos = new Set<string>();

  const agregar = (m: MarcadorEjecucionReal) => {
    const claveDedupe = `${m.entidad}:${m.sourceId}:${m.fechaEjecucion}:${m.horaEjecucion}`;
    if (vistos.has(claveDedupe)) return;
    vistos.add(claveDedupe);
    const lista = mapa.get(m.fechaEjecucion) || [];
    lista.push(m);
    mapa.set(m.fechaEjecucion, lista);
  };

  // 1. Logs de cumplimiento de hábitos / actividades
  for (const log of logsHabitos || []) {
    if (!log || !log.completado || !log.habito_id) continue;
    const act = actividadesPorId.get(log.habito_id);
    if (!act || act.estado === '05_Archivado') continue;

    const fechaEjecucion = normalizarFechaIso(log.fecha_registro);
    const horaEjecucion = normalizarHoraEstricta(log.hora_registro);
    if (!fechaEjecucion || !horaEjecucion) continue;
    if (fechasVisibles && !fechasVisibles.has(fechaEjecucion)) continue;

    const fechaProgramada =
      normalizarFechaIso(log.fecha_programada_original) ||
      normalizarFechaIso(act.fecha_programada) ||
      fechaEjecucion;
    const horaProgramada = normalizarHoraEstricta(act.hora_inicio) || undefined;

    if (
      !esEjecucionFueraDeHorario({
        fechaProgramada,
        horaProgramada,
        fechaEjecucion,
        horaEjecucion,
        umbralMinutos
      })
    ) {
      continue;
    }

    const esHabito =
      act.tipo_compromiso === 'HABITUAL' ||
      (Boolean(act.frecuencia_ciclo) && act.frecuencia_ciclo !== 'NINGUNA');

    agregar({
      id: `marcador:${esHabito ? 'habito' : 'actividad'}:${log.id || `${act.id}-${fechaEjecucion}-${horaEjecucion}`}`,
      entidad: esHabito ? 'habito' : 'actividad',
      sourceId: act.id,
      titulo: act.nombre_actividad || 'Actividad',
      fechaEjecucion,
      horaEjecucion,
      fechaProgramada,
      horaProgramada
    });
  }

  // 2. Tareas completadas con hora_completado local
  for (const t of tareas || []) {
    if (!t || t.estado_tarea !== '04_Completado') continue;

    const fechaEjecucion = normalizarFechaIso(t.fecha_completado);
    const horaEjecucion = normalizarHoraEstricta(t.hora_completado);
    if (!fechaEjecucion || !horaEjecucion) continue;
    if (fechasVisibles && !fechasVisibles.has(fechaEjecucion)) continue;

    const fechaProgramada = normalizarFechaIso(t.fecha_programada) || fechaEjecucion;
    const horaProgramada = normalizarHoraEstricta(t.hora_inicio) || undefined;

    if (
      !esEjecucionFueraDeHorario({
        fechaProgramada,
        horaProgramada,
        fechaEjecucion,
        horaEjecucion,
        umbralMinutos
      })
    ) {
      continue;
    }

    agregar({
      id: `marcador:tarea:${t.id}:${fechaEjecucion}:${horaEjecucion}`,
      entidad: 'tarea',
      sourceId: t.id,
      titulo: t.nombre_tarea_actividad || t.Nombre_Tarea_Actividad || 'Tarea',
      fechaEjecucion,
      horaEjecucion,
      fechaProgramada,
      horaProgramada
    });
  }

  for (const [, lista] of mapa.entries()) {
    lista.sort((a, b) => a.horaEjecucion.localeCompare(b.horaEjecucion));
  }

  return mapa;
}

/**
 * Formatea una fecha ISO `YYYY-MM-DD` a etiqueta corta `DD/MM` para badges compactos.
 */
export function formatearFechaCortaDm(fechaIso: string): string {
  const norm = normalizarFechaIso(fechaIso);
  if (!norm) return fechaIso;
  const [, m, d] = norm.split('-');
  return `${d}/${m}`;
}
