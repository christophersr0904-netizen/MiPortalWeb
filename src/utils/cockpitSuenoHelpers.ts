/**
 * ============================================================================
 * ARCHIVO: src/utils/cockpitSuenoHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SUENO-04 (Estado Wind-Down y Fin de Jornada Dinámico en Cockpit)
 * DESCRIPCIÓN: Helpers puros (0 `any`, 0 emojis) para evaluar las 4 fases de
 *              descanso diario en DailyCockpit, calcular fin de jornada con
 *              margen wind-down y manejar cruce de medianoche sin valores negativos.
 * ============================================================================
 */

import type { PlanSuenoConfig, RegistroSuenoRecord } from '../types';
import {
  normalizarPlanSuenoConfig,
  obtenerPlanParaFecha
} from './suenoConfigHelpers';
import {
  formatearDuracionHorasMin,
  horaAMinutos,
  minutosAHora
} from './suenoHelpers';
import { desplazarFechaIso } from './suenoUiHelpers';

export type FaseWindDown = 'EN_DESCANSO' | 'DIA' | 'WIND_DOWN' | 'HORA_DORMIR';

export interface EstadoWindDownCockpit {
  fase: FaseWindDown;
  horaDormirObj: string;
  horaDespertarObj: string;
  horaDesconexion: string;
  minutosHastaDormir: number | null;
  etiquetaCompacta: string;
  tooltip: string;
  fechaClaveDestino: string;
}

/**
 * Calcula el fin de jornada productiva en horas decimales descontando
 * wind_down_min respecto a la hora objetivo de dormir (con cruce 00:00..04:59 -> +24h).
 * Ejemplo: dormir 22:30 con wind_down 30m -> 22.0; dormir 00:30 con wind_down 30m -> 24.0.
 */
export function obtenerFinJornadaConWindDownDecimal(
  fechaHoyIso: string,
  config?: Partial<PlanSuenoConfig> | null,
  registroManana?: RegistroSuenoRecord | null
): number {
  const cfg = normalizarPlanSuenoConfig(config);
  const fechaMananaIso = desplazarFechaIso(fechaHoyIso, 1);
  const planManana = obtenerPlanParaFecha(fechaMananaIso, cfg);
  const horaDormirObj =
    registroManana?.hora_dormir && registroManana.hora_dormir.trim()
      ? registroManana.hora_dormir.trim()
      : planManana.horaDormir;

  const dormirRawMin = horaAMinutos(horaDormirObj);
  const dormirExtMin = dormirRawMin < 5 * 60 ? dormirRawMin + 1440 : dormirRawMin;
  const finUtilMin = Math.max(0, dormirExtMin - cfg.wind_down_min);
  return Number((finUtilMin / 60).toFixed(2));
}

/**
 * Evalúa la fase actual de descanso/wind-down en el Cockpit según minutosActuales
 * (0..1439) y la configuración de sueño L-V / S-D.
 */
export function evaluarEstadoWindDown(
  minutosActuales: number,
  fechaHoyIso: string,
  config?: Partial<PlanSuenoConfig> | null,
  registroHoy?: RegistroSuenoRecord | null,
  registroManana?: RegistroSuenoRecord | null
): EstadoWindDownCockpit {
  const cfg = normalizarPlanSuenoConfig(config);
  const fechaMananaIso = desplazarFechaIso(fechaHoyIso, 1);
  const planHoy = obtenerPlanParaFecha(fechaHoyIso, cfg);
  const planManana = obtenerPlanParaFecha(fechaMananaIso, cfg);

  const horaDespertarObj =
    registroHoy?.hora_despertar && registroHoy.hora_despertar.trim()
      ? registroHoy.hora_despertar.trim()
      : planHoy.horaDespertar;

  const horaDormirObj =
    registroManana?.hora_dormir && registroManana.hora_dormir.trim()
      ? registroManana.hora_dormir.trim()
      : planManana.horaDormir;

  const despertarHoyMin = horaAMinutos(horaDespertarObj);
  const dormirRawMin = horaAMinutos(horaDormirObj);
  const dormirExtMin = dormirRawMin < 5 * 60 ? dormirRawMin + 1440 : dormirRawMin;
  const horaDesconexion = minutosAHora(dormirExtMin - cfg.wind_down_min);

  const minutosSeguros = Math.max(0, Math.min(1439, Math.round(minutosActuales)));
  const minutosHastaDormir = dormirExtMin - minutosSeguros;

  if (minutosSeguros < despertarHoyMin) {
    return {
      fase: 'EN_DESCANSO',
      horaDormirObj,
      horaDespertarObj,
      horaDesconexion,
      minutosHastaDormir: null,
      etiquetaCompacta: 'Descanso',
      tooltip: `En horario de descanso (despertar ${horaDespertarObj}). Toca para registrar tu sueno.`,
      fechaClaveDestino: fechaHoyIso
    };
  }

  if (minutosHastaDormir <= 0) {
    return {
      fase: 'HORA_DORMIR',
      horaDormirObj,
      horaDespertarObj,
      horaDesconexion,
      minutosHastaDormir: 0,
      etiquetaCompacta: 'Dormir ya',
      tooltip: `Hora objetivo de dormir alcanzada (${horaDormirObj}). Toca para abrir control de sueno.`,
      fechaClaveDestino: fechaMananaIso
    };
  }

  if (minutosHastaDormir <= cfg.wind_down_min) {
    return {
      fase: 'WIND_DOWN',
      horaDormirObj,
      horaDespertarObj,
      horaDesconexion,
      minutosHastaDormir,
      etiquetaCompacta: `Wind-down ${minutosHastaDormir}m`,
      tooltip: `Desconexion activa (${horaDesconexion}): faltan ${minutosHastaDormir} min para dormir (${horaDormirObj}). Toca para gestionar descanso.`,
      fechaClaveDestino: fechaMananaIso
    };
  }

  const tieneDuracionAnoche =
    typeof registroHoy?.duracion_real_min === 'number' && registroHoy.duracion_real_min > 0;

  return {
    fase: 'DIA',
    horaDormirObj,
    horaDespertarObj,
    horaDesconexion,
    minutosHastaDormir,
    etiquetaCompacta: tieneDuracionAnoche
      ? formatearDuracionHorasMin(registroHoy.duracion_real_min)
      : `Dormir ${horaDormirObj}`,
    tooltip: tieneDuracionAnoche
      ? `Anoche: ${formatearDuracionHorasMin(registroHoy.duracion_real_min)}. Desconexion ${horaDesconexion} (dormir ${horaDormirObj}, margen ${cfg.wind_down_min}m). Toca para abrir control de sueno.`
      : `Desconexion ${horaDesconexion} · Dormir ${horaDormirObj} (margen ${cfg.wind_down_min}m). Toca para registrar descanso.`,
    fechaClaveDestino: fechaHoyIso
  };
}
