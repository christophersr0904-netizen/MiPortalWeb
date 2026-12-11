/**
 * ============================================================================
 * ARCHIVO: src/utils/monedaHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-PORTAFOLIO-02 (Fase 1 — Moneda Multi-Divisa PEN / USD / EUR)
 * DESCRIPCIÓN: Helpers puros de normalización de moneda, símbolos visuales
 *              y tipo de cambio base para proyectos y gastos.
 * ============================================================================
 */

export type MonedaProyecto = 'PEN' | 'USD' | 'EUR';

export const TIPOS_CAMBIO_BASE: Record<MonedaProyecto, number> = {
  PEN: 1,
  USD: 3.75,
  EUR: 4.1
};

export function normalizarMonedaProyecto(raw?: unknown): MonedaProyecto {
  const clean = typeof raw === 'string' ? raw.trim().toUpperCase() : 'PEN';
  if (clean === 'USD') return 'USD';
  if (clean === 'EUR') return 'EUR';
  return 'PEN';
}

export function obtenerSimboloMoneda(moneda?: unknown): string {
  const norm = normalizarMonedaProyecto(moneda);
  if (norm === 'USD') return '$';
  if (norm === 'EUR') return '€';
  return 'S/';
}

export function calcularTipoCambioMoneda(moneda?: string | null): number {
  return TIPOS_CAMBIO_BASE[normalizarMonedaProyecto(moneda)];
}

export function calcularMontoPenPorMoneda(
  montoOriginal: number,
  moneda?: string | null
): { monedaOriginal: MonedaProyecto; tipoCambio: number; montoPen: number } {
  const monedaOriginal = normalizarMonedaProyecto(moneda);
  const tipoCambio = TIPOS_CAMBIO_BASE[monedaOriginal];
  const montoSeguro = Number.isFinite(montoOriginal) ? Math.max(0, montoOriginal) : 0;
  const montoPen = Number((montoSeguro * tipoCambio).toFixed(2));
  return { monedaOriginal, tipoCambio, montoPen };
}
