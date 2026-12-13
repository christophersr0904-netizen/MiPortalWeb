/**
 * ============================================================================
 * ARCHIVO: src/utils/calendarPomodoroHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-CALENDARIO-05 (Fase 5 — Integración Pomodoro Global)
 * DESCRIPCIÓN: Helper puro (0 `any`) para construir parámetros de sesión
 *              Pomodoro Global desde un evento del Calendario Interno.
 * ============================================================================
 */

import type { CalendarEventItem } from '../hooks/useCalendarEngine';
import type { EntidadPomodoro } from '../context/PomodoroGlobalContext';

export interface ParamsPomodoroCalendario {
  tareaId: string;
  titulo: string;
  duracionMinutos: number;
  entidad: EntidadPomodoro;
}

export const POMODORO_MIN_MINUTOS = 5;
export const POMODORO_MAX_MINUTOS = 180;
export const POMODORO_DEFAULT_MINUTOS = 25;

/**
 * Construye los parámetros para `usePomodoroGlobal().iniciarPomodoroParaTarea`
 * a partir de un `CalendarEventItem`. Retorna `null` si la entidad no soporta
 * foco Pomodoro (`gasto`, `ingreso`, `hito`, `externo_gcal`, etc.).
 */
export function construirParamsPomodoroDesdeEvento(
  evento: CalendarEventItem
): ParamsPomodoroCalendario | null {
  if (
    evento.entidad !== 'tarea' &&
    evento.entidad !== 'habito' &&
    evento.entidad !== 'actividad'
  ) {
    return null;
  }

  const durRaw = Number(evento.duracionMinutos);
  const duracionMinutos =
    Number.isFinite(durRaw) && durRaw > 0
      ? Math.min(POMODORO_MAX_MINUTOS, Math.max(POMODORO_MIN_MINUTOS, Math.round(durRaw)))
      : POMODORO_DEFAULT_MINUTOS;

  return {
    tareaId: evento.sourceId,
    titulo: evento.titulo,
    duracionMinutos,
    entidad: evento.entidad === 'tarea' ? 'TAREA' : 'HABITO'
  };
}
