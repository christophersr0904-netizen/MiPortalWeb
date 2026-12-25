/**
 * ============================================================================
 * TEST: src/components/Finanzas/__tests__/finanzasRendimientoFaseC.test.ts
 * REQUERIMIENTO: REQ-FINANZAS-13 (Fase C — Rendimiento React 19)
 * ============================================================================
 */
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { areTrxPropsEqual, type TarjetaTransaccionProps } from '../../PMO/TarjetaTransaccion';
import { PanelFlujoCaja } from '../PanelFlujoCaja';
import { generarAlertasFinancierasProactivas } from '../../../utils/alertasFinancierasHelpers';
import { EMPTY_GASTO_FORM_DATA } from '../../../hooks/useGastoForm';
import type { FilaFlujoCajaPeriodo } from '../../../utils/flujoCajaHelpers';
import type { GastoRecord } from '../../../types';

const nowIso = '2026-12-25T10:00:00.000Z';

function makeGasto(overrides: Partial<GastoRecord> = {}): GastoRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    user_id: '00000000-0000-0000-0000-000000000001',
    codigo_legado: 'GAS-001',
    tipo_origen: 'PERSONAL',
    categoria_gasto: 'Alimentación',
    fecha_gasto: '2026-12-15',
    descripcion_gasto: 'Supermercado',
    moneda_original: 'USD',
    monto_original: 100,
    tipo_cambio: 3.75,
    monto_pen: 375,
    estado_pago: 'PAGADO',
    updated_at: nowIso,
    sync_status: 'synced',
    ...overrides
  };
}

describe('REQ-FINANZAS-13: Rendimiento React 19 (Fase C)', () => {
  it('1. areTrxPropsEqual detecta cambios en codigo y monto_original aun con igual montoPen', () => {
    const raw1 = makeGasto({ codigo_legado: 'GAS-001', monto_original: 100, monto_pen: 375 });
    const baseProps: TarjetaTransaccionProps = {
      trx: {
        id: raw1.id,
        tipo: 'GASTO',
        codigo: 'GAS-001',
        fecha: raw1.fecha_gasto,
        descripcion: raw1.descripcion_gasto,
        categoria: raw1.categoria_gasto,
        montoPen: 375,
        estado: 'PAGADO',
        esConciliado: true,
        raw: raw1
      },
      porDetallar: false,
      onToggleConciliar: vi.fn(),
      onEditar: vi.fn(),
      onEliminar: vi.fn()
    };

    expect(areTrxPropsEqual(baseProps, { ...baseProps })).toBe(true);

    // Cambio solo en codigo legado -> debe devolver false (forzar re-render)
    const propsCodigoDistinto: TarjetaTransaccionProps = {
      ...baseProps,
      trx: { ...baseProps.trx, codigo: 'GAS-099' }
    };
    expect(areTrxPropsEqual(baseProps, propsCodigoDistinto)).toBe(false);

    // Cambio solo en monto_original (ej. 100 USD -> 95 USD con distinto TC que conserva 375 PEN)
    const raw2 = makeGasto({ codigo_legado: 'GAS-001', monto_original: 95, monto_pen: 375 });
    const propsMontoOrigDistinto: TarjetaTransaccionProps = {
      ...baseProps,
      trx: { ...baseProps.trx, raw: raw2 }
    };
    expect(areTrxPropsEqual(baseProps, propsMontoOrigDistinto)).toBe(false);
  });

  it('2. PanelFlujoCaja reutiliza filasMensualesPrecalculadas en modo MENSUAL sin recalcular', () => {
    const precalculadas: FilaFlujoCajaPeriodo[] = [
      {
        clave: '2026-12',
        etiqueta: 'Dic 26 Precalc',
        fechaInicio: '2026-12-01',
        fechaFin: '2026-12-31',
        esActual: true,
        saldoInicialPen: 5000,
        ingresosRealesPen: 5000,
        ingresosProgramadosPen: 0,
        egresosRealesPen: 2000,
        egresosProgramadosPen: 0,
        cuotasPendientesPen: 0,
        desgravamenEstimadoPen: 0,
        flujoNetoPen: 3000,
        saldoFinalProyectadoPen: 8000,
        enDeficit: false
      }
    ];

    const html = renderToStaticMarkup(
      React.createElement(PanelFlujoCaja, {
        saldoLiquidoActualPen: 5000,
        gastos: [],
        ingresos: [],
        cuotas: [],
        cuentas: [],
        tcUsd: 3.75,
        tcEur: 4.10,
        filasMensualesPrecalculadas: precalculadas
      })
    );

    expect(html).toContain('Dic 26 Precalc');
    expect(html).toContain('5,000.00');
  });

  it('3. Alertas proactivas recalculan inmediatamente al cambiar los techos presupuestales', () => {
    const hoy = new Date();
    const fechaMesActual = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-10`;
    const gastoMes = makeGasto({
      categoria_gasto: 'Alimentación',
      fecha_gasto: fechaMesActual,
      moneda_original: 'PEN',
      monto_original: 450,
      tipo_cambio: 1,
      monto_pen: 450
    });

    const alertasConTechoAlto = generarAlertasFinancierasProactivas({
      gastos: [gastoMes],
      ingresos: [],
      cuotas: [],
      cuentas: [],
      transferencias: [],
      techos: [{ categoria: 'Alimentación', asignado: 1000 }],
      filasFlujoMensual: [],
      tcUsd: 3.75,
      tcEur: 4.10
    });
    expect(alertasConTechoAlto.some((a) => a.tipo === 'TECHO_PRESUPUESTO')).toBe(false);

    const alertasConTechoAjustado = generarAlertasFinancierasProactivas({
      gastos: [gastoMes],
      ingresos: [],
      cuotas: [],
      cuentas: [],
      transferencias: [],
      techos: [{ categoria: 'Alimentación', asignado: 400 }],
      filasFlujoMensual: [],
      tcUsd: 3.75,
      tcEur: 4.10
    });
    expect(alertasConTechoAjustado.some((a) => a.tipo === 'TECHO_PRESUPUESTO' && a.severidad === 'CRITICA')).toBe(true);
  });

  it('4. EMPTY_GASTO_FORM_DATA expone referencias estables vacías para bypass con !isOpen', () => {
    expect(EMPTY_GASTO_FORM_DATA.cuentas).toEqual([]);
    expect(EMPTY_GASTO_FORM_DATA.actividades).toEqual([]);
    expect(EMPTY_GASTO_FORM_DATA.proyectos).toEqual([]);
    expect(EMPTY_GASTO_FORM_DATA.gastos).toEqual([]);
    expect(EMPTY_GASTO_FORM_DATA.hitos).toEqual([]);
    expect(EMPTY_GASTO_FORM_DATA.tareas).toEqual([]);
  });
});
