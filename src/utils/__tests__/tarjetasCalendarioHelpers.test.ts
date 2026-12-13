import { describe, it, expect } from 'vitest';
import { generarEventosTarjetasEnRango } from '../tarjetasCalendarioHelpers';
import type { CuentaFinancieraRecord, GastoRecord } from '../../types';

const nowIso = '2026-12-13T10:00:00.000Z';

function crearCuenta(overrides: Partial<CuentaFinancieraRecord>): CuentaFinancieraRecord {
  return {
    id: 'tc-1',
    user_id: 'u',
    codigo_legado: 'CTA-001',
    nombre: 'Visa Signature',
    tipo_cuenta: 'TARJETA_CREDITO',
    moneda: 'PEN',
    saldo_inicial: 0,
    linea_credito_total: 10000,
    dia_corte: 31,
    dia_pago: 15,
    desgravamen_tipo: 'FIJO',
    desgravamen_valor: 10,
    desgravamen_exonerar_saldo_cero: true,
    activa: true,
    version: 1,
    sync_status: 'synced',
    created_at: nowIso,
    updated_at: nowIso,
    ...overrides
  };
}

describe('tarjetasCalendarioHelpers (REQ-FINANZAS-06)', () => {
  it('genera eventos de Corte TC y Pago TC en rango multi-mes ajustando dia_corte=31 en febrero', () => {
    const tc = crearCuenta({ dia_corte: 31, dia_pago: 15 });
    const eventos = generarEventosTarjetasEnRango({
      cuentas: [tc],
      gastos: [],
      ingresos: [],
      cuotas: [],
      transferencias: [],
      fechaInicio: '2026-02-01',
      fechaFin: '2026-03-31'
    });

    const fechasCorte = eventos.filter((e) => e.tipoEvento === 'CORTE_TC').map((e) => e.fecha);
    const fechasPago = eventos.filter((e) => e.tipoEvento === 'PAGO_TC').map((e) => e.fecha);

    // Febrero 2026 (28 días) ajusta 31 -> 2026-02-28; marzo mantiene 2026-03-31
    expect(fechasCorte).toEqual(['2026-02-28', '2026-03-31']);
    // Pago de ciclo Ene (15 Feb) y Pago de ciclo Feb (15 Mar)
    expect(fechasPago).toEqual(['2026-02-15', '2026-03-15']);
  });

  it('calcula el monto estimado del ciclo (consumos + desgravamen) y lo incluye en el título del evento', () => {
    const tc = crearCuenta({ id: 'tc-bcp', nombre: 'BCP Visa', dia_corte: 25, dia_pago: 10 });
    const gastos: GastoRecord[] = [
      {
        id: 'g-1',
        user_id: 'u',
        codigo_legado: 'GAS-001',
        cuenta_id: 'tc-bcp',
        tipo_origen: 'ACTIVIDAD_PERSONAL',
        categoria_gasto: 'Compras',
        fecha_gasto: '2026-12-10',
        descripcion_gasto: 'Laptop',
        moneda_original: 'PEN',
        monto_original: 1000,
        tipo_cambio: 1,
        monto_pen: 1000,
        estado_pago: 'PAGADO',
        updated_at: nowIso,
        sync_status: 'synced'
      }
    ];

    const eventos = generarEventosTarjetasEnRango({
      cuentas: [tc],
      gastos,
      ingresos: [],
      cuotas: [],
      transferencias: [],
      fechaInicio: '2026-12-20',
      fechaFin: '2027-01-15'
    });

    const corte = eventos.find((e) => e.tipoEvento === 'CORTE_TC' && e.fecha === '2026-12-25');
    const pago = eventos.find((e) => e.tipoEvento === 'PAGO_TC' && e.fecha === '2027-01-10');

    expect(corte).toBeDefined();
    expect(pago).toBeDefined();
    // 1000 consumo + 10 desgravamen fijo = 1010
    expect(corte?.montoEstimadoCiclo).toBe(1010);
    expect(pago?.montoEstimadoCiclo).toBe(1010);
    expect(pago?.titulo).toContain('S/ 1010.00');
  });

  it('excluye tarjetas inactivas y cuentas que no son TARJETA_CREDITO', () => {
    const tcInactiva = crearCuenta({ id: 'tc-off', activa: false });
    const cuentaBanco = crearCuenta({ id: 'cta-bank', tipo_cuenta: 'BANCO_AHORRO' });

    const eventos = generarEventosTarjetasEnRango({
      cuentas: [tcInactiva, cuentaBanco],
      gastos: [],
      ingresos: [],
      cuotas: [],
      transferencias: [],
      fechaInicio: '2026-12-01',
      fechaFin: '2027-01-31'
    });

    expect(eventos).toHaveLength(0);
  });
});
