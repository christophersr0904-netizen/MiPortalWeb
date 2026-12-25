/**
 * ============================================================================
 * ARCHIVO: src/utils/calendarConfigHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-CALENDARIO-01 (Fase 1 — Preferencias de Calendario y TZ Real)
 * DESCRIPCIÓN: Helpers puros de configuración del Calendario Interno
 *              (capacidad diaria, moneda predeterminada) y detección real de
 *              zona horaria del dispositivo.
 * ============================================================================
 */

import { normalizarMonedaProyecto, type MonedaProyecto } from './monedaHelpers';

export const CALENDARIO_CONFIG_KEY = 'CALENDARIO_PREFERENCIAS';

export interface CalendarioPreferenciasConfig {
  capacidadDiariaHoras: number;
  monedaPredeterminada: MonedaProyecto;
}

export const CALENDARIO_PREFERENCIAS_DEFAULT: CalendarioPreferenciasConfig = {
  capacidadDiariaHoras: 8,
  monedaPredeterminada: 'PEN'
};

export const CAPACIDAD_DIARIA_MIN_HORAS = 1;
export const CAPACIDAD_DIARIA_MAX_HORAS = 18;

/**
 * Normaliza y acota las preferencias del calendario leídas desde
 * `configuracion_usuario` o payloads externos.
 */
export function normalizarPreferenciasCalendario(raw: unknown): CalendarioPreferenciasConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...CALENDARIO_PREFERENCIAS_DEFAULT };
  }

  const obj = raw as Record<string, unknown>;
  const capacidadRaw = Number(obj.capacidadDiariaHoras);
  const capacidadValida = Number.isFinite(capacidadRaw)
    ? Math.min(CAPACIDAD_DIARIA_MAX_HORAS, Math.max(CAPACIDAD_DIARIA_MIN_HORAS, Number(capacidadRaw.toFixed(1))))
    : CALENDARIO_PREFERENCIAS_DEFAULT.capacidadDiariaHoras;

  const monedaPredeterminada = normalizarMonedaProyecto(obj.monedaPredeterminada);

  return {
    capacidadDiariaHoras: capacidadValida,
    monedaPredeterminada
  };
}

/**
 * Calcula la etiqueta de zona horaria local real del dispositivo a partir de
 * `Date.prototype.getTimezoneOffset()`.
 * Nota: `getTimezoneOffset()` devuelve minutos al Oeste de UTC (p. ej. +300 para GMT-5, -120 para GMT+2, -330 para GMT+5:30).
 */
export function obtenerEtiquetaZonaHorariaLocal(date: Date = new Date()): string {
  const offsetMin = date.getTimezoneOffset();
  if (!Number.isFinite(offsetMin) || offsetMin === 0) {
    return 'UTC';
  }
  const signo = offsetMin > 0 ? '-' : '+';
  const absMin = Math.abs(Math.round(offsetMin));
  const horas = Math.floor(absMin / 60);
  const minutos = absMin % 60;
  if (minutos === 0) {
    return `GMT${signo}${horas}`;
  }
  return `GMT${signo}${horas}:${String(minutos).padStart(2, '0')}`;
}

/**
 * Valida estrictamente que una URL externa (Google Meet, htmlLink de Google Calendar, etc.)
 * utilice protocolo HTTPS seguro, bloqueando esquemas peligrosos como `javascript:` o `data:`.
 */
export function esUrlHttpsSegura(url?: string | null): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
