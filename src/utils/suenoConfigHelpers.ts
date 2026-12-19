/**
 * ============================================================================
 * ARCHIVO: src/utils/suenoConfigHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SUENO-01 (Configuración del Plan de Sueño y Horarios L-V / S-D)
 * DESCRIPCIÓN: Helpers puros para normalizar y resolver el plan de sueño
 *              almacenado en db.configuracion_usuario bajo SUENO_CONFIG_KEY.
 * ============================================================================
 */

import type { PlanSuenoConfig } from '../types';

export const SUENO_CONFIG_KEY = 'pmo_plan_sueno_config';

export const PLAN_SUENO_DEFAULT: PlanSuenoConfig = {
  lv_hora_dormir: '23:00',
  lv_hora_despertar: '07:00',
  sd_hora_dormir: '23:30',
  sd_hora_despertar: '07:30',
  wind_down_min: 30,
  incluir_siestas_en_balance: true,
  umbral_siesta_tardia_min: 360
};

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function esHoraValidaHHMM(valor: unknown): valor is string {
  return typeof valor === 'string' && HHMM_REGEX.test(valor.trim());
}

function parsearMinutosSimple(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

/**
 * Normaliza un objeto arbitrario recibido desde KV/Supabase a un PlanSuenoConfig seguro.
 */
export function normalizarPlanSuenoConfig(raw: unknown): PlanSuenoConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...PLAN_SUENO_DEFAULT };
  }
  const obj = raw as Record<string, unknown>;

  const windDownRaw = Number(obj.wind_down_min);
  const windDownMin = Number.isFinite(windDownRaw)
    ? Math.min(180, Math.max(0, Math.round(windDownRaw)))
    : PLAN_SUENO_DEFAULT.wind_down_min;

  const umbralRaw = Number(obj.umbral_siesta_tardia_min);
  const umbralSiestaTardiaMin = Number.isFinite(umbralRaw)
    ? Math.min(720, Math.max(120, Math.round(umbralRaw)))
    : PLAN_SUENO_DEFAULT.umbral_siesta_tardia_min;

  return {
    lv_hora_dormir: esHoraValidaHHMM(obj.lv_hora_dormir)
      ? obj.lv_hora_dormir.trim()
      : PLAN_SUENO_DEFAULT.lv_hora_dormir,
    lv_hora_despertar: esHoraValidaHHMM(obj.lv_hora_despertar)
      ? obj.lv_hora_despertar.trim()
      : PLAN_SUENO_DEFAULT.lv_hora_despertar,
    sd_hora_dormir: esHoraValidaHHMM(obj.sd_hora_dormir)
      ? obj.sd_hora_dormir.trim()
      : PLAN_SUENO_DEFAULT.sd_hora_dormir,
    sd_hora_despertar: esHoraValidaHHMM(obj.sd_hora_despertar)
      ? obj.sd_hora_despertar.trim()
      : PLAN_SUENO_DEFAULT.sd_hora_despertar,
    wind_down_min: windDownMin,
    incluir_siestas_en_balance:
      typeof obj.incluir_siestas_en_balance === 'boolean'
        ? obj.incluir_siestas_en_balance
        : PLAN_SUENO_DEFAULT.incluir_siestas_en_balance,
    umbral_siesta_tardia_min: umbralSiestaTardiaMin
  };
}

/**
 * Determina si una fecha YYYY-MM-DD cae en sábado (6) o domingo (0) en calendario local.
 */
export function esFinDeSemanaIso(fechaIso: string): boolean {
  const partes = String(fechaIso || '').split('-').map(Number);
  if (partes.length !== 3 || partes.some((n) => !Number.isFinite(n))) {
    return false;
  }
  const fechaLocal = new Date(partes[0], partes[1] - 1, partes[2]);
  const dia = fechaLocal.getDay();
  return dia === 0 || dia === 6;
}

export interface PlanSuenoDiaResuelto {
  horaDormir: string;
  horaDespertar: string;
  duracionMetaMin: number;
  esFinDeSemana: boolean;
  windDownMin: number;
}

/**
 * Resuelve el horario objetivo de sueño (L-V vs S-D) para una fecha YYYY-MM-DD.
 */
export function obtenerPlanParaFecha(
  fechaIso: string,
  config?: Partial<PlanSuenoConfig> | null
): PlanSuenoDiaResuelto {
  const cfg = normalizarPlanSuenoConfig(config);
  const finDeSemana = esFinDeSemanaIso(fechaIso);
  const horaDormir = finDeSemana ? cfg.sd_hora_dormir : cfg.lv_hora_dormir;
  const horaDespertar = finDeSemana ? cfg.sd_hora_despertar : cfg.lv_hora_despertar;

  const ini = parsearMinutosSimple(horaDormir);
  const fin = parsearMinutosSimple(horaDespertar);
  let duracionMetaMin = fin - ini;
  if (duracionMetaMin <= 0) {
    duracionMetaMin += 1440;
  }

  return {
    horaDormir,
    horaDespertar,
    duracionMetaMin,
    esFinDeSemana: finDeSemana,
    windDownMin: cfg.wind_down_min
  };
}

/**
 * Convierte la hora de dormir planificada a decimal para cálculos de fin de jornada
 * (ej. '23:00' -> 23, '23:30' -> 23.5, '00:30' -> 24.5 con cruce de medianoche 00:00..04:59).
 */
export function obtenerFinJornadaDecimal(
  fechaIso: string,
  config?: Partial<PlanSuenoConfig> | null
): number {
  const plan = obtenerPlanParaFecha(fechaIso, config);
  const [hStr, mStr] = plan.horaDormir.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) {
    return 23;
  }
  const baseHora = h < 5 ? 24 + h : h;
  return Number((baseHora + m / 60).toFixed(2));
}
