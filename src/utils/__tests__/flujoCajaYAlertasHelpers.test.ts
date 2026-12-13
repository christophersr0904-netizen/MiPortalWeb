import { describe, it, expect } from 'vitest';
import {
  calcularFlujoCajaPorPeriodos,
  detectarDeficitProximo30Dias
} from '../flujoCajaHelpers';
import { generarAlertasFinancierasProactivas } from '../alertasFinancierasHelpers';
import type {
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  CuentaFinancieraRecord
} from '../../types';

const nowIso = '2026-12-13T10:00:00.000Z';

describe('flujoCajaHelpers y alertasFinancierasHelpers (REQ-FINANZAS-05)', () => {
  it('calcularFlujoCajaPorPeriodos genera MENSUAL (6), TRIMESTRAL (4) y ANUAL (12), encadena saldos y detecta déficit', () => {
    const gastos: GastoRecord[] = [
      {
        id: 'g-prog-ene',
        user_id: 'u',
        codigo_legado: 'GAS-001',
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        categoria_gasto: 'Vivienda',
        fecha_gasto: '2027-01-10',
        descripcion_gasto: 'Alquiler Enero',
        moneda_original: 'PEN',
        monto_original: 1500,
        tipo_cambio: 1,
        monto_pen: 1500,
        estado_pago: 'PROGRAMADO',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];
    const ingresos: IngresoRecord[] = [
      {
        id: 'i-prog-feb',
        user_id: 'u',
        codigo_legado: 'ING-001',
        tipo_origen: 'LIBRE_CORRIENTE',
        categoria_ingreso: 'Sueldo',
        fecha_ingreso: '2027-02-01',
        descripcion_ingreso: 'Sueldo Feb',
        moneda_original: 'PEN',
        monto_original: 3000,
        tipo_cambio: 1,
        monto_pen: 3000,
        estado_cobro: 'PENDIENTE',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];

    const mensuales = calcularFlujoCajaPorPeriodos({
      granularidad: 'MENSUAL',
      saldoLiquidoActualPen: 800,
      gastos,
      ingresos,
      cuotas: [],
      cuentas: [],
      tcUsd: 3.75,
      tcEur: 4.10,
      fechaHoyIso: '2026-12-13'
    });

    expect(mensuales).toHaveLength(6);
    // idx 1 = Dic 26 (actual), idx 2 = Ene 27 (saldo 800 - 1500 = -700 => déficit)
    expect(mensuales[1].esActual).toBe(true);
    expect(mensuales[1].saldoFinalProyectadoPen).toBe(800);
    expect(mensuales[2].saldoInicialPen).toBe(800);
    expect(mensuales[2].saldoFinalProyectadoPen).toBe(-700);
    expect(mensuales[2].enDeficit).toBe(true);
    // idx 3 = Feb 27 (-700 + 3000 = 2300)
    expect(mensuales[3].saldoFinalProyectadoPen).toBe(2300);
    expect(mensuales[3].enDeficit).toBe(false);

    const deficit = detectarDeficitProximo30Dias(mensuales);
    expect(deficit.hayDeficit).toBe(true);
    expect(deficit.montoMinimoPen).toBe(-700);

    const trimestrales = calcularFlujoCajaPorPeriodos({
      granularidad: 'TRIMESTRAL',
      saldoLiquidoActualPen: 800,
      gastos,
      ingresos,
      cuotas: [],
      cuentas: [],
      tcUsd: 3.75,
      tcEur: 4.10,
      fechaHoyIso: '2026-12-13'
    });
    expect(trimestrales).toHaveLength(4);

    const anuales = calcularFlujoCajaPorPeriodos({
      granularidad: 'ANUAL',
      saldoLiquidoActualPen: 800,
      gastos,
      ingresos,
      cuotas: [],
      cuentas: [],
      tcUsd: 3.75,
      tcEur: 4.10,
      fechaHoyIso: '2026-12-13'
    });
    expect(anuales).toHaveLength(12);
  });

  it('evita doble conteo cuando una cuota ya está PAGADA y generó gasto', () => {
    const gastos: GastoRecord[] = [
      {
        id: 'g-cuota',
        user_id: 'u',
        codigo_legado: 'GAS-010',
        tipo_origen: 'CUOTA',
        id_origen_vinculado: 'cuo-pagada',
        categoria_gasto: 'Cuotas y Créditos',
        fecha_gasto: '2026-12-10',
        descripcion_gasto: 'Cuota 1/6 BCP',
        moneda_original: 'PEN',
        monto_original: 400,
        tipo_cambio: 1,
        monto_pen: 400,
        estado_pago: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];
    const cuotas: CuotaRecord[] = [
      {
        id: 'cuo-pagada',
        user_id: 'u',
        codigo_legado: 'CUO-001',
        entidad_financiera: 'BCP',
        numero_cuota: 1,
        total_cuotas: 6,
        monto_cuota: 400,
        moneda: 'PEN',
        fecha_vencimiento: '2026-12-10',
        estado_cuota: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      },
      {
        id: 'cuo-pend',
        user_id: 'u',
        codigo_legado: 'CUO-002',
        entidad_financiera: 'BCP',
        numero_cuota: 2,
        total_cuotas: 6,
        monto_cuota: 400,
        moneda: 'PEN',
        fecha_vencimiento: '2026-12-28',
        estado_cuota: 'PENDIENTE',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];

    const filas = calcularFlujoCajaPorPeriodos({
      granularidad: 'MENSUAL',
      saldoLiquidoActualPen: 1000,
      gastos,
      ingresos: [],
      cuotas,
      cuentas: [],
      tcUsd: 3.75,
      tcEur: 4.10,
      fechaHoyIso: '2026-12-13'
    });

    const actual = filas.find((f) => f.esActual)!;
    expect(actual.egresosRealesPen).toBe(400);
    // Solo la cuota PENDIENTE se suma (no la PAGADO)
    expect(actual.cuotasPendientesPen).toBe(400);
    expect(actual.saldoFinalProyectadoPen).toBe(600);
  });

  it('generarAlertasFinancierasProactivas prioriza CRITICA antes que ADVERTENCIA en techos, tarjeta, vencimientos y déficit', () => {
    const gastos: GastoRecord[] = [
      {
        id: 'g-cat1',
        user_id: 'u',
        codigo_legado: 'GAS-1',
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        categoria_gasto: 'Alimentación',
        fecha_gasto: '2026-12-05',
        descripcion_gasto: 'Super',
        moneda_original: 'PEN',
        monto_original: 550,
        tipo_cambio: 1,
        monto_pen: 550,
        estado_pago: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      },
      {
        id: 'g-cat2',
        user_id: 'u',
        codigo_legado: 'GAS-2',
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        categoria_gasto: 'Transporte',
        fecha_gasto: '2026-12-06',
        descripcion_gasto: 'Taxi',
        moneda_original: 'PEN',
        monto_original: 170,
        tipo_cambio: 1,
        monto_pen: 170,
        estado_pago: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      },
      {
        id: 'g-prox',
        user_id: 'u',
        codigo_legado: 'GAS-3',
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        categoria_gasto: 'Servicios',
        fecha_gasto: '2026-12-16',
        descripcion_gasto: 'Internet',
        moneda_original: 'PEN',
        monto_original: 120,
        tipo_cambio: 1,
        monto_pen: 120,
        estado_pago: 'PROGRAMADO',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];

    const cuentas: CuentaFinancieraRecord[] = [
      {
        id: 'tc-1',
        user_id: 'u',
        codigo_legado: 'CTA-001',
        nombre: 'Visa BCP',
        tipo_cuenta: 'TARJETA_CREDITO',
        moneda: 'PEN',
        saldo_inicial: 0,
        linea_credito_total: 5000,
        dia_corte: 25,
        dia_pago: 15, // 2 días desde 2026-12-13 => CRITICA
        activa: true,
        version: 1,
        sync_status: 'synced',
        created_at: nowIso,
        updated_at: nowIso
      }
    ];

    const filasDeficit = calcularFlujoCajaPorPeriodos({
      granularidad: 'MENSUAL',
      saldoLiquidoActualPen: 50,
      gastos,
      ingresos: [],
      cuotas: [],
      cuentas,
      tcUsd: 3.75,
      tcEur: 4.10,
      fechaHoyIso: '2026-12-13'
    });

    const alertas = generarAlertasFinancierasProactivas({
      gastos,
      ingresos: [],
      cuotas: [],
      cuentas,
      transferencias: [],
      techos: [
        { categoria: 'Alimentación', asignado: 500 }, // 110% => CRITICA
        { categoria: 'Transporte', asignado: 200 } // 85% => ADVERTENCIA
      ],
      filasFlujoMensual: filasDeficit,
      tcUsd: 3.75,
      tcEur: 4.10,
      fechaHoyIso: '2026-12-13'
    });

    expect(alertas.length).toBeGreaterThanOrEqual(5);
    const tipos = alertas.map((a) => a.tipo);
    expect(tipos).toContain('DEFICIT_FLUJO_CAJA');
    expect(tipos).toContain('TECHO_PRESUPUESTO');
    expect(tipos).toContain('TARJETA_CORTE_PAGO');
    expect(tipos).toContain('VENCIMIENTO_CUOTA_PAGO');

    // Todas las CRITICA deben aparecer antes que cualquier ADVERTENCIA
    const primerAdvertenciaIdx = alertas.findIndex((a) => a.severidad === 'ADVERTENCIA');
    const ultimaCriticaIdx = alertas.reduce(
      (last, a, idx) => (a.severidad === 'CRITICA' ? idx : last),
      -1
    );
    expect(ultimaCriticaIdx).toBeGreaterThanOrEqual(0);
    expect(primerAdvertenciaIdx).toBeGreaterThan(ultimaCriticaIdx);
  });
});
