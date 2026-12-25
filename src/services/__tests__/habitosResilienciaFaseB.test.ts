import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  calcularDuracionEntreHorasMin,
  calcularResumenSemanalSueno,
  calcularFranjasSuenoVisiblesEnDia
} from '../../utils/suenoHelpers';
import { formatFechaIsoLocal } from '../../utils/timeFormatters';
import type { RegistroSuenoRecord } from '../../types';

const {
  mockRegistrarTombstone,
  mockActDelete,
  mockSubDelete,
  mockVinculoDelete,
  mockLogDelete,
  mockSyncPending,
  stateMocks
} = vi.hoisted(() => ({
  mockRegistrarTombstone: vi.fn().mockResolvedValue(undefined),
  mockActDelete: vi.fn().mockResolvedValue(undefined),
  mockSubDelete: vi.fn().mockResolvedValue(undefined),
  mockVinculoDelete: vi.fn().mockResolvedValue(undefined),
  mockLogDelete: vi.fn().mockResolvedValue(undefined),
  mockSyncPending: vi.fn().mockResolvedValue(undefined),
  stateMocks: {
    vinculos: [] as Array<{ id: string; habito_id: string }>,
    logs: [] as Array<{ id: string; habito_id: string }>
  }
}));

vi.mock('../../db/db', () => ({
  registrarTombstone: (...args: unknown[]) => mockRegistrarTombstone(...args),
  db: {
    actividades_personales: {
      get: async (id: string) => ({
        id,
        codigo_legado: 'ACT-099',
        nombre_actividad: 'Leer',
        tipo_compromiso: 'HABITUAL',
        frecuencia_ciclo: 'DIARIA',
        agendado_calendar: 'No'
      }),
      delete: (...args: unknown[]) => mockActDelete(...args)
    },
    subtareas_pasos: {
      where: () => ({
        equals: () => ({
          toArray: async () => [],
          delete: (...args: unknown[]) => mockSubDelete(...args)
        })
      })
    },
    habitos_metas_vinculos: {
      where: () => ({
        anyOf: () => ({
          toArray: async () => stateMocks.vinculos
        })
      }),
      delete: (...args: unknown[]) => mockVinculoDelete(...args)
    },
    habito_cumplimiento_logs: {
      where: () => ({
        anyOf: () => ({
          toArray: async () => stateMocks.logs
        })
      }),
      delete: (...args: unknown[]) => mockLogDelete(...args)
    }
  }
}));

vi.mock('../syncManager', () => ({
  syncManager: {
    syncPendingRecords: (...args: unknown[]) => mockSyncPending(...args)
  }
}));

import {
  calcularSiguienteFechaCiclo,
  eliminarActividadConAlcance
} from '../habitosService';

describe('REQ-HABITOS-12 Fase B — Resiliencia de Datos de Hábitos, Metas y Sueño', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stateMocks.vinculos = [];
    stateMocks.logs = [];
  });

  it('calcularResumenSemanalSueno ignora registros de solo siesta en promedio nocturno y calcularFranjasSuenoVisiblesEnDia marca esReal: false', () => {
    expect(calcularDuracionEntreHorasMin('', '07:00', 0)).toBe(0);
    expect(calcularDuracionEntreHorasMin('23:00', '', 0)).toBe(0);

    const soloSiesta: RegistroSuenoRecord = {
      id: 'reg-siesta-1',
      user_id: '00000000-0000-0000-0000-000000000001',
      fecha_clave: '2026-12-24',
      hora_dormir: '',
      hora_despertar: '',
      duracion_real_min: 0,
      despertares_min: 0,
      etiquetas_contexto: [],
      siestas_json: [
        { id: 's1', hora_inicio: '14:00', hora_fin: '14:20', duracion_min: 20, tipo: 'POWER_NAP' }
      ],
      sync_status: 'synced',
      created_at: '2026-12-24T14:20:00.000Z',
      updated_at: '2026-12-24T14:20:00.000Z'
    };

    const nocheReal: RegistroSuenoRecord = {
      id: 'reg-noche-1',
      user_id: '00000000-0000-0000-0000-000000000001',
      fecha_clave: '2026-12-23',
      hora_dormir: '23:00',
      hora_despertar: '07:00',
      duracion_real_min: 480,
      despertares_min: 0,
      etiquetas_contexto: [],
      siestas_json: [],
      sync_status: 'synced',
      created_at: '2026-12-23T07:00:00.000Z',
      updated_at: '2026-12-23T07:00:00.000Z'
    };

    const resumen = calcularResumenSemanalSueno([nocheReal, soloSiesta], '2026-12-24');
    expect(resumen.diasRegistrados).toBe(1);
    expect(resumen.promedioNocturnoMin).toBe(480);
    expect(resumen.totalSiestasMin).toBe(20);
    expect(resumen.cantidadSiestas).toBe(1);

    const franjas = calcularFranjasSuenoVisiblesEnDia('2026-12-24', soloSiesta, soloSiesta);
    expect(franjas.length).toBeGreaterThan(0);
    expect(franjas.every((f) => f.esReal === false)).toBe(true);
  });

  it('calcularSiguienteFechaCiclo MENSUAL acota 2026-01-31 a 2026-02-28 y salta excepciones_fechas', () => {
    expect(calcularSiguienteFechaCiclo('2026-01-31', 'MENSUAL')).toBe('2026-02-28');
    expect(calcularSiguienteFechaCiclo('2024-01-31', 'MENSUAL')).toBe('2024-02-29');

    const conExcepcion = calcularSiguienteFechaCiclo(
      '2026-12-24',
      'DIARIA',
      '',
      undefined,
      ['2026-12-25', '2026-12-26']
    );
    expect(conExcepcion).toBe('2026-12-27');
  });

  it('eliminarActividadConAlcance(ALL) limpia habitos_metas_vinculos y habito_cumplimiento_logs con tombstones', async () => {
    stateMocks.vinculos = [{ id: 'vinc-1', habito_id: 'act-99' }];
    stateMocks.logs = [{ id: 'log-1', habito_id: 'act-99' }];

    await eliminarActividadConAlcance('act-99', 'ALL', '2026-12-24');

    expect(mockRegistrarTombstone).toHaveBeenCalledWith('actividades_personales', 'act-99');
    expect(mockRegistrarTombstone).toHaveBeenCalledWith('habitos_metas_vinculos', 'vinc-1');
    expect(mockVinculoDelete).toHaveBeenCalledWith('vinc-1');
    expect(mockRegistrarTombstone).toHaveBeenCalledWith('habito_cumplimiento_logs', 'log-1');
    expect(mockLogDelete).toHaveBeenCalledWith('log-1');
    expect(mockSyncPending).toHaveBeenCalled();
  });

  it('buckets de fechas locales al mediodía (12:00) no sufren deriva -1 día en UTC-5', () => {
    const lunes = new Date(2026, 11, 21, 12, 0, 0); // 2026-12-21
    const dias = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(lunes);
      d.setDate(lunes.getDate() + i);
      return formatFechaIsoLocal(d);
    });
    expect(dias).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27'
    ]);
  });
});
