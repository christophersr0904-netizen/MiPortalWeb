/**
 * ============================================================================
 * TEST: src/services/__tests__/finanzasResilienciaFaseB.test.ts
 * REQUERIMIENTO: REQ-FINANZAS-12 (Fase B — Resiliencia de Datos)
 * ============================================================================
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { generarUuidDeterministicoRecurrencia } from '../../utils/recurrenciaFinancieraHelpers';
import { calcularEstadoCuentaCiclo } from '../../utils/cuentasFinancierasHelpers';
import {
  mergePlantillasGastoPorId,
  mergeGastosPorDetallar,
  type PlantillaGastoRapido
} from '../../utils/plantillasGastoHelpers';
import { isUuid } from '../syncPayloadSanitizer';
import type {
  CuentaFinancieraRecord,
  TransferenciaFinancieraRecord,
  GastoRecord,
  IngresoRecord,
  CuotaRecord,
  ReglaRecurrenciaFinancieraRecord
} from '../../types';

// Store en memoria para mockear Dexie sin IndexedDB en Node
interface MemoryStore {
  cuentas: Map<string, CuentaFinancieraRecord>;
  transferencias: Map<string, TransferenciaFinancieraRecord>;
  gastos: Map<string, GastoRecord>;
  ingresos: Map<string, IngresoRecord>;
  cuotas: Map<string, CuotaRecord>;
  reglas: Map<string, ReglaRecurrenciaFinancieraRecord>;
  tombstones: Array<{ tabla: string; id: string }>;
}

const { mem, makeTableMock } = vi.hoisted(() => {
  const store: MemoryStore = {
    cuentas: new Map(),
    transferencias: new Map(),
    gastos: new Map(),
    ingresos: new Map(),
    cuotas: new Map(),
    reglas: new Map(),
    tombstones: []
  };

  function factory<T extends { id: string }>(map: Map<string, T>) {
    return {
      get: vi.fn(async (id: string) => map.get(id)),
      add: vi.fn(async (rec: T) => {
        map.set(rec.id, { ...rec });
        return rec.id;
      }),
      put: vi.fn(async (rec: T) => {
        map.set(rec.id, { ...rec });
        return rec.id;
      }),
      update: vi.fn(async (id: string, changes: Partial<T>) => {
        const prev = map.get(id);
        if (!prev) return 0;
        map.set(id, { ...prev, ...changes });
        return 1;
      }),
      delete: vi.fn(async (id: string) => {
        map.delete(id);
      }),
      toArray: vi.fn(async () => Array.from(map.values())),
      filter: vi.fn((fn: (item: T) => boolean) => ({
        toArray: async () => Array.from(map.values()).filter(fn),
        first: async () => Array.from(map.values()).find(fn)
      }))
    };
  }

  return { mem: store, makeTableMock: factory };
});

vi.mock('../../db/db', () => ({
  db: {
    cuentas_financieras: makeTableMock(mem.cuentas),
    transferencias_financieras: makeTableMock(mem.transferencias),
    gastos: makeTableMock(mem.gastos),
    ingresos: makeTableMock(mem.ingresos),
    cuotas: makeTableMock(mem.cuotas),
    reglas_recurrencia_financiera: makeTableMock(mem.reglas),
    transaction: vi.fn(async (_mode: string, _tables: unknown[], cb: () => Promise<void>) => {
      await cb();
    })
  },
  registrarTombstone: vi.fn(async (tabla: string, id: string) => {
    mem.tombstones.push({ tabla, id });
  })
}));

vi.mock('../syncManager', () => ({
  syncManager: {
    syncPendingRecords: vi.fn(async () => ({ success: 0, failed: 0 }))
  }
}));

vi.mock('../calendarSyncService', () => ({
  obtenerGoogleEventId: vi.fn(() => null),
  sincronizarGastoCalendar: vi.fn(async () => ({ success: true, mode: 'SKIP' })),
  sincronizarCuotaCalendar: vi.fn(async () => ({ success: true, mode: 'SKIP' })),
  sincronizarEliminacionCalendar: vi.fn(async () => ({ success: true }))
}));

import {
  eliminarCuentaFinanciera,
  crearTransferenciaFinanciera
} from '../cuentasFinancierasService';
import {
  conciliarCuotaConGasto,
  revertirCuotaYGasto
} from '../cuotasService';

const UUID_CTA_1 = '11111111-1111-4111-8111-111111111111';
const UUID_CTA_2 = '22222222-2222-4222-8222-222222222222';
const UUID_CUOTA = '33333333-3333-4333-8333-333333333333';
const UUID_TRF = '44444444-4444-4444-8444-444444444444';
const UUID_GASTO = '55555555-5555-4555-8555-555555555555';
const UUID_ING = '66666666-6666-4666-8666-666666666666';
const UUID_REGLA = '77777777-7777-4777-8777-777777777777';
const UUID_USER = '00000000-0000-0000-0000-000000000001';

describe('REQ-FINANZAS-12: Resiliencia de Datos (Fase B)', () => {
  beforeEach(() => {
    mem.cuentas.clear();
    mem.transferencias.clear();
    mem.gastos.clear();
    mem.ingresos.clear();
    mem.cuotas.clear();
    mem.reglas.clear();
    mem.tombstones.length = 0;
  });

  it('1. generarUuidDeterministicoRecurrencia devuelve siempre el mismo UUID v5 válido para igual (reglaId, fecha) y distinto para fechas diferentes', () => {
    const u1 = generarUuidDeterministicoRecurrencia(UUID_REGLA, '2026-12-25');
    const u2 = generarUuidDeterministicoRecurrencia(UUID_REGLA, '2026-12-25T14:30:00Z');
    const u3 = generarUuidDeterministicoRecurrencia(UUID_REGLA, '2027-01-25');

    expect(isUuid(u1)).toBe(true);
    expect(u1.split('-')[2].startsWith('5')).toBe(true);
    expect(u1).toBe(u2);
    expect(u1).not.toBe(u3);
  });

  it('2. eliminarCuentaFinanciera limpia cuenta_id en gastos/ingresos/cuotas/reglas y borra transferencias asociadas con tombstone', async () => {
    const now = '2026-12-25T10:00:00.000Z';
    mem.cuentas.set(UUID_CTA_1, {
      id: UUID_CTA_1,
      user_id: UUID_USER,
      codigo_legado: 'CTA-001',
      nombre: 'BCP Ahorros',
      tipo_cuenta: 'BANCO_AHORRO',
      moneda: 'PEN',
      saldo_inicial: 1000,
      es_predeterminada: false,
      activa: true,
      version: 1,
      sync_status: 'synced',
      created_at: now,
      updated_at: now
    });
    mem.gastos.set(UUID_GASTO, {
      id: UUID_GASTO,
      user_id: UUID_USER,
      codigo_legado: 'GAS-001',
      tipo_origen: 'PERSONAL',
      cuenta_id: UUID_CTA_1,
      categoria_gasto: 'Varios',
      fecha_gasto: '2026-12-20',
      descripcion_gasto: 'Café',
      moneda_original: 'PEN',
      monto_original: 12,
      tipo_cambio: 1,
      monto_pen: 12,
      estado_pago: 'PAGADO',
      version: 2,
      updated_at: now,
      sync_status: 'synced'
    });
    mem.ingresos.set(UUID_ING, {
      id: UUID_ING,
      user_id: UUID_USER,
      codigo_legado: 'ING-001',
      tipo_origen: 'HONORARIO',
      cuenta_id: UUID_CTA_1,
      categoria_ingreso: 'Honorarios',
      fecha_ingreso: '2026-12-20',
      descripcion_ingreso: 'Pago',
      moneda_original: 'PEN',
      monto_original: 500,
      tipo_cambio: 1,
      monto_pen: 500,
      estado_cobro: 'COBRADO',
      version: 1,
      updated_at: now,
      sync_status: 'synced'
    });
    mem.cuotas.set(UUID_CUOTA, {
      id: UUID_CUOTA,
      user_id: UUID_USER,
      codigo_legado: 'CUO-001',
      cuenta_id: UUID_CTA_1,
      entidad_financiera: 'BCP',
      numero_cuota: 1,
      total_cuotas: 3,
      monto_cuota: 100,
      moneda: 'PEN',
      fecha_vencimiento: '2026-12-30',
      estado_cuota: 'PENDIENTE',
      version: 1,
      updated_at: now,
      sync_status: 'synced'
    });
    mem.reglas.set(UUID_REGLA, {
      id: UUID_REGLA,
      user_id: UUID_USER,
      codigo_legado: 'REC-001',
      tipo_flujo: 'GASTO',
      descripcion: 'Internet',
      categoria: 'Servicios',
      moneda_original: 'PEN',
      monto_original: 90,
      tipo_cambio: 1,
      cuenta_id: UUID_CTA_1,
      frecuencia: 'MENSUAL',
      fecha_inicio: '2026-12-01',
      proxima_fecha_generacion: '2027-01-01',
      horizonte_meses: 3,
      activa: true,
      version: 1,
      sync_status: 'synced',
      created_at: now,
      updated_at: now
    });
    mem.transferencias.set(UUID_TRF, {
      id: UUID_TRF,
      user_id: UUID_USER,
      codigo_legado: 'TRF-001',
      tipo_transferencia: 'TRANSFERENCIA',
      cuenta_origen_id: UUID_CTA_1,
      cuenta_destino_id: UUID_CTA_2,
      monto_origen: 200,
      moneda_origen: 'PEN',
      monto_destino: 200,
      moneda_destino: 'PEN',
      tipo_cambio: 1,
      fecha: '2026-12-22',
      version: 1,
      sync_status: 'synced',
      created_at: now,
      updated_at: now
    });

    const res = await eliminarCuentaFinanciera(UUID_CTA_1);
    expect(res.eliminada).toBe(true);
    expect(res.gastosActualizados).toBe(1);
    expect(res.ingresosActualizados).toBe(1);
    expect(res.cuotasActualizadas).toBe(1);
    expect(res.reglasActualizadas).toBe(1);
    expect(res.transferenciasEliminadas).toBe(1);

    expect(mem.cuentas.has(UUID_CTA_1)).toBe(false);
    expect(mem.transferencias.has(UUID_TRF)).toBe(false);
    expect(mem.gastos.get(UUID_GASTO)?.cuenta_id).toBeNull();
    expect(mem.gastos.get(UUID_GASTO)?.version).toBe(3);
    expect(mem.ingresos.get(UUID_ING)?.cuenta_id).toBeNull();
    expect(mem.cuotas.get(UUID_CUOTA)?.cuenta_id).toBeNull();
    expect(mem.reglas.get(UUID_REGLA)?.cuenta_id).toBeNull();
    expect(mem.tombstones).toEqual(
      expect.arrayContaining([
        { tabla: 'transferencias_financieras', id: UUID_TRF },
        { tabla: 'cuentas_financieras', id: UUID_CTA_1 }
      ])
    );
  });

  it('3. conciliarCuotaConGasto (idempotente) y revertirCuotaYGasto mantienen paridad exacta sin doble conteo y con version++', async () => {
    const now = '2026-12-25T10:00:00.000Z';
    mem.cuotas.set(UUID_CUOTA, {
      id: UUID_CUOTA,
      user_id: UUID_USER,
      codigo_legado: 'CUO-001',
      entidad_financiera: 'Interbank',
      numero_cuota: 1,
      total_cuotas: 6,
      monto_cuota: 250,
      moneda: 'PEN',
      fecha_vencimiento: '2026-12-28',
      estado_cuota: 'PENDIENTE',
      version: 1,
      updated_at: now,
      sync_status: 'synced'
    });

    const r1 = await conciliarCuotaConGasto(UUID_CUOTA, { fechaPago: '2026-12-25' });
    expect(r1.cuota?.estado_cuota).toBe('PAGADO');
    expect(r1.cuota?.version).toBe(2);
    expect(mem.gastos.size).toBe(1);

    // Segunda llamada idempotente: no crea un segundo gasto
    const r2 = await conciliarCuotaConGasto(UUID_CUOTA, { fechaPago: '2026-12-25' });
    expect(mem.gastos.size).toBe(1);
    expect(r2.gastoCreado?.id).toBe(r1.gastoCreado?.id);

    // Reversión: vuelve a PENDIENTE, version++ y elimina el gasto con tombstone
    const rev = await revertirCuotaYGasto(UUID_CUOTA, 'PENDIENTE');
    expect(rev.cuota?.estado_cuota).toBe('PENDIENTE');
    expect(rev.cuota?.version).toBe(4);
    expect(rev.gastosEliminados).toBe(1);
    expect(mem.gastos.size).toBe(0);
    expect(mem.tombstones.some((t) => t.tabla === 'gastos' && t.id === r1.gastoCreado?.id)).toBe(true);
  });

  it('4. crearTransferenciaFinanciera rechaza cuenta_origen_id === cuenta_destino_id', async () => {
    await expect(
      crearTransferenciaFinanciera({
        cuenta_origen_id: UUID_CTA_1,
        cuenta_destino_id: UUID_CTA_1,
        monto_origen: 100,
        monto_destino: 100,
        moneda_origen: 'PEN',
        moneda_destino: 'PEN'
      })
    ).rejects.toThrow();
  });

  it('5. calcularEstadoCuentaCiclo con fechaFinPagos = fechaPago descuenta pagos realizados después del corte', () => {
    const now = '2026-12-25T10:00:00.000Z';
    const tarjeta: CuentaFinancieraRecord = {
      id: UUID_CTA_1,
      user_id: UUID_USER,
      codigo_legado: 'CTA-TC',
      nombre: 'Visa Black',
      tipo_cuenta: 'TARJETA_CREDITO',
      moneda: 'PEN',
      saldo_inicial: 0,
      linea_credito_total: 10000,
      dia_corte: 25,
      dia_pago: 10,
      desgravamen_tipo: 'NINGUNO',
      es_predeterminada: false,
      activa: true,
      version: 1,
      sync_status: 'synced',
      created_at: now,
      updated_at: now
    };
    const consumos: GastoRecord[] = [
      {
        id: UUID_GASTO,
        user_id: UUID_USER,
        codigo_legado: 'GAS-10',
        tipo_origen: 'PERSONAL',
        cuenta_id: UUID_CTA_1,
        categoria_gasto: 'Compras',
        fecha_gasto: '2026-12-10',
        descripcion_gasto: 'Compra en ciclo',
        moneda_original: 'PEN',
        monto_original: 400,
        tipo_cambio: 1,
        monto_pen: 400,
        estado_pago: 'PAGADO',
        updated_at: now,
        sync_status: 'synced'
      }
    ];
    const pagoPostCorte: TransferenciaFinancieraRecord[] = [
      {
        id: UUID_TRF,
        user_id: UUID_USER,
        codigo_legado: 'TRF-10',
        tipo_transferencia: 'PAGO_TARJETA',
        cuenta_origen_id: UUID_CTA_2,
        cuenta_destino_id: UUID_CTA_1,
        monto_origen: 400,
        moneda_origen: 'PEN',
        monto_destino: 400,
        moneda_destino: 'PEN',
        tipo_cambio: 1,
        fecha: '2027-01-05', // Posterior al corte 2026-12-25 pero anterior al pago 2027-01-10
        version: 1,
        sync_status: 'synced',
        created_at: now,
        updated_at: now
      }
    ];

    const sinVentanaPostCorte = calcularEstadoCuentaCiclo(
      tarjeta,
      consumos,
      [],
      [],
      pagoPostCorte,
      '2026-11-26',
      '2026-12-25'
    );
    expect(sinVentanaPostCorte.totalAPagar).toBe(400);

    const conVentanaPostCorte = calcularEstadoCuentaCiclo(
      tarjeta,
      consumos,
      [],
      [],
      pagoPostCorte,
      '2026-11-26',
      '2026-12-25',
      3.75,
      4.10,
      '2027-01-10'
    );
    expect(conVentanaPostCorte.totalPagosAplicados).toBe(400);
    expect(conVentanaPostCorte.totalAPagar).toBe(0);
  });

  it('6. mergePlantillasGastoPorId y mergeGastosPorDetallar evitan lost updates entre dispositivos', () => {
    const remotas: PlantillaGastoRapido[] = [
      {
        id: 'tpl-a',
        nombre: 'Café Remoto',
        categoria_gasto: 'Ocio',
        metodo_pago: 'Yape / Plin',
        moneda_original: 'PEN',
        monto_sugerido: 10,
        icono: 'Coffee',
        orden: 1
      },
      {
        id: 'tpl-remota-unica',
        nombre: 'Estacionamiento',
        categoria_gasto: 'Transporte',
        metodo_pago: 'Efectivo',
        moneda_original: 'PEN',
        monto_sugerido: 8,
        icono: 'Car',
        orden: 2
      }
    ];
    const locales: PlantillaGastoRapido[] = [
      {
        id: 'tpl-a',
        nombre: 'Café Local Editado',
        categoria_gasto: 'Ocio',
        metodo_pago: 'Yape / Plin',
        moneda_original: 'PEN',
        monto_sugerido: 14,
        icono: 'Coffee',
        orden: 1
      },
      {
        id: 'tpl-local-unica',
        nombre: 'Gimnasio',
        categoria_gasto: 'Salud',
        metodo_pago: 'Tarjeta de Crédito',
        moneda_original: 'PEN',
        monto_sugerido: 120,
        icono: 'Zap',
        orden: 3
      }
    ];

    const mergedTpl = mergePlantillasGastoPorId(remotas, locales);
    expect(mergedTpl.map((p) => p.id)).toEqual(['tpl-a', 'tpl-remota-unica', 'tpl-local-unica']);
    expect(mergedTpl[0].nombre).toBe('Café Local Editado');

    const idsValidos = new Set(['gas-1', 'gas-2', 'gas-3']);
    const mergedIds = mergeGastosPorDetallar(['gas-1', 'gas-borrado'], ['gas-2', 'gas-1'], idsValidos);
    expect(mergedIds.sort()).toEqual(['gas-1', 'gas-2']);
  });
});
