import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  calcularCPMCanoicoTareas,
  calcularRutaCriticaCPM,
  detectarCicloDependenciaHito
} from '../cpmService';
import {
  parseFechaIsoLocal,
  calcularProgresoTemporalLocal,
  calcularDiasDesdeFechaLocal
} from '../../utils/timeFormatters';
import type { HitoWbsRecord, TareaRecord } from '../../types';

const {
  mockMetasUpdate,
  mockIngresosUpdate,
  mockHitosUpdate,
  mockGastosUpdate,
  mockTareasUpdate,
  mockDelete,
  mockRegistrarTombstone,
  stateMocks
} = vi.hoisted(() => ({
  mockMetasUpdate: vi.fn().mockResolvedValue(1),
  mockIngresosUpdate: vi.fn().mockResolvedValue(1),
  mockHitosUpdate: vi.fn().mockResolvedValue(1),
  mockGastosUpdate: vi.fn().mockResolvedValue(1),
  mockTareasUpdate: vi.fn().mockResolvedValue(1),
  mockDelete: vi.fn().mockResolvedValue(undefined),
  mockRegistrarTombstone: vi.fn().mockResolvedValue(undefined),
  stateMocks: {
    metas: [] as Array<Record<string, unknown>>,
    ingresos: [] as Array<Record<string, unknown>>,
    hitos: [] as Array<Record<string, unknown>>,
    gastos: [] as Array<Record<string, unknown>>,
    tareas: [] as Array<Record<string, unknown>>
  }
}));

vi.mock('../../db/db', () => {
  const createEmptyWhere = () => ({
    equals: () => ({ toArray: async () => [] }),
    anyOf: () => ({ toArray: async () => [] })
  });
  return {
    registrarTombstone: (...args: unknown[]) => mockRegistrarTombstone(...args),
    db: {
      proyectos: {
        get: async (id: string) => ({ id, codigo_legado: 'PRY-010', version: 1 }),
        delete: mockDelete
      },
      hitos_wbs: {
        get: async (id: string) => stateMocks.hitos.find((h) => h.id === id) || null,
        where: createEmptyWhere,
        toArray: async () => stateMocks.hitos,
        update: (...args: unknown[]) => mockHitosUpdate(...args),
        delete: mockDelete
      },
      tareas: {
        where: createEmptyWhere,
        toArray: async () => stateMocks.tareas,
        update: (...args: unknown[]) => mockTareasUpdate(...args),
        delete: mockDelete
      },
      subtareas_pasos: {
        where: createEmptyWhere,
        delete: mockDelete
      },
      gastos: {
        where: createEmptyWhere,
        toArray: async () => stateMocks.gastos,
        update: (...args: unknown[]) => mockGastosUpdate(...args),
        delete: mockDelete
      },
      ingresos: {
        toArray: async () => stateMocks.ingresos,
        update: (...args: unknown[]) => mockIngresosUpdate(...args)
      },
      metas_planes: {
        toArray: async () => stateMocks.metas,
        update: (...args: unknown[]) => mockMetasUpdate(...args)
      },
      decisiones_tradeoff: { where: createEmptyWhere, delete: mockDelete },
      riesgos_proyecto: { where: createEmptyWhere, delete: mockDelete },
      proyectos_relaciones: { toArray: async () => [], delete: mockDelete },
      tareas_proyectos_vinculos: { toArray: async () => [], delete: mockDelete },
      tombstones: {},
      sync_deletions: {},
      transaction: async (_mode: string, _tables: unknown[], cb: () => Promise<void>) => {
        await cb();
      }
    }
  };
});

vi.mock('../syncManager', () => ({
  syncManager: {
    syncPendingRecords: vi.fn().mockResolvedValue(undefined)
  }
}));

import { eliminarProyecto, eliminarHitoWBS } from '../proyectosService';

describe('REQ-PORTAFOLIO-14 Fase B — Resiliencia de Datos, CPM Acíclico y Fechas Locales', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stateMocks.metas = [];
    stateMocks.ingresos = [];
    stateMocks.hitos = [];
    stateMocks.gastos = [];
    stateMocks.tareas = [];
  });

  it('calcularCPMCanoicoTareas corta ciclos (A -> B -> A) y self-loops sin inflar duracionProyectoHoras', () => {
    const base: Omit<TareaRecord, 'id' | 'codigo_legado' | 'id_dependencia' | 'horas_estimadas'> = {
      user_id: '00000000-0000-0000-0000-000000000001',
      nombre_tarea_actividad: 'Tarea',
      estado_tarea: '02_Por_Hacer',
      updated_at: '2026-12-24T12:00:00.000Z',
      sync_status: 'synced'
    };

    const tareasConCiclo: TareaRecord[] = [
      { ...base, id: 't1', codigo_legado: 'TAR-001', horas_estimadas: 4, id_dependencia: 'TAR-002' },
      { ...base, id: 't2', codigo_legado: 'TAR-002', horas_estimadas: 6, id_dependencia: 'TAR-001' },
      { ...base, id: 't3', codigo_legado: 'TAR-003', horas_estimadas: 3, id_dependencia: 'TAR-003' }
    ];

    const res = calcularCPMCanoicoTareas(tareasConCiclo);
    expect(Number.isFinite(res.duracionProyectoHoras)).toBe(true);
    // Sin inflación cíclica: máximo la duración individual más alta (6h), jamás iterLimit * duracion
    expect(res.duracionProyectoHoras).toBeLessThanOrEqual(6);
    expect(res.duracionProyectoHoras).toBe(6);
  });

  it('calcularRutaCriticaCPM detecta self-loops (A -> A) y detectarCicloDependenciaHito bloquea ciclos transitivos', () => {
    const hitoA: HitoWbsRecord = {
      id: 'h-a',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'WP-001',
      proyecto_id: 'p1',
      tipo_elemento_wbs: 'PAQUETE_TRABAJO',
      wbs_code: '1.1',
      fase_asociada: 'Ejecucion',
      nombre_elemento: 'Paquete A',
      estado: '01_Pendiente',
      peso_pct: 0.5,
      presupuesto_asignado: 100,
      fecha_limite: '2026-12-31',
      dependencia_hito_id: 'WP-001',
      version: 1,
      updated_at: '2026-12-24T12:00:00.000Z',
      sync_status: 'synced'
    };

    const cpmSelf = calcularRutaCriticaCPM([hitoA]);
    expect(cpmSelf.tieneCiclos).toBe(true);
    expect(cpmSelf.cicloDetectado).toContain('WP-001');

    const hitoB: HitoWbsRecord = {
      ...hitoA,
      id: 'h-b',
      codigo_legado: 'WP-002',
      dependencia_hito_id: 'WP-001'
    };
    const hitoALimpio: HitoWbsRecord = { ...hitoA, dependencia_hito_id: undefined };

    expect(detectarCicloDependenciaHito(hitoALimpio, 'WP-001', [hitoALimpio, hitoB])).toBe(true);
    expect(detectarCicloDependenciaHito(hitoALimpio, 'WP-002', [hitoALimpio, hitoB])).toBe(true);
    expect(detectarCicloDependenciaHito(hitoB, 'WP-001', [hitoALimpio, hitoB])).toBe(false);
  });

  it('eliminarProyecto desvincula metas_planes e ingresos con version++ y eliminarHitoWBS limpia hitos dependientes y gastos', async () => {
    stateMocks.metas = [{ id: 'meta-1', proyecto_id: 'proy-10', version: 2 }];
    stateMocks.ingresos = [{ id: 'ing-1', id_proyecto: 'PRY-010', id_origen_vinculado: 'PRY-010', version: 3 }];

    await eliminarProyecto('proy-10');

    expect(mockMetasUpdate).toHaveBeenCalledWith(
      'meta-1',
      expect.objectContaining({
        proyecto_id: undefined,
        version: 3,
        sync_status: 'pending'
      })
    );
    expect(mockIngresosUpdate).toHaveBeenCalledWith(
      'ing-1',
      expect.objectContaining({
        id_proyecto: undefined,
        id_origen_vinculado: undefined,
        version: 4,
        sync_status: 'pending'
      })
    );

    stateMocks.hitos = [
      { id: 'h-1', codigo_legado: 'WP-001', version: 1 },
      { id: 'h-2', codigo_legado: 'WP-002', dependencia_hito_id: 'WP-001', version: 5 }
    ];
    stateMocks.gastos = [{ id: 'gas-1', id_origen_vinculado: 'WP-001', version: 2 }];

    await eliminarHitoWBS('h-1');

    expect(mockHitosUpdate).toHaveBeenCalledWith(
      'h-2',
      expect.objectContaining({
        dependencia_hito_id: undefined,
        version: 6,
        sync_status: 'pending'
      })
    );
    expect(mockGastosUpdate).toHaveBeenCalledWith(
      'gas-1',
      expect.objectContaining({
        id_origen_vinculado: undefined,
        version: 3,
        sync_status: 'pending'
      })
    );
  });

  it('parseFechaIsoLocal y helpers temporales calculan dias y % t en medianoche local sin deriva UTC', () => {
    const inicioMs = parseFechaIsoLocal('2026-12-01');
    const esperadoLocal = new Date('2026-12-01T00:00:00').getTime();
    expect(inicioMs).toBe(esperadoLocal);

    const mediodia5 = new Date('2026-12-06T12:00:00').getTime();
    expect(calcularDiasDesdeFechaLocal('2026-12-01', mediodia5)).toBe(5);
    expect(calcularProgresoTemporalLocal('2026-12-01', '2026-12-11', mediodia5)).toBe(55);
    expect(calcularDiasDesdeFechaLocal(undefined, mediodia5)).toBeNull();
  });
});
