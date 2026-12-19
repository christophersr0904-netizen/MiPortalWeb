/**
 * ============================================================================
 * ARCHIVO: src/utils/calendarHuecosHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-CALENDARIO-02 (Fase 2 — Huecos Libres en Línea de Tiempo Móvil)
 * DESCRIPCIÓN: Motor puro (0 `any`) para calcular intervalos de tiempo libre
 *              en un día a partir de los eventos programados no all-day.
 * ============================================================================
 */

import type { CalendarEventItem } from '../hooks/useCalendarEngine';

export interface HuecoLibreDia {
  inicioMin: number;
  finMin: number;
  horaInicio: string;
  horaFin: string;
  duracionMinutos: number;
}

export interface OpcionesHuecosLibres {
  horaInicioJornada?: number; // minutos desde 00:00 (default 420 = 07:00)
  horaFinJornada?: number; // minutos desde 00:00 (default 1320 = 22:00)
  duracionMinimaMin?: number; // minutos mínimos para reportar un hueco (default 30)
  intervalosBloqueados?: ReadonlyArray<{ inicio: number; fin: number }>; // REQ-SUENO-03: siestas/bloqueos
}

function parseHoraMinutos(hora?: string): number | null {
  if (!hora) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hora.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

function minutosAHoraIso(min: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Calcula los huecos libres de un día fusionando intervalos ocupados solapados
 * y filtrando eventos `allDay` o sin hora válida.
 */
export function calcularHuecosLibresDia(
  eventosDelDia: readonly CalendarEventItem[],
  opciones?: OpcionesHuecosLibres
): HuecoLibreDia[] {
  const inicioJornada = Math.max(0, Math.min(23 * 60 + 45, opciones?.horaInicioJornada ?? 7 * 60));
  const finJornada = Math.max(inicioJornada, Math.min(24 * 60, opciones?.horaFinJornada ?? 22 * 60));
  const duracionMinima = Math.max(1, opciones?.duracionMinimaMin ?? 30);

  if (finJornada - inicioJornada < duracionMinima) {
    return [];
  }

  const ocupados: Array<{ inicio: number; fin: number }> = [];

  for (const ev of eventosDelDia) {
    if (ev.allDay) continue;
    const inicioEv = parseHoraMinutos(ev.horaInicio);
    if (inicioEv === null) continue;

    const finParsed = parseHoraMinutos(ev.horaFin);
    const durMin =
      typeof ev.duracionMinutos === 'number' && Number.isFinite(ev.duracionMinutos) && ev.duracionMinutos > 0
        ? ev.duracionMinutos
        : finParsed !== null && finParsed > inicioEv
        ? finParsed - inicioEv
        : 30;

    const finEv = finParsed !== null && finParsed > inicioEv ? finParsed : inicioEv + durMin;

    const inicioClamped = Math.max(inicioJornada, inicioEv);
    const finClamped = Math.min(finJornada, finEv);
    if (finClamped > inicioClamped) {
      ocupados.push({ inicio: inicioClamped, fin: finClamped });
    }
  }

  // REQ-SUENO-03: Fusionar intervalos bloqueados externos (ej. siestas del día)
  if (Array.isArray(opciones?.intervalosBloqueados)) {
    for (const bloqueo of opciones.intervalosBloqueados) {
      if (!bloqueo || !Number.isFinite(bloqueo.inicio) || !Number.isFinite(bloqueo.fin)) continue;
      const inicioClamped = Math.max(inicioJornada, bloqueo.inicio);
      const finClamped = Math.min(finJornada, bloqueo.fin);
      if (finClamped > inicioClamped) {
        ocupados.push({ inicio: inicioClamped, fin: finClamped });
      }
    }
  }

  if (ocupados.length === 0) {
    const dur = finJornada - inicioJornada;
    return [
      {
        inicioMin: inicioJornada,
        finMin: finJornada,
        horaInicio: minutosAHoraIso(inicioJornada),
        horaFin: minutosAHoraIso(finJornada),
        duracionMinutos: dur
      }
    ];
  }

  ocupados.sort((a, b) => a.inicio - b.inicio || a.fin - b.fin);

  // Fusionar intervalos solapados o contiguos
  const fusionados: Array<{ inicio: number; fin: number }> = [ocupados[0]];
  for (let i = 1; i < ocupados.length; i++) {
    const actual = ocupados[i];
    const ultimo = fusionados[fusionados.length - 1];
    if (actual.inicio <= ultimo.fin) {
      ultimo.fin = Math.max(ultimo.fin, actual.fin);
    } else {
      fusionados.push({ ...actual });
    }
  }

  const huecos: HuecoLibreDia[] = [];
  let cursor = inicioJornada;

  for (const bloque of fusionados) {
    const brecha = bloque.inicio - cursor;
    if (brecha >= duracionMinima) {
      huecos.push({
        inicioMin: cursor,
        finMin: bloque.inicio,
        horaInicio: minutosAHoraIso(cursor),
        horaFin: minutosAHoraIso(bloque.inicio),
        duracionMinutos: brecha
      });
    }
    cursor = Math.max(cursor, bloque.fin);
  }

  const brechaFinal = finJornada - cursor;
  if (brechaFinal >= duracionMinima) {
    huecos.push({
      inicioMin: cursor,
      finMin: finJornada,
      horaInicio: minutosAHoraIso(cursor),
      horaFin: minutosAHoraIso(finJornada),
      duracionMinutos: brechaFinal
    });
  }

  return huecos;
}

/**
 * Formatea una duración en minutos en formato compacto legible (ej. `1h 30m`, `45m`, `2h`).
 */
export function formatearDuracionHueco(duracionMinutos: number): string {
  const total = Math.max(0, Math.round(duracionMinutos));
  const horas = Math.floor(total / 60);
  const mins = total % 60;
  if (horas > 0 && mins > 0) return `${horas}h ${mins}m`;
  if (horas > 0) return `${horas}h`;
  return `${mins}m`;
}
