/**
 * ============================================================================
 * ARCHIVO: src/utils/tarjetasCalendarioHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-06 (Fase 6 — Proyección de Tarjetas en Calendario y Cockpit)
 * DESCRIPCIÓN: Helper puro (0 `any`) que proyecta eventos virtuales de Corte TC
 *              y Vencimiento Pago TC dentro de un rango [fechaInicio, fechaFin],
 *              ajustando días 29-31 a meses cortos y calculando monto del ciclo.
 * ============================================================================
 */

import type {
  CuentaFinancieraRecord,
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  TransferenciaFinancieraRecord
} from '../types';
import { calcularEstadoCuentaCiclo } from './cuentasFinancierasHelpers';

export type TipoEventoTarjetaCalendario = 'CORTE_TC' | 'PAGO_TC';

export interface EventoTarjetaCalendario {
  id: string;
  cuentaId: string;
  codigoLegado: string;
  nombreTarjeta: string;
  tipoEvento: TipoEventoTarjetaCalendario;
  fecha: string; // YYYY-MM-DD
  moneda: 'PEN' | 'USD' | 'EUR';
  montoEstimadoCiclo: number;
  titulo: string;
}

function parseIso(fechaIso: string): { anio: number; mes0: number; dia: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((fechaIso || '').trim());
  if (!m) return null;
  return { anio: Number(m[1]), mes0: Number(m[2]) - 1, dia: Number(m[3]) };
}

function construirFechaMesSegura(anio: number, mes0: number, diaDeseado: number): string {
  const totalMeses = anio * 12 + mes0;
  const anioReal = Math.floor(totalMeses / 12);
  const mesReal = ((totalMeses % 12) + 12) % 12;
  const ultimoDia = new Date(anioReal, mesReal + 1, 0).getDate();
  const diaFinal = Math.min(Math.max(1, Math.round(diaDeseado)), ultimoDia);
  return `${anioReal}-${String(mesReal + 1).padStart(2, '0')}-${String(diaFinal).padStart(2, '0')}`;
}

function sumarDiasIso(fechaIso: string, dias: number): string {
  const p = parseIso(fechaIso);
  if (!p) return fechaIso;
  const dt = new Date(p.anio, p.mes0, p.dia + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export interface GenerarEventosTarjetasParams {
  cuentas: readonly CuentaFinancieraRecord[];
  gastos: readonly GastoRecord[];
  ingresos: readonly IngresoRecord[];
  cuotas: readonly CuotaRecord[];
  transferencias: readonly TransferenciaFinancieraRecord[];
  fechaInicio: string;
  fechaFin: string;
  tcUsd?: number;
  tcEur?: number;
}

/**
 * Proyecta eventos virtuales de Corte TC y Vencimiento Pago TC para todas las
 * tarjetas de crédito activas dentro del rango [fechaInicio, fechaFin].
 */
export function generarEventosTarjetasEnRango({
  cuentas,
  gastos,
  ingresos,
  cuotas,
  transferencias,
  fechaInicio,
  fechaFin,
  tcUsd = 3.75,
  tcEur = 4.10
}: GenerarEventosTarjetasParams): EventoTarjetaCalendario[] {
  const ini = parseIso(fechaInicio);
  const fin = parseIso(fechaFin);
  if (!ini || !fin) return [];

  const inicioNorm = fechaInicio.split('T')[0];
  const finNorm = fechaFin.split('T')[0];
  if (finNorm < inicioNorm) return [];

  const mesIdxInicio = ini.anio * 12 + ini.mes0 - 1;
  const mesIdxFin = fin.anio * 12 + fin.mes0 + 1;

  const eventos: EventoTarjetaCalendario[] = [];

  for (const cuenta of cuentas) {
    if (cuenta.activa === false || cuenta.tipo_cuenta !== 'TARJETA_CREDITO') continue;

    const diaCorte = Math.min(31, Math.max(1, Math.round(cuenta.dia_corte || 25)));
    const diaPago = Math.min(31, Math.max(1, Math.round(cuenta.dia_pago || 10)));
    const moneda = cuenta.moneda || 'PEN';
    const simbolo = moneda === 'USD' ? '$' : moneda === 'EUR' ? '€' : 'S/';

    for (let mIdx = mesIdxInicio; mIdx <= mesIdxFin; mIdx++) {
      const anio = Math.floor(mIdx / 12);
      const mes0 = ((mIdx % 12) + 12) % 12;

      const fechaCorte = construirFechaMesSegura(anio, mes0, diaCorte);
      const fechaCorteAnterior = construirFechaMesSegura(anio, mes0 - 1, diaCorte);
      const cicloInicio = sumarDiasIso(fechaCorteAnterior, 1);

      const mesPago = diaPago <= diaCorte ? mes0 + 1 : mes0;
      const fechaPago = construirFechaMesSegura(anio, mesPago, diaPago);

      const corteEnRango = fechaCorte >= inicioNorm && fechaCorte <= finNorm;
      const pagoEnRango = fechaPago >= inicioNorm && fechaPago <= finNorm;

      if (!corteEnRango && !pagoEnRango) continue;

      const estadoCiclo = calcularEstadoCuentaCiclo(
        cuenta,
        gastos,
        ingresos,
        cuotas,
        transferencias,
        cicloInicio,
        fechaCorte,
        tcUsd,
        tcEur,
        fechaPago
      );
      const montoEst = estadoCiclo.totalAPagar;
      const montoTexto = montoEst > 0 ? ` · ${simbolo} ${montoEst.toFixed(2)}` : '';

      if (corteEnRango) {
        eventos.push({
          id: `tc-corte-${cuenta.id}-${fechaCorte}`,
          cuentaId: cuenta.id,
          codigoLegado: cuenta.codigo_legado || 'CTA',
          nombreTarjeta: cuenta.nombre,
          tipoEvento: 'CORTE_TC',
          fecha: fechaCorte,
          moneda,
          montoEstimadoCiclo: montoEst,
          titulo: `Corte TC ${cuenta.nombre}${montoTexto}`
        });
      }

      if (pagoEnRango) {
        eventos.push({
          id: `tc-pago-${cuenta.id}-${fechaPago}`,
          cuentaId: cuenta.id,
          codigoLegado: cuenta.codigo_legado || 'CTA',
          nombreTarjeta: cuenta.nombre,
          tipoEvento: 'PAGO_TC',
          fecha: fechaPago,
          moneda,
          montoEstimadoCiclo: montoEst,
          titulo: `Pago TC ${cuenta.nombre}${montoTexto}`
        });
      }
    }
  }

  return eventos.sort((a, b) => a.fecha.localeCompare(b.fecha));
}
