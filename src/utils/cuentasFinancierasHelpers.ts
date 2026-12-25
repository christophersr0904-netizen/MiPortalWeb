/**
 * ============================================================================
 * ARCHIVO: src/utils/cuentasFinancierasHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-03 (Fase 3 — Motor Puro de Saldos, Ciclos y Estado de Cuenta)
 * DESCRIPCIÓN: Cálculos 100% puros y derivados (0 `any`) para cuentas bancarias,
 *              billeteras, tarjetas de crédito, ciclos de corte/pago y desgravamen.
 * ============================================================================
 */

import type {
  CuentaFinancieraRecord,
  TransferenciaFinancieraRecord,
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  TipoCuentaFinanciera
} from '../types';
import { convertirAPen, DEFAULT_TIPO_CAMBIO } from './finanzasHelpers';

export interface ResumenCuentaFinanciera {
  cuentaId: string;
  moneda: 'PEN' | 'USD' | 'EUR';
  esTarjetaCredito: boolean;
  saldoActual: number;
  saldoActualPen: number;
  deudaCorriente: number;
  cuotasPendientesMonto: number;
  lineaCreditoTotal: number;
  lineaUsada: number;
  lineaUsadaPen: number;
  lineaDisponible: number;
  lineaDisponiblePen: number;
  porcentajeUso: number;
}

export interface RangoCicloTarjeta {
  inicio: string;
  fin: string;
  fechaPago: string;
}

export interface CiclosTarjetaInfo {
  cicloActual: RangoCicloTarjeta;
  cicloCerrado: RangoCicloTarjeta;
  diasParaCorte: number;
  diasParaPago: number;
}

export interface MovimientoEstadoCuenta {
  id: string;
  fecha: string;
  tipo: 'GASTO' | 'INGRESO' | 'CUOTA' | 'TRANSFERENCIA_ENTRADA' | 'TRANSFERENCIA_SALIDA';
  descripcion: string;
  categoria: string;
  montoMonedaCuenta: number;
  montoOriginal: number;
  monedaOriginal: string;
  estado: string;
}

export interface EstadoCuentaCicloResumen {
  cicloInicio: string;
  cicloFin: string;
  moneda: 'PEN' | 'USD' | 'EUR';
  totalConsumos: number;
  totalIngresosCiclo: number;
  totalCuotasCiclo: number;
  desgravamenEstimado: number;
  totalPagosAplicados: number;
  totalSalidasTransferencias: number;
  totalAPagar: number;
  saldoPeriodo: number;
  movimientos: MovimientoEstadoCuenta[];
}

export const ETIQUETAS_TIPO_CUENTA: Record<TipoCuentaFinanciera, string> = {
  EFECTIVO: 'Efectivo',
  BANCO_AHORRO: 'Cuenta Ahorro',
  BANCO_CORRIENTE: 'Cuenta Corriente',
  BILLETERA_DIGITAL: 'Billetera Digital',
  TARJETA_CREDITO: 'Tarjeta de Crédito'
};

export function convertirAMonedaDestino(
  monto: number,
  monedaOrigen: string | undefined,
  monedaDestino: 'PEN' | 'USD' | 'EUR',
  tcUsd: number,
  tcEur: number
): number {
  const n = Number(monto);
  if (!Number.isFinite(n)) return 0;
  const orig = (monedaOrigen || 'PEN').toUpperCase();
  if (orig === monedaDestino) return n;
  const tcUsdSeguro = Number.isFinite(tcUsd) && tcUsd > 0 ? tcUsd : DEFAULT_TIPO_CAMBIO.usd;
  const tcEurSeguro = Number.isFinite(tcEur) && tcEur > 0 ? tcEur : DEFAULT_TIPO_CAMBIO.eur;
  const enPen = convertirAPen(n, orig, tcUsdSeguro, tcEurSeguro);
  if (monedaDestino === 'USD') return enPen / tcUsdSeguro;
  if (monedaDestino === 'EUR') return enPen / tcEurSeguro;
  return enPen;
}

function redondear2(n: number): number {
  return Math.round(n * 100) / 100;
}

function construirFechaSeguraIso(anio: number, mes0: number, diaDeseado: number): string {
  const totalMeses = anio * 12 + mes0;
  const anioReal = Math.floor(totalMeses / 12);
  const mesReal = ((totalMeses % 12) + 12) % 12;
  const ultimoDia = new Date(anioReal, mesReal + 1, 0).getDate();
  const diaFinal = Math.min(Math.max(1, Math.round(diaDeseado)), ultimoDia);
  return `${anioReal}-${String(mesReal + 1).padStart(2, '0')}-${String(diaFinal).padStart(2, '0')}`;
}

function sumarDiasIso(fechaIso: string, dias: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(fechaIso.trim());
  if (!m) return fechaIso;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + dias);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function diffDiasIso(desdeIso: string, hastaIso: string): number {
  const d1 = new Date(`${desdeIso.split('T')[0]}T00:00:00`);
  const d2 = new Date(`${hastaIso.split('T')[0]}T00:00:00`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 0;
  return Math.round((d2.getTime() - d1.getTime()) / 86400000);
}

function calcularFechaPagoParaCorte(corteIso: string, diaCorte: number, diaPago: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(corteIso);
  if (!m) return corteIso;
  const anio = Number(m[1]);
  const mes0 = Number(m[2]) - 1;
  // Si el día de pago es menor o igual al día de corte, el vencimiento cae el mes siguiente
  const mesPago = diaPago <= diaCorte ? mes0 + 1 : mes0;
  return construirFechaSeguraIso(anio, mesPago, diaPago);
}

export function calcularResumenCuenta(
  cuenta: CuentaFinancieraRecord,
  gastos: readonly GastoRecord[],
  ingresos: readonly IngresoRecord[],
  transferencias: readonly TransferenciaFinancieraRecord[],
  cuotas: readonly CuotaRecord[],
  tcUsd: number = 3.75,
  tcEur: number = 4.10
): ResumenCuentaFinanciera {
  const moneda = cuenta.moneda || 'PEN';
  const esTarjeta = cuenta.tipo_cuenta === 'TARJETA_CREDITO';

  let ingresosCobrados = 0;
  for (const ing of ingresos) {
    if (ing.cuenta_id !== cuenta.id) continue;
    const est = (ing.estado_cobro || '').toUpperCase();
    if (est !== 'COBRADO' && est !== 'REAL') continue;
    ingresosCobrados += convertirAMonedaDestino(
      Number(ing.monto_original ?? ing.monto_pen ?? 0),
      ing.moneda_original,
      moneda,
      tcUsd,
      tcEur
    );
  }

  let gastosPagados = 0;
  for (const gas of gastos) {
    if (gas.cuenta_id !== cuenta.id) continue;
    const est = (gas.estado_pago || '').toUpperCase();
    if (est !== 'PAGADO' && est !== 'REAL') continue;
    gastosPagados += convertirAMonedaDestino(
      Number(gas.monto_original ?? gas.monto_pen ?? 0),
      gas.moneda_original,
      moneda,
      tcUsd,
      tcEur
    );
  }

  let transferenciasEntrantes = 0;
  let transferenciasSalientes = 0;
  for (const trf of transferencias) {
    if (trf.cuenta_origen_id && trf.cuenta_origen_id === trf.cuenta_destino_id) continue;
    if (trf.cuenta_destino_id === cuenta.id) {
      transferenciasEntrantes += convertirAMonedaDestino(
        Number(trf.monto_destino || 0),
        trf.moneda_destino,
        moneda,
        tcUsd,
        tcEur
      );
    }
    if (trf.cuenta_origen_id === cuenta.id) {
      transferenciasSalientes += convertirAMonedaDestino(
        Number(trf.monto_origen || 0),
        trf.moneda_origen,
        moneda,
        tcUsd,
        tcEur
      );
    }
  }

  if (!esTarjeta) {
    const saldoActual = redondear2(
      Number(cuenta.saldo_inicial || 0) +
      ingresosCobrados -
      gastosPagados +
      transferenciasEntrantes -
      transferenciasSalientes
    );
    return {
      cuentaId: cuenta.id,
      moneda,
      esTarjetaCredito: false,
      saldoActual,
      saldoActualPen: redondear2(convertirAPen(saldoActual, moneda, tcUsd, tcEur)),
      deudaCorriente: 0,
      cuotasPendientesMonto: 0,
      lineaCreditoTotal: 0,
      lineaUsada: 0,
      lineaUsadaPen: 0,
      lineaDisponible: 0,
      lineaDisponiblePen: 0,
      porcentajeUso: 0
    };
  }

  // Tarjeta de Crédito: deuda corriente + cuotas pendientes (sin doble conteo al pasar a PAGADO)
  const deudaCorriente = redondear2(
    Math.max(0, Number(cuenta.saldo_inicial || 0) + gastosPagados - transferenciasEntrantes)
  );

  let cuotasPendientesMonto = 0;
  for (const cuo of cuotas) {
    if (cuo.cuenta_id !== cuenta.id) continue;
    const est = (cuo.estado_cuota || '').toUpperCase();
    if (est === 'PAGADO') continue;
    cuotasPendientesMonto += convertirAMonedaDestino(
      Number(cuo.monto_cuota || 0),
      cuo.moneda,
      moneda,
      tcUsd,
      tcEur
    );
  }
  cuotasPendientesMonto = redondear2(cuotasPendientesMonto);

  const lineaCreditoTotal = redondear2(Math.max(0, Number(cuenta.linea_credito_total || 0)));
  const lineaUsada = redondear2(deudaCorriente + cuotasPendientesMonto);
  const lineaDisponible = redondear2(Math.max(0, lineaCreditoTotal - lineaUsada));
  const porcentajeUso = lineaCreditoTotal > 0
    ? Math.min(100, Math.round((lineaUsada / lineaCreditoTotal) * 100))
    : 0;

  return {
    cuentaId: cuenta.id,
    moneda,
    esTarjetaCredito: true,
    saldoActual: -lineaUsada,
    saldoActualPen: redondear2(-convertirAPen(lineaUsada, moneda, tcUsd, tcEur)),
    deudaCorriente,
    cuotasPendientesMonto,
    lineaCreditoTotal,
    lineaUsada,
    lineaUsadaPen: redondear2(convertirAPen(lineaUsada, moneda, tcUsd, tcEur)),
    lineaDisponible,
    lineaDisponiblePen: redondear2(convertirAPen(lineaDisponible, moneda, tcUsd, tcEur)),
    porcentajeUso
  };
}

export function calcularCiclosTarjeta(
  diaCorteRaw: number,
  diaPagoRaw: number,
  fechaReferencia: Date = new Date()
): CiclosTarjetaInfo {
  const diaCorte = Math.min(31, Math.max(1, Math.round(diaCorteRaw || 25)));
  const diaPago = Math.min(31, Math.max(1, Math.round(diaPagoRaw || 10)));

  const anioRef = fechaReferencia.getFullYear();
  const mesRef = fechaReferencia.getMonth();
  const hoyIso = `${anioRef}-${String(mesRef + 1).padStart(2, '0')}-${String(fechaReferencia.getDate()).padStart(2, '0')}`;

  const corteMesActual = construirFechaSeguraIso(anioRef, mesRef, diaCorte);

  let finActual: string;
  let finCerrado: string;
  let finHace2: string;

  if (hoyIso <= corteMesActual) {
    finActual = corteMesActual;
    finCerrado = construirFechaSeguraIso(anioRef, mesRef - 1, diaCorte);
    finHace2 = construirFechaSeguraIso(anioRef, mesRef - 2, diaCorte);
  } else {
    finActual = construirFechaSeguraIso(anioRef, mesRef + 1, diaCorte);
    finCerrado = corteMesActual;
    finHace2 = construirFechaSeguraIso(anioRef, mesRef - 1, diaCorte);
  }

  const cicloActual: RangoCicloTarjeta = {
    inicio: sumarDiasIso(finCerrado, 1),
    fin: finActual,
    fechaPago: calcularFechaPagoParaCorte(finActual, diaCorte, diaPago)
  };

  const cicloCerrado: RangoCicloTarjeta = {
    inicio: sumarDiasIso(finHace2, 1),
    fin: finCerrado,
    fechaPago: calcularFechaPagoParaCorte(finCerrado, diaCorte, diaPago)
  };

  const diasParaCorte = diffDiasIso(hoyIso, cicloActual.fin);
  const diasParaPagoCerrado = diffDiasIso(hoyIso, cicloCerrado.fechaPago);
  const diasParaPago = diasParaPagoCerrado >= 0
    ? diasParaPagoCerrado
    : diffDiasIso(hoyIso, cicloActual.fechaPago);

  return {
    cicloActual,
    cicloCerrado,
    diasParaCorte,
    diasParaPago
  };
}

export function calcularEstadoCuentaCiclo(
  cuenta: CuentaFinancieraRecord,
  gastos: readonly GastoRecord[],
  ingresos: readonly IngresoRecord[],
  cuotas: readonly CuotaRecord[],
  transferencias: readonly TransferenciaFinancieraRecord[],
  cicloInicio: string,
  cicloFin: string,
  tcUsd: number = 3.75,
  tcEur: number = 4.10,
  fechaFinPagos?: string
): EstadoCuentaCicloResumen {
  const moneda = cuenta.moneda || 'PEN';
  const inicioNorm = cicloInicio.split('T')[0];
  const finNorm = cicloFin.split('T')[0];
  const finPagosNorm = fechaFinPagos ? fechaFinPagos.split('T')[0] : finNorm;
  const movimientos: MovimientoEstadoCuenta[] = [];

  let totalConsumos = 0;
  let totalIngresosCiclo = 0;
  let totalCuotasCiclo = 0;
  let totalPagosAplicados = 0;
  let totalSalidasTransferencias = 0;

  const enRango = (fechaStr?: string): boolean => {
    if (!fechaStr) return false;
    const f = fechaStr.split('T')[0];
    return f >= inicioNorm && f <= finNorm;
  };

  const enRangoPagos = (fechaStr?: string): boolean => {
    if (!fechaStr) return false;
    const f = fechaStr.split('T')[0];
    return f >= inicioNorm && f <= finPagosNorm;
  };

  for (const g of gastos) {
    if (g.cuenta_id !== cuenta.id || !enRango(g.fecha_gasto)) continue;
    const montoMon = convertirAMonedaDestino(
      Number(g.monto_original ?? g.monto_pen ?? 0),
      g.moneda_original,
      moneda,
      tcUsd,
      tcEur
    );
    const est = (g.estado_pago || '').toUpperCase();
    if (est === 'PAGADO' || est === 'REAL') {
      totalConsumos += montoMon;
    }
    movimientos.push({
      id: `gasto-${g.id}`,
      fecha: g.fecha_gasto,
      tipo: 'GASTO',
      descripcion: g.descripcion_gasto || 'Gasto',
      categoria: g.categoria_gasto || 'Varios',
      montoMonedaCuenta: redondear2(montoMon),
      montoOriginal: Number(g.monto_original || 0),
      monedaOriginal: g.moneda_original || 'PEN',
      estado: g.estado_pago || 'PAGADO'
    });
  }

  for (const i of ingresos) {
    if (i.cuenta_id !== cuenta.id || !enRango(i.fecha_ingreso)) continue;
    const montoMon = convertirAMonedaDestino(
      Number(i.monto_original ?? i.monto_pen ?? 0),
      i.moneda_original,
      moneda,
      tcUsd,
      tcEur
    );
    const est = (i.estado_cobro || '').toUpperCase();
    if (est === 'COBRADO' || est === 'REAL') {
      totalIngresosCiclo += montoMon;
    }
    movimientos.push({
      id: `ingreso-${i.id}`,
      fecha: i.fecha_ingreso,
      tipo: 'INGRESO',
      descripcion: i.descripcion_ingreso || 'Ingreso',
      categoria: i.categoria_ingreso || 'Varios',
      montoMonedaCuenta: redondear2(montoMon),
      montoOriginal: Number(i.monto_original || 0),
      monedaOriginal: i.moneda_original || 'PEN',
      estado: i.estado_cobro || 'COBRADO'
    });
  }

  for (const c of cuotas) {
    if (c.cuenta_id !== cuenta.id || !enRango(c.fecha_vencimiento)) continue;
    const est = (c.estado_cuota || '').toUpperCase();
    // Si ya está PAGADO, su importe ya está representado como gasto al liquidar (evita doble conteo)
    if (est === 'PAGADO') continue;
    const montoMon = convertirAMonedaDestino(
      Number(c.monto_cuota || 0),
      c.moneda,
      moneda,
      tcUsd,
      tcEur
    );
    totalCuotasCiclo += montoMon;
    movimientos.push({
      id: `cuota-${c.id}`,
      fecha: c.fecha_vencimiento,
      tipo: 'CUOTA',
      descripcion: `Cuota ${c.numero_cuota}/${c.total_cuotas} - ${c.entidad_financiera}`,
      categoria: 'Cuotas y Créditos',
      montoMonedaCuenta: redondear2(montoMon),
      montoOriginal: Number(c.monto_cuota || 0),
      monedaOriginal: c.moneda || 'PEN',
      estado: c.estado_cuota || 'PENDIENTE'
    });
  }

  for (const t of transferencias) {
    if (t.cuenta_origen_id && t.cuenta_origen_id === t.cuenta_destino_id) continue;
    const esPagoEntrante = t.cuenta_destino_id === cuenta.id;
    const dentroVentana = esPagoEntrante ? enRangoPagos(t.fecha) : enRango(t.fecha);
    if (!dentroVentana) continue;
    if (esPagoEntrante) {
      const montoMon = convertirAMonedaDestino(
        Number(t.monto_destino || 0),
        t.moneda_destino,
        moneda,
        tcUsd,
        tcEur
      );
      totalPagosAplicados += montoMon;
      movimientos.push({
        id: `trf-in-${t.id}`,
        fecha: t.fecha,
        tipo: 'TRANSFERENCIA_ENTRADA',
        descripcion: t.descripcion || (t.tipo_transferencia === 'PAGO_TARJETA' ? 'Pago de Tarjeta' : 'Transferencia recibida'),
        categoria: t.tipo_transferencia === 'PAGO_TARJETA' ? 'Pago TC' : 'Transferencia',
        montoMonedaCuenta: redondear2(montoMon),
        montoOriginal: Number(t.monto_destino || 0),
        monedaOriginal: t.moneda_destino || 'PEN',
        estado: 'APLICADO'
      });
    }
    if (t.cuenta_origen_id === cuenta.id) {
      const montoMon = convertirAMonedaDestino(
        Number(t.monto_origen || 0),
        t.moneda_origen,
        moneda,
        tcUsd,
        tcEur
      );
      totalSalidasTransferencias += montoMon;
      movimientos.push({
        id: `trf-out-${t.id}`,
        fecha: t.fecha,
        tipo: 'TRANSFERENCIA_SALIDA',
        descripcion: t.descripcion || (t.tipo_transferencia === 'PAGO_TARJETA' ? 'Pago a Tarjeta de Crédito' : 'Transferencia enviada'),
        categoria: t.tipo_transferencia === 'PAGO_TARJETA' ? 'Pago TC' : 'Transferencia',
        montoMonedaCuenta: redondear2(montoMon),
        montoOriginal: Number(t.monto_origen || 0),
        monedaOriginal: t.moneda_origen || 'PEN',
        estado: 'APLICADO'
      });
    }
  }

  totalConsumos = redondear2(totalConsumos);
  totalIngresosCiclo = redondear2(totalIngresosCiclo);
  totalCuotasCiclo = redondear2(totalCuotasCiclo);
  totalPagosAplicados = redondear2(totalPagosAplicados);
  totalSalidasTransferencias = redondear2(totalSalidasTransferencias);

  const saldoBrutoTarjeta = redondear2(Math.max(0, totalConsumos + totalCuotasCiclo - totalPagosAplicados));
  let desgravamenEstimado = 0;

  if (cuenta.tipo_cuenta === 'TARJETA_CREDITO') {
    const tipoDesg = cuenta.desgravamen_tipo || 'NINGUNO';
    const exonerarEnCero = cuenta.desgravamen_exonerar_saldo_cero !== false;
    const valorDesg = Math.max(0, Number(cuenta.desgravamen_valor || 0));

    if (tipoDesg !== 'NINGUNO' && (!exonerarEnCero || saldoBrutoTarjeta > 0)) {
      if (tipoDesg === 'FIJO') {
        desgravamenEstimado = redondear2(valorDesg);
      } else if (tipoDesg === 'PORCENTAJE') {
        desgravamenEstimado = redondear2((saldoBrutoTarjeta * valorDesg) / 100);
      }
    }
  }

  const totalAPagar = redondear2(
    Math.max(0, totalConsumos + totalCuotasCiclo + desgravamenEstimado - totalPagosAplicados)
  );
  const saldoPeriodo = redondear2(
    totalIngresosCiclo + totalPagosAplicados - totalConsumos - totalSalidasTransferencias
  );

  movimientos.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

  return {
    cicloInicio: inicioNorm,
    cicloFin: finNorm,
    moneda,
    totalConsumos,
    totalIngresosCiclo,
    totalCuotasCiclo,
    desgravamenEstimado,
    totalPagosAplicados,
    totalSalidasTransferencias,
    totalAPagar,
    saldoPeriodo,
    movimientos
  };
}
