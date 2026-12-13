/**
 * ============================================================================
 * ARCHIVO: src/utils/finanzasHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-GASTOS-02 / REQ-FINANZAS-01
 * DESCRIPCIÓN: Helpers puros y deterministas de clasificación de segmento
 *              (Proyectos vs Personal), conversión multimoneda, cálculo de días
 *              del periodo y coincidencia de periodos inmune a UTC-5.
 * ============================================================================
 */

import type { GastoRecord, IngresoRecord, ProyectoRecord } from '../types';

export type SegmentoFinanzas = 'TODOS' | 'PROYECTOS' | 'PERSONAL';
export type PeriodoFinanzas = 'MES_ACTUAL' | 'MES_ANTERIOR' | 'ULTIMOS_3_MESES' | 'ANIO_ACTUAL' | 'TODOS';

export const TIPO_CAMBIO_CONFIG_KEY = 'pmo_tipo_cambio';

export interface TipoCambioConfig {
  usd: number;
  eur: number;
  updated_at: string;
}

export const DEFAULT_TIPO_CAMBIO: TipoCambioConfig = {
  usd: 3.75,
  eur: 4.10,
  updated_at: ''
};

type RegistroFlexible = Record<string, unknown>;

function leerTexto(obj: RegistroFlexible | null | undefined, ...claves: string[]): string {
  if (!obj) return '';
  for (const k of claves) {
    const val = obj[k];
    if (typeof val === 'string' && val.trim() !== '') return val.trim();
  }
  return '';
}

function leerNumero(obj: RegistroFlexible | null | undefined, ...claves: string[]): number {
  if (!obj) return 0;
  for (const k of claves) {
    const val = obj[k];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '') {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return 0;
}

/**
 * Helper canónico y puro para clasificar si un gasto pertenece al segmento PROYECTOS o PERSONAL.
 * Protege contra discrepancias en tipo_origen y prefijos de id_origen_vinculado / id_proyecto.
 */
export function esGastoDeProyecto(g: Partial<GastoRecord> | RegistroFlexible | null | undefined): boolean {
  if (!g) return false;
  const rec = g as RegistroFlexible;
  const origen = leerTexto(rec, 'tipo_origen').toUpperCase();
  const vinc = leerTexto(rec, 'id_origen_vinculado', 'ID_Origen_Vinculado', 'id_tarea', 'ID_Tarea').toUpperCase();
  const proyIdRaw = leerTexto(rec, 'id_proyecto', 'ID_Proyecto').toUpperCase();
  const proyId =
    proyIdRaw !== 'NINGUNO' &&
    (proyIdRaw.startsWith('PRO-') || proyIdRaw.startsWith('PRY-') || proyIdRaw.startsWith('P000') || Boolean(rec.id_proyecto))
      ? proyIdRaw
      : '';

  // Origen explícito de Proyecto o Tarea
  if (origen === 'PROYECTO' || origen === 'TAREA' || origen === 'TAREA_PROYECTO') return true;
  // Origen explícito de Actividad Personal
  if (origen === 'ACTIVIDAD_PERSONAL' || origen === 'PERSONAL') return false;
  // Vinculación explícita a Actividad / Hábito
  if (vinc.startsWith('ACT-') || vinc.startsWith('HAB-')) return false;
  // Id de proyecto directo o vinculación a entidad de proyectos (PRY, TAR, WP, HIT)
  if (Boolean(proyId) || vinc.startsWith('PRY-') || vinc.startsWith('TAR-') || vinc.startsWith('WP-') || vinc.startsWith('HIT-')) return true;

  return false;
}

/**
 * Resuelve de forma determinista el costo ejecutado (AC) y cantidad de gastos imputados a un proyecto,
 * soportando imputación directa (id_proyecto / ID_Proyecto / id_origen_vinculado) o indirecta
 * a través de tareas (tarea -> proyecto) e hitos (hito -> proyecto).
 */
export function resolverCostoEjecutadoProyecto(
  p: Partial<ProyectoRecord> | RegistroFlexible | null | undefined,
  gastos: ReadonlyArray<Partial<GastoRecord> | RegistroFlexible> = [],
  tareasAProyectoMap?: Map<string, string>,
  hitosAProyectoMap?: Map<string, string>
): { ac: number; cantidadGastos: number; esDinamico: boolean } {
  if (!p) return { ac: 0, cantidadGastos: 0, esDinamico: false };
  const pRec = p as RegistroFlexible;
  const pCod = leerTexto(pRec, 'codigo_legado', 'ID_Proyecto').toUpperCase();
  const pId = leerTexto(pRec, 'id').toUpperCase();

  let totalDinamico = 0;
  let cantidad = 0;

  for (const g of gastos) {
    const gRec = g as RegistroFlexible;
    const monto = leerNumero(gRec, 'monto_pen', 'monto_original');
    const proyDirecto = leerTexto(gRec, 'id_proyecto', 'ID_Proyecto').toUpperCase();
    const vinc = leerTexto(gRec, 'id_origen_vinculado', 'ID_Origen_Vinculado', 'id_tarea', 'ID_Tarea').toUpperCase();
    const hitoGasto = leerTexto(gRec, 'ID_Hito', 'id_hito').toUpperCase();

    let coincide = false;

    // Coincidencia directa con código o ID del proyecto
    if (proyDirecto && proyDirecto !== 'NINGUNO' && (proyDirecto === pCod || proyDirecto === pId)) {
      coincide = true;
    } else if (vinc && (vinc === pCod || vinc === pId)) {
      coincide = true;
    } else if (vinc && tareasAProyectoMap && (tareasAProyectoMap.get(vinc) === pCod || tareasAProyectoMap.get(vinc) === pId)) {
      coincide = true;
    } else if (vinc && hitosAProyectoMap && (hitosAProyectoMap.get(vinc) === pCod || hitosAProyectoMap.get(vinc) === pId)) {
      coincide = true;
    } else if (hitoGasto && hitosAProyectoMap && (hitosAProyectoMap.get(hitoGasto) === pCod || hitosAProyectoMap.get(hitoGasto) === pId)) {
      coincide = true;
    }

    if (coincide) {
      totalDinamico += monto;
      cantidad += 1;
    }
  }

  const fallback = leerNumero(pRec, 'costo_ejecutado_real_pen', 'Costo_Ejecutado_Real_PEN');
  const acFinal = totalDinamico > 0 ? totalDinamico : fallback;

  return {
    ac: acFinal,
    cantidadGastos: cantidad,
    esDinamico: totalDinamico > 0
  };
}

/**
 * Helper canónico y puro para clasificar si un ingreso pertenece al segmento PROYECTOS o PERSONAL.
 */
export function esIngresoDeProyecto(i: Partial<IngresoRecord> | RegistroFlexible | null | undefined): boolean {
  if (!i) return false;
  const origen = leerTexto(i as RegistroFlexible, 'tipo_origen').toUpperCase();
  return origen === 'PROYECTO' || origen === 'PROYECTOS';
}

/**
 * Helper canónico inmune a bugs de huso horario UTC (evita desfase de medianoche en UTC-5).
 * Evalúa localmente año, mes y día a partir de strings 'YYYY-MM-DD'.
 */
export function coincideFechaConPeriodo(
  fechaStr: string | undefined | null,
  periodo: PeriodoFinanzas,
  mesHoy: number,
  anioHoy: number,
  mesAnt: number,
  anioAnt: number
): boolean {
  if (periodo === 'TODOS') return true;
  if (!fechaStr || typeof fechaStr !== 'string') return false;
  const limpio = fechaStr.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(limpio)) return false;

  const partes = limpio.split('-');
  const anio = Number(partes[0]);
  const mes = Number(partes[1]) - 1; // 0-based
  const dia = Number(partes[2]);
  if (
    !Number.isInteger(anio) ||
    !Number.isInteger(mes) ||
    !Number.isInteger(dia) ||
    mes < 0 ||
    mes > 11 ||
    dia < 1 ||
    dia > 31
  ) {
    return false;
  }

  if (periodo === 'MES_ACTUAL') {
    return mes === mesHoy && anio === anioHoy;
  }
  if (periodo === 'MES_ANTERIOR') {
    return mes === mesAnt && anio === anioAnt;
  }
  if (periodo === 'ANIO_ACTUAL') {
    return anio === anioHoy;
  }
  if (periodo === 'ULTIMOS_3_MESES') {
    const dItem = new Date(anio, mes, dia, 12, 0, 0);
    const dInicio = new Date(anioHoy, mesHoy - 2, 1, 0, 0, 0, 0);
    const dFin = new Date(anioHoy, mesHoy + 1, 0, 23, 59, 59, 999);
    return dItem >= dInicio && dItem <= dFin;
  }
  return false;
}

/**
 * Convierte un monto en PEN, USD o EUR hacia PEN usando los tipos de cambio provistos.
 */
export function convertirAPen(
  monto: number,
  moneda: string | undefined | null,
  tcUsd: number = DEFAULT_TIPO_CAMBIO.usd,
  tcEur: number = DEFAULT_TIPO_CAMBIO.eur
): number {
  const base = Number.isFinite(monto) ? monto : 0;
  const mon = String(moneda || 'PEN').trim().toUpperCase();
  if (mon === 'USD') {
    const tc = Number.isFinite(tcUsd) && tcUsd > 0 ? tcUsd : DEFAULT_TIPO_CAMBIO.usd;
    return Number((base * tc).toFixed(2));
  }
  if (mon === 'EUR') {
    const tc = Number.isFinite(tcEur) && tcEur > 0 ? tcEur : DEFAULT_TIPO_CAMBIO.eur;
    return Number((base * tc).toFixed(2));
  }
  return Number(base.toFixed(2));
}

/**
 * Calcula la cantidad real de días calendario que cubre un periodo financiero (mínimo 1).
 */
export function calcularDiasDelPeriodo(
  periodo: PeriodoFinanzas,
  hoy: Date = new Date()
): number {
  const anioHoy = hoy.getFullYear();
  const mesHoy = hoy.getMonth();

  if (periodo === 'MES_ACTUAL') {
    return Math.max(1, new Date(anioHoy, mesHoy + 1, 0).getDate());
  }
  if (periodo === 'MES_ANTERIOR') {
    return Math.max(1, new Date(anioHoy, mesHoy, 0).getDate());
  }
  if (periodo === 'ULTIMOS_3_MESES') {
    const inicio = new Date(anioHoy, mesHoy - 2, 1, 12, 0, 0);
    const fin = new Date(anioHoy, mesHoy + 1, 0, 12, 0, 0);
    const diff = Math.round((fin.getTime() - inicio.getTime()) / 86400000) + 1;
    return Math.max(1, diff);
  }
  if (periodo === 'ANIO_ACTUAL') {
    const inicioAnio = new Date(anioHoy, 0, 1, 12, 0, 0);
    const finAnio = new Date(anioHoy, 11, 31, 12, 0, 0);
    return Math.round((finAnio.getTime() - inicioAnio.getTime()) / 86400000) + 1;
  }
  // 'TODOS': aproximación conservadora anual (365 días)
  return 365;
}
