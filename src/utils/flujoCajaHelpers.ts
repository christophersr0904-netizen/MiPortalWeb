/**
 * ============================================================================
 * ARCHIVO: src/utils/flujoCajaHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-05 (Fase 5 — Motor Puro de Flujo de Caja por Periodos)
 * DESCRIPCIÓN: Proyección temporal encadenada (Mensual, Trimestral, Anual) en PEN,
 *              sin doble conteo de cuotas liquidadas, con desgravamen y detección de déficit.
 * ============================================================================
 */

import type {
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  CuentaFinancieraRecord
} from '../types';
import { convertirAPen } from './finanzasHelpers';

export type GranularidadFlujoCaja = 'MENSUAL' | 'TRIMESTRAL' | 'ANUAL';

export interface FilaFlujoCajaPeriodo {
  clave: string;
  etiqueta: string;
  fechaInicio: string;
  fechaFin: string;
  esActual: boolean;
  saldoInicialPen: number;
  ingresosRealesPen: number;
  ingresosProgramadosPen: number;
  egresosRealesPen: number;
  egresosProgramadosPen: number;
  cuotasPendientesPen: number;
  desgravamenEstimadoPen: number;
  flujoNetoPen: number;
  saldoFinalProyectadoPen: number;
  enDeficit: boolean;
}

export interface CalcularFlujoCajaParams {
  granularidad: GranularidadFlujoCaja;
  saldoLiquidoActualPen: number;
  gastos: readonly GastoRecord[];
  ingresos: readonly IngresoRecord[];
  cuotas: readonly CuotaRecord[];
  cuentas: readonly CuentaFinancieraRecord[];
  tcUsd: number;
  tcEur: number;
  fechaHoyIso?: string;
}

export interface DeficitProximoResult {
  hayDeficit: boolean;
  periodoDeficit: string | null;
  montoMinimoPen: number;
}

const MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'] as const;

function redondear2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseHoy(fechaHoyIso?: string): { anio: number; mes0: number; dia: number } {
  if (fechaHoyIso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fechaHoyIso.trim());
    if (m) {
      return { anio: Number(m[1]), mes0: Number(m[2]) - 1, dia: Number(m[3]) };
    }
  }
  const d = new Date();
  return { anio: d.getFullYear(), mes0: d.getMonth(), dia: d.getDate() };
}

function rangoMesIso(anio: number, mes0: number): {
  clave: string;
  etiqueta: string;
  fechaInicio: string;
  fechaFin: string;
  anioReal: number;
  mesReal0: number;
} {
  const totalMeses = anio * 12 + mes0;
  const anioReal = Math.floor(totalMeses / 12);
  const mesReal0 = ((totalMeses % 12) + 12) % 12;
  const ultimoDia = new Date(anioReal, mesReal0 + 1, 0).getDate();
  const mesStr = String(mesReal0 + 1).padStart(2, '0');
  return {
    clave: `${anioReal}-${mesStr}`,
    etiqueta: `${MESES_CORTOS[mesReal0]} ${String(anioReal).slice(-2)}`,
    fechaInicio: `${anioReal}-${mesStr}-01`,
    fechaFin: `${anioReal}-${mesStr}-${String(ultimoDia).padStart(2, '0')}`,
    anioReal,
    mesReal0
  };
}

interface PeriodoBase {
  clave: string;
  etiqueta: string;
  fechaInicio: string;
  fechaFin: string;
  esActual: boolean;
  mesesIncluidos: number;
  esPasado: boolean;
}

function construirPeriodosBase(
  granularidad: GranularidadFlujoCaja,
  anioHoy: number,
  mesHoy0: number
): PeriodoBase[] {
  const periodos: PeriodoBase[] = [];

  if (granularidad === 'MENSUAL') {
    // 1 mes anterior + mes actual + 4 meses futuros (6 periodos)
    for (let offset = -1; offset <= 4; offset++) {
      const r = rangoMesIso(anioHoy, mesHoy0 + offset);
      periodos.push({
        clave: r.clave,
        etiqueta: r.etiqueta,
        fechaInicio: r.fechaInicio,
        fechaFin: r.fechaFin,
        esActual: offset === 0,
        mesesIncluidos: 1,
        esPasado: offset < 0
      });
    }
    return periodos;
  }

  if (granularidad === 'TRIMESTRAL') {
    // Trimestre actual + 3 siguientes (4 trimestres)
    const qActual = Math.floor(mesHoy0 / 3);
    for (let i = 0; i < 4; i++) {
      const mesInicio = qActual * 3 + i * 3;
      const rIni = rangoMesIso(anioHoy, mesInicio);
      const rFin = rangoMesIso(anioHoy, mesInicio + 2);
      const qNum = (Math.floor(rIni.mesReal0 / 3) % 4) + 1;
      periodos.push({
        clave: `${rIni.anioReal}-Q${qNum}`,
        etiqueta: `Q${qNum} ${rIni.anioReal}`,
        fechaInicio: rIni.fechaInicio,
        fechaFin: rFin.fechaFin,
        esActual: i === 0,
        mesesIncluidos: 3,
        esPasado: false
      });
    }
    return periodos;
  }

  // ANUAL: 12 meses del año calendario actual (Ene–Dic)
  for (let m = 0; m < 12; m++) {
    const r = rangoMesIso(anioHoy, m);
    periodos.push({
      clave: r.clave,
      etiqueta: MESES_CORTOS[m],
      fechaInicio: r.fechaInicio,
      fechaFin: r.fechaFin,
      esActual: m === mesHoy0,
      mesesIncluidos: 1,
      esPasado: m < mesHoy0
    });
  }
  return periodos;
}

function calcularDesgravamenPeriodoPen(
  cuentas: readonly CuentaFinancieraRecord[],
  gastosPeriodo: readonly GastoRecord[],
  cuotasPeriodo: readonly CuotaRecord[],
  mesesIncluidos: number,
  tcUsd: number,
  tcEur: number
): number {
  let totalPen = 0;
  for (const cuenta of cuentas) {
    if (cuenta.activa === false || cuenta.tipo_cuenta !== 'TARJETA_CREDITO') continue;
    const tipoDesg = cuenta.desgravamen_tipo || 'NINGUNO';
    const valorDesg = Math.max(0, Number(cuenta.desgravamen_valor || 0));
    if (tipoDesg === 'NINGUNO' || valorDesg <= 0) continue;

    let baseTarjetaPen = 0;
    for (const g of gastosPeriodo) {
      if (g.cuenta_id !== cuenta.id) continue;
      baseTarjetaPen += convertirAPen(
        Number(g.monto_original ?? g.monto_pen ?? 0),
        g.moneda_original || 'PEN',
        tcUsd,
        tcEur
      );
    }
    for (const c of cuotasPeriodo) {
      if (c.cuenta_id !== cuenta.id) continue;
      const est = (c.estado_cuota || '').toUpperCase();
      if (est === 'PAGADO' || est === 'PAGADA') continue;
      baseTarjetaPen += convertirAPen(Number(c.monto_cuota || 0), c.moneda || 'PEN', tcUsd, tcEur);
    }

    const exonerarCero = cuenta.desgravamen_exonerar_saldo_cero !== false;
    if (exonerarCero && baseTarjetaPen <= 0) continue;

    if (tipoDesg === 'FIJO') {
      totalPen += convertirAPen(valorDesg * mesesIncluidos, cuenta.moneda || 'PEN', tcUsd, tcEur);
    } else if (tipoDesg === 'PORCENTAJE') {
      totalPen += (baseTarjetaPen * valorDesg) / 100;
    }
  }
  return redondear2(totalPen);
}

export function calcularFlujoCajaPorPeriodos({
  granularidad,
  saldoLiquidoActualPen,
  gastos,
  ingresos,
  cuotas,
  cuentas,
  tcUsd,
  tcEur,
  fechaHoyIso
}: CalcularFlujoCajaParams): FilaFlujoCajaPeriodo[] {
  const { anio: anioHoy, mes0: mesHoy0 } = parseHoy(fechaHoyIso);
  const periodosBase = construirPeriodosBase(granularidad, anioHoy, mesHoy0);

  const filasParciales: FilaFlujoCajaPeriodo[] = periodosBase.map((p) => {
    let ingresosRealesPen = 0;
    let ingresosProgramadosPen = 0;
    let egresosRealesPen = 0;
    let egresosProgramadosPen = 0;
    let cuotasPendientesPen = 0;

    const gastosPeriodo: GastoRecord[] = [];
    const cuotasPeriodo: CuotaRecord[] = [];

    for (const ing of ingresos) {
      const f = (ing.fecha_ingreso || '').split('T')[0];
      if (!f || f < p.fechaInicio || f > p.fechaFin) continue;
      const montoPen =
        Number.isFinite(Number(ing.monto_pen)) && Number(ing.monto_pen) > 0
          ? Number(ing.monto_pen)
          : convertirAPen(Number(ing.monto_original || 0), ing.moneda_original || 'PEN', tcUsd, tcEur);
      const est = (ing.estado_cobro || '').toUpperCase();
      if (est === 'COBRADO' || est === 'REAL') {
        ingresosRealesPen += montoPen;
      } else {
        ingresosProgramadosPen += montoPen;
      }
    }

    for (const gas of gastos) {
      const f = (gas.fecha_gasto || '').split('T')[0];
      if (!f || f < p.fechaInicio || f > p.fechaFin) continue;
      gastosPeriodo.push(gas);
      const montoPen =
        Number.isFinite(Number(gas.monto_pen)) && Number(gas.monto_pen) > 0
          ? Number(gas.monto_pen)
          : convertirAPen(Number(gas.monto_original || 0), gas.moneda_original || 'PEN', tcUsd, tcEur);
      const est = (gas.estado_pago || '').toUpperCase();
      if (est === 'PAGADO' || est === 'REAL') {
        egresosRealesPen += montoPen;
      } else {
        egresosProgramadosPen += montoPen;
      }
    }

    for (const cuo of cuotas) {
      const est = (cuo.estado_cuota || '').toUpperCase();
      // Evitar doble conteo con gasto generado al liquidar cuota
      if (est === 'PAGADO' || est === 'PAGADA') continue;
      const f = (cuo.fecha_vencimiento || '').split('T')[0];
      if (!f || f < p.fechaInicio || f > p.fechaFin) continue;
      cuotasPeriodo.push(cuo);
      cuotasPendientesPen += convertirAPen(Number(cuo.monto_cuota || 0), cuo.moneda || 'PEN', tcUsd, tcEur);
    }

    const desgravamenEstimadoPen = p.esPasado
      ? 0
      : calcularDesgravamenPeriodoPen(cuentas, gastosPeriodo, cuotasPeriodo, p.mesesIncluidos, tcUsd, tcEur);

    ingresosRealesPen = redondear2(ingresosRealesPen);
    ingresosProgramadosPen = redondear2(ingresosProgramadosPen);
    egresosRealesPen = redondear2(egresosRealesPen);
    egresosProgramadosPen = redondear2(egresosProgramadosPen);
    cuotasPendientesPen = redondear2(cuotasPendientesPen);

    const flujoNetoPen = redondear2(
      ingresosRealesPen +
        ingresosProgramadosPen -
        egresosRealesPen -
        egresosProgramadosPen -
        cuotasPendientesPen -
        desgravamenEstimadoPen
    );

    return {
      clave: p.clave,
      etiqueta: p.etiqueta,
      fechaInicio: p.fechaInicio,
      fechaFin: p.fechaFin,
      esActual: p.esActual,
      saldoInicialPen: 0,
      ingresosRealesPen,
      ingresosProgramadosPen,
      egresosRealesPen,
      egresosProgramadosPen,
      cuotasPendientesPen,
      desgravamenEstimadoPen,
      flujoNetoPen,
      saldoFinalProyectadoPen: 0,
      enDeficit: false
    };
  });

  // Anclar encadenamiento en el periodo actual usando saldoLiquidoActualPen
  const idxActual = Math.max(
    0,
    filasParciales.findIndex((f) => f.esActual)
  );
  const actual = filasParciales[idxActual];
  const flujoRealActual = redondear2(actual.ingresosRealesPen - actual.egresosRealesPen);
  actual.saldoInicialPen = redondear2(saldoLiquidoActualPen - flujoRealActual);
  actual.saldoFinalProyectadoPen = redondear2(actual.saldoInicialPen + actual.flujoNetoPen);
  actual.enDeficit = actual.saldoFinalProyectadoPen < 0;

  // Encadenar hacia adelante
  for (let i = idxActual + 1; i < filasParciales.length; i++) {
    const prev = filasParciales[i - 1];
    const curr = filasParciales[i];
    curr.saldoInicialPen = prev.saldoFinalProyectadoPen;
    curr.saldoFinalProyectadoPen = redondear2(curr.saldoInicialPen + curr.flujoNetoPen);
    curr.enDeficit = curr.saldoFinalProyectadoPen < 0;
  }

  // Retro-encadenar hacia atrás (meses anteriores)
  for (let i = idxActual - 1; i >= 0; i--) {
    const next = filasParciales[i + 1];
    const curr = filasParciales[i];
    curr.saldoFinalProyectadoPen = next.saldoInicialPen;
    curr.saldoInicialPen = redondear2(curr.saldoFinalProyectadoPen - curr.flujoNetoPen);
    curr.enDeficit = curr.saldoFinalProyectadoPen < 0;
  }

  return filasParciales;
}

/**
 * Evalúa si el mes actual o el mes inmediato siguiente (ventana ~30 días) cae en déficit (< 0).
 */
export function detectarDeficitProximo30Dias(
  filasMensuales: readonly FilaFlujoCajaPeriodo[]
): DeficitProximoResult {
  if (filasMensuales.length === 0) {
    return { hayDeficit: false, periodoDeficit: null, montoMinimoPen: 0 };
  }

  const idxActual = Math.max(
    0,
    filasMensuales.findIndex((f) => f.esActual)
  );
  const ventana = filasMensuales.slice(idxActual, idxActual + 2);

  let hayDeficit = false;
  let periodoDeficit: string | null = null;
  let montoMinimoPen = Number.POSITIVE_INFINITY;

  for (const fila of ventana) {
    if (fila.saldoFinalProyectadoPen < montoMinimoPen) {
      montoMinimoPen = fila.saldoFinalProyectadoPen;
    }
    if (fila.saldoFinalProyectadoPen < 0 && !hayDeficit) {
      hayDeficit = true;
      periodoDeficit = fila.etiqueta;
    }
  }

  return {
    hayDeficit,
    periodoDeficit,
    montoMinimoPen: Number.isFinite(montoMinimoPen) ? redondear2(montoMinimoPen) : 0
  };
}
