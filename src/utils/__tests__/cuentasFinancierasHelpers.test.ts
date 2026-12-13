import { describe, it, expect } from 'vitest';
import {
  calcularResumenCuenta,
  calcularCiclosTarjeta,
  calcularEstadoCuentaCiclo
} from '../cuentasFinancierasHelpers';
import type {
  CuentaFinancieraRecord,
  GastoRecord,
  IngresoRecord,
  TransferenciaFinancieraRecord,
  CuotaRecord
} from '../../types';

const nowIso = '2026-12-12T10:00:00.000Z';

function crearCuentaBase(overrides: Partial<CuentaFinancieraRecord>): CuentaFinancieraRecord {
  return {
    id: 'cta-1',
    user_id: '00000000-0000-0000-0000-000000000001',
    codigo_legado: 'CTA-001',
    nombre: 'BCP Soles',
    tipo_cuenta: 'BANCO_AHORRO',
    moneda: 'PEN',
    saldo_inicial: 1000,
    activa: true,
    version: 1,
    sync_status: 'synced',
    created_at: nowIso,
    updated_at: nowIso,
    ...overrides
  };
}

describe('cuentasFinancierasHelpers (REQ-FINANZAS-03)', () => {
  it('calcula el saldo derivado de cuenta bancaria con ingresos, gastos y transferencias entrantes/salientes', () => {
    const cuenta = crearCuentaBase({ id: 'cta-bcp', saldo_inicial: 1000 });
    const ingresos: IngresoRecord[] = [
      {
        id: 'ing-1',
        user_id: 'u',
        codigo_legado: 'ING-001',
        cuenta_id: 'cta-bcp',
        tipo_origen: 'LIBRE_CORRIENTE',
        categoria_ingreso: 'Sueldo',
        fecha_ingreso: '2026-12-01',
        descripcion_ingreso: 'Sueldo',
        moneda_original: 'PEN',
        monto_original: 2500,
        tipo_cambio: 1,
        monto_pen: 2500,
        estado_cobro: 'COBRADO',
        updated_at: nowIso,
        sync_status: 'synced'
      },
      {
        id: 'ing-pend',
        user_id: 'u',
        codigo_legado: 'ING-002',
        cuenta_id: 'cta-bcp',
        tipo_origen: 'LIBRE_CORRIENTE',
        categoria_ingreso: 'Bono',
        fecha_ingreso: '2026-12-20',
        descripcion_ingreso: 'Pendiente',
        moneda_original: 'PEN',
        monto_original: 500,
        tipo_cambio: 1,
        monto_pen: 500,
        estado_cobro: 'PENDIENTE',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];
    const gastos: GastoRecord[] = [
      {
        id: 'gas-1',
        user_id: 'u',
        codigo_legado: 'GAS-001',
        cuenta_id: 'cta-bcp',
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        categoria_gasto: 'Alimentación',
        fecha_gasto: '2026-12-05',
        descripcion_gasto: 'Supermercado',
        moneda_original: 'PEN',
        monto_original: 400,
        tipo_cambio: 1,
        monto_pen: 400,
        estado_pago: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];
    const transferencias: TransferenciaFinancieraRecord[] = [
      {
        id: 'trf-in',
        user_id: 'u',
        codigo_legado: 'TRF-001',
        tipo_transferencia: 'TRANSFERENCIA',
        cuenta_origen_id: 'cta-otra',
        cuenta_destino_id: 'cta-bcp',
        monto_origen: 300,
        moneda_origen: 'PEN',
        monto_destino: 300,
        moneda_destino: 'PEN',
        tipo_cambio: 1,
        fecha: '2026-12-06',
        version: 1,
        sync_status: 'synced',
        created_at: nowIso,
        updated_at: nowIso
      },
      {
        id: 'trf-out',
        user_id: 'u',
        codigo_legado: 'TRF-002',
        tipo_transferencia: 'PAGO_TARJETA',
        cuenta_origen_id: 'cta-bcp',
        cuenta_destino_id: 'cta-tc',
        monto_origen: 600,
        moneda_origen: 'PEN',
        monto_destino: 600,
        moneda_destino: 'PEN',
        tipo_cambio: 1,
        fecha: '2026-12-07',
        version: 1,
        sync_status: 'synced',
        created_at: nowIso,
        updated_at: nowIso
      }
    ];

    // 1000 + 2500 - 400 + 300 - 600 = 2800 (ing-pend no se suma)
    const res = calcularResumenCuenta(cuenta, gastos, ingresos, transferencias, [], 3.75, 4.10);
    expect(res.saldoActual).toBe(2800);
    expect(res.saldoActualPen).toBe(2800);
    expect(res.esTarjetaCredito).toBe(false);
  });

  it('calcula deuda, cuotas pendientes (sin doble conteo al pagarse) y línea disponible en Tarjeta de Crédito', () => {
    const tc = crearCuentaBase({
      id: 'cta-tc',
      tipo_cuenta: 'TARJETA_CREDITO',
      nombre: 'Visa Signature',
      saldo_inicial: 0,
      linea_credito_total: 5000
    });
    const gastos: GastoRecord[] = [
      {
        id: 'g-1',
        user_id: 'u',
        codigo_legado: 'GAS-010',
        cuenta_id: 'cta-tc',
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        categoria_gasto: 'Compras',
        fecha_gasto: '2026-12-03',
        descripcion_gasto: 'Consumo directo',
        moneda_original: 'PEN',
        monto_original: 1000,
        tipo_cambio: 1,
        monto_pen: 1000,
        estado_pago: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      },
      {
        id: 'g-cuota-pagada',
        user_id: 'u',
        codigo_legado: 'GAS-011',
        cuenta_id: 'cta-tc',
        tipo_origen: 'CUOTA',
        id_origen_vinculado: 'cuo-1',
        categoria_gasto: 'Cuotas y Créditos',
        fecha_gasto: '2026-12-04',
        descripcion_gasto: 'Cuota 1/3 liquidada',
        moneda_original: 'PEN',
        monto_original: 500,
        tipo_cambio: 1,
        monto_pen: 500,
        estado_pago: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];
    const cuotas: CuotaRecord[] = [
      {
        id: 'cuo-1',
        user_id: 'u',
        codigo_legado: 'CUO-001',
        cuenta_id: 'cta-tc',
        entidad_financiera: 'BCP',
        numero_cuota: 1,
        total_cuotas: 3,
        monto_cuota: 500,
        moneda: 'PEN',
        fecha_vencimiento: '2026-12-04',
        estado_cuota: 'PAGADO', // Ya pasó a gasto -> NO debe duplicarse
        updated_at: nowIso,
        sync_status: 'synced'
      },
      {
        id: 'cuo-2',
        user_id: 'u',
        codigo_legado: 'CUO-002',
        cuenta_id: 'cta-tc',
        entidad_financiera: 'BCP',
        numero_cuota: 2,
        total_cuotas: 3,
        monto_cuota: 500,
        moneda: 'PEN',
        fecha_vencimiento: '2027-01-04',
        estado_cuota: 'PENDIENTE',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];
    const transferencias: TransferenciaFinancieraRecord[] = [
      {
        id: 'trf-pago',
        user_id: 'u',
        codigo_legado: 'TRF-010',
        tipo_transferencia: 'PAGO_TARJETA',
        cuenta_origen_id: 'cta-bcp',
        cuenta_destino_id: 'cta-tc',
        monto_origen: 300,
        moneda_origen: 'PEN',
        monto_destino: 300,
        moneda_destino: 'PEN',
        tipo_cambio: 1,
        fecha: '2026-12-08',
        version: 1,
        sync_status: 'synced',
        created_at: nowIso,
        updated_at: nowIso
      }
    ];

    // deudaCorriente = 1000 + 500 - 300 = 1200
    // cuotasPendientesMonto = 500 (solo cuo-2)
    // lineaUsada = 1700, lineaDisponible = 3300, porcentajeUso = 34%
    const res = calcularResumenCuenta(tc, gastos, [], transferencias, cuotas, 3.75, 4.10);
    expect(res.deudaCorriente).toBe(1200);
    expect(res.cuotasPendientesMonto).toBe(500);
    expect(res.lineaUsada).toBe(1700);
    expect(res.lineaDisponible).toBe(3300);
    expect(res.porcentajeUso).toBe(34);
  });

  it('calcularCiclosTarjeta maneja febrero corto (diaCorte=31) y cruce de año', () => {
    // 10 de febrero de 2026 (no bisiesto, 28 días) con corte día 31 y pago día 15
    const ciclosFeb = calcularCiclosTarjeta(31, 15, new Date(2026, 1, 10));
    expect(ciclosFeb.cicloActual.inicio).toBe('2026-02-01');
    expect(ciclosFeb.cicloActual.fin).toBe('2026-02-28');
    expect(ciclosFeb.cicloActual.fechaPago).toBe('2026-03-15');
    expect(ciclosFeb.cicloCerrado.inicio).toBe('2026-01-01');
    expect(ciclosFeb.cicloCerrado.fin).toBe('2026-01-31');

    // Cruce de año: 5 de enero de 2026 con corte día 20 y pago día 5
    const ciclosEne = calcularCiclosTarjeta(20, 5, new Date(2026, 0, 5));
    expect(ciclosEne.cicloActual.inicio).toBe('2025-12-21');
    expect(ciclosEne.cicloActual.fin).toBe('2026-01-20');
    expect(ciclosEne.cicloActual.fechaPago).toBe('2026-02-05');
    expect(ciclosEne.cicloCerrado.inicio).toBe('2025-11-21');
    expect(ciclosEne.cicloCerrado.fin).toBe('2025-12-20');
  });

  it('calcularEstadoCuentaCiclo calcula seguro de desgravamen FIJO, PORCENTAJE y exoneración con saldo 0', () => {
    const gastosCiclo: GastoRecord[] = [
      {
        id: 'g-c1',
        user_id: 'u',
        codigo_legado: 'GAS-100',
        cuenta_id: 'cta-tc',
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        categoria_gasto: 'Compras',
        fecha_gasto: '2026-12-05',
        descripcion_gasto: 'Compra ciclo',
        moneda_original: 'PEN',
        monto_original: 1000,
        tipo_cambio: 1,
        monto_pen: 1000,
        estado_pago: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];

    // 1. FIJO con deuda
    const tcFijo = crearCuentaBase({
      id: 'cta-tc',
      tipo_cuenta: 'TARJETA_CREDITO',
      desgravamen_tipo: 'FIJO',
      desgravamen_valor: 9.9,
      desgravamen_exonerar_saldo_cero: true
    });
    const ecFijo = calcularEstadoCuentaCiclo(tcFijo, gastosCiclo, [], [], [], '2026-12-01', '2026-12-31');
    expect(ecFijo.desgravamenEstimado).toBe(9.9);
    expect(ecFijo.totalAPagar).toBe(1009.9);

    // 2. PORCENTAJE (0.5% de 1000 = 5)
    const tcPct = crearCuentaBase({
      id: 'cta-tc',
      tipo_cuenta: 'TARJETA_CREDITO',
      desgravamen_tipo: 'PORCENTAJE',
      desgravamen_valor: 0.5,
      desgravamen_exonerar_saldo_cero: true
    });
    const ecPct = calcularEstadoCuentaCiclo(tcPct, gastosCiclo, [], [], [], '2026-12-01', '2026-12-31');
    expect(ecPct.desgravamenEstimado).toBe(5);
    expect(ecPct.totalAPagar).toBe(1005);

    // 3. Exoneración cuando saldo al corte = 0
    const ecCero = calcularEstadoCuentaCiclo(tcFijo, [], [], [], [], '2026-12-01', '2026-12-31');
    expect(ecCero.desgravamenEstimado).toBe(0);
    expect(ecCero.totalAPagar).toBe(0);
  });
});
