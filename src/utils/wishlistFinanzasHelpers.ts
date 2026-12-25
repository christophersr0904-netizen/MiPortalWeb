/**
 * ============================================================================
 * ARCHIVO: src/utils/wishlistFinanzasHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-03 (Fase 3 — Wishlist Inteligente Read-Only)
 * DESCRIPCIÓN: Motor puro (0 `any`) para calcular el comparativo read-only de
 *              Referencia de Liquidez de una Wishlist sin mutar presupuestos
 *              ni flujo de caja, más fecha local inmune a desfase UTC.
 * ============================================================================
 */

import type {
  CuentaFinancieraRecord,
  GastoRecord,
  IngresoRecord,
  TransferenciaFinancieraRecord,
  CuotaRecord
} from '../types';
import { convertirAPen, DEFAULT_TIPO_CAMBIO } from './finanzasHelpers';
import { calcularResumenCuenta } from './cuentasFinancierasHelpers';

export type EstadoReferenciaLiquidez = 'HOLGADO' | 'AJUSTADO' | 'EXCEDE' | 'SIN_CUENTAS';

export interface ReferenciaLiquidezWishlist {
  montoPen: number;
  liquidezDisponiblePen: number;
  porcentajeImpacto: number;
  estado: EstadoReferenciaLiquidez;
}

export interface ParametrosLiquidezWishlist {
  montoEstimado: number;
  moneda: string;
  cuentas: readonly CuentaFinancieraRecord[];
  gastos: readonly GastoRecord[];
  ingresos: readonly IngresoRecord[];
  transferencias: readonly TransferenciaFinancieraRecord[];
  cuotas: readonly CuotaRecord[];
  tcUsd?: number;
  tcEur?: number;
}

/**
 * Devuelve la fecha local en formato `YYYY-MM-DD` (inmune a saltos UTC en medianoche).
 */
export function obtenerFechaLocalIsoHoy(ahora: Date = new Date()): string {
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, '0');
  const d = String(ahora.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * REQ-NOTAS-09: Suma `offsetMeses` a una fecha base haciendo clamping al último día válido
 * del mes destino (ej. 31 ene + 1 mes -> 28/29 feb, evitando desborde a marzo).
 */
export function calcularFechaCuotaMesSeguro(fechaBase: Date, offsetMeses: number): Date {
  const anioBase = fechaBase.getFullYear();
  const mesTargetTotal = fechaBase.getMonth() + offsetMeses;
  const anioDestino = anioBase + Math.floor(mesTargetTotal / 12);
  const mesDestino = ((mesTargetTotal % 12) + 12) % 12;
  const ultimoDiaMesDestino = new Date(anioDestino, mesDestino + 1, 0).getDate();
  const diaSeguro = Math.min(fechaBase.getDate(), ultimoDiaMesDestino);
  return new Date(anioDestino, mesDestino, diaSeguro, 12, 0, 0);
}

/**
 * Calcula el comparativo read-only entre el costo estimado de una Wishlist (en PEN)
 * y la liquidez disponible actual en cuentas líquidas activas (excluyendo tarjetas de crédito).
 */
export function calcularReferenciaLiquidezWishlist({
  montoEstimado,
  moneda,
  cuentas,
  gastos,
  ingresos,
  transferencias,
  cuotas,
  tcUsd = DEFAULT_TIPO_CAMBIO.usd,
  tcEur = DEFAULT_TIPO_CAMBIO.eur
}: ParametrosLiquidezWishlist): ReferenciaLiquidezWishlist {
  const montoSanitizado =
    typeof montoEstimado === 'number' && Number.isFinite(montoEstimado) && montoEstimado > 0
      ? montoEstimado
      : 0;
  const tcUsdSeguro =
    typeof tcUsd === 'number' && Number.isFinite(tcUsd) && tcUsd > 0
      ? tcUsd
      : DEFAULT_TIPO_CAMBIO.usd;
  const tcEurSeguro =
    typeof tcEur === 'number' && Number.isFinite(tcEur) && tcEur > 0
      ? tcEur
      : DEFAULT_TIPO_CAMBIO.eur;
  const montoPen = convertirAPen(montoSanitizado, moneda, tcUsdSeguro, tcEurSeguro);
  const cuentasLiquidas = cuentas.filter(
    (c) => c.activa !== false && c.tipo_cuenta !== 'TARJETA_CREDITO'
  );

  if (cuentasLiquidas.length === 0) {
    return {
      montoPen,
      liquidezDisponiblePen: 0,
      porcentajeImpacto: 0,
      estado: 'SIN_CUENTAS'
    };
  }

  const liquidezTotal = cuentasLiquidas.reduce((acc, cuenta) => {
    const resumen = calcularResumenCuenta(
      cuenta,
      gastos,
      ingresos,
      transferencias,
      cuotas,
      tcUsd,
      tcEur
    );
    return acc + resumen.saldoActualPen;
  }, 0);

  const liquidezDisponiblePen = Math.round(liquidezTotal * 100) / 100;

  if (liquidezDisponiblePen <= 0) {
    return {
      montoPen,
      liquidezDisponiblePen,
      porcentajeImpacto: montoPen > 0 ? 100 : 0,
      estado: montoPen > 0 ? 'EXCEDE' : 'HOLGADO'
    };
  }

  const porcentajeImpacto = Math.round((montoPen / liquidezDisponiblePen) * 1000) / 10;
  let estado: EstadoReferenciaLiquidez = 'HOLGADO';
  if (porcentajeImpacto > 100) {
    estado = 'EXCEDE';
  } else if (porcentajeImpacto >= 30) {
    estado = 'AJUSTADO';
  }

  return {
    montoPen,
    liquidezDisponiblePen,
    porcentajeImpacto,
    estado
  };
}
