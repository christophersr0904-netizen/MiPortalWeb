/**
 * ============================================================================
 * ARCHIVO: src/utils/finanzasProyectoHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-PORTAFOLIO-04 (Fase 3 — Finanzas Completas, Ingresos y ROI)
 * DESCRIPCIÓN: Helpers puros para vincular ingresos a proyectos sin falsos
 *              positivos (regresión startsWith('')) y calcular Balance Neto,
 *              Margen % y ROI % protegidos contra división por cero.
 * ============================================================================
 */

import type { IngresoRecord } from '../types';

export interface RentabilidadProyecto {
  ingresosTotales: number;
  ingresosCobrados: number;
  ingresosPendientes: number;
  balanceNetoReal: number;
  balanceNetoProyectado: number;
  margenPct: number | null;
  roiPct: number | null;
}

export function esIngresoCobrado(ingreso: Pick<IngresoRecord, 'estado_cobro'>): boolean {
  const est = String(ingreso.estado_cobro || '').trim().toUpperCase();
  if (!est) return true;
  return est === 'COBRADO' || est === 'PAGADO' || est === 'REAL' || est === 'EJECUTADO';
}

export function obtenerMontoIngresoProyecto(
  ingreso: Pick<IngresoRecord, 'monto_pen' | 'monto_original'>
): number {
  const monto = Number(ingreso.monto_pen ?? ingreso.monto_original ?? 0);
  return Number.isFinite(monto) && monto > 0 ? monto : 0;
}

/**
 * Determina de forma determinista si un ingreso pertenece a un proyecto.
 * Exige claves no vacías (`length > 0`) para prevenir el bug `startsWith('')`.
 */
export function esIngresoDeProyecto(
  ingreso: Partial<IngresoRecord>,
  proyectoId?: string | null,
  proyectoCodigo?: string | null
): boolean {
  const idProyTarget = String(proyectoId || '').trim().toUpperCase();
  const codProyTarget = String(proyectoCodigo || '').trim().toUpperCase();
  if (!idProyTarget && !codProyTarget) return false;

  const ingProyId = String(ingreso.id_proyecto || '').trim().toUpperCase();
  const orig = String(ingreso.id_origen_vinculado || ingreso.ID_Origen_Vinculado || '')
    .trim()
    .toUpperCase();

  if (ingProyId.length > 0) {
    if (
      (idProyTarget.length > 0 && ingProyId === idProyTarget) ||
      (codProyTarget.length > 0 && ingProyId === codProyTarget)
    ) {
      return true;
    }
  }

  if (orig.length > 0) {
    if (
      (codProyTarget.length > 0 && orig === codProyTarget) ||
      (idProyTarget.length > 0 && orig === idProyTarget)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Agrupa ingresos cobrados y pendientes de una lista de ingresos ya filtrados del proyecto.
 */
export function resumirIngresosProyecto(ingresos: IngresoRecord[]): {
  ingresosCobrados: number;
  ingresosPendientes: number;
} {
  let cobrados = 0;
  let pendientes = 0;

  for (const ing of ingresos) {
    const monto = obtenerMontoIngresoProyecto(ing);
    if (monto <= 0) continue;
    if (esIngresoCobrado(ing)) {
      cobrados += monto;
    } else {
      pendientes += monto;
    }
  }

  return {
    ingresosCobrados: Number(cobrados.toFixed(2)),
    ingresosPendientes: Number(pendientes.toFixed(2))
  };
}

/**
 * Calcula Balance Neto, Margen % y ROI % con protección estricta contra división por cero.
 */
export function calcularRentabilidadProyecto(params: {
  ac: number;
  ingresosCobrados: number;
  ingresosPendientes: number;
}): RentabilidadProyecto {
  const ac = Number.isFinite(params.ac) ? Math.max(0, params.ac) : 0;
  const ingresosCobrados = Number.isFinite(params.ingresosCobrados)
    ? Math.max(0, params.ingresosCobrados)
    : 0;
  const ingresosPendientes = Number.isFinite(params.ingresosPendientes)
    ? Math.max(0, params.ingresosPendientes)
    : 0;

  const ingresosTotales = Number((ingresosCobrados + ingresosPendientes).toFixed(2));
  const balanceNetoReal = Number((ingresosCobrados - ac).toFixed(2));
  const balanceNetoProyectado = Number((ingresosTotales - ac).toFixed(2));

  const margenPct =
    ingresosCobrados > 0
      ? Number((((ingresosCobrados - ac) / ingresosCobrados) * 100).toFixed(1))
      : null;

  const roiPct =
    ac > 0
      ? Number((((ingresosCobrados - ac) / ac) * 100).toFixed(1))
      : null;

  return {
    ingresosTotales,
    ingresosCobrados: Number(ingresosCobrados.toFixed(2)),
    ingresosPendientes: Number(ingresosPendientes.toFixed(2)),
    balanceNetoReal,
    balanceNetoProyectado,
    margenPct,
    roiPct
  };
}
