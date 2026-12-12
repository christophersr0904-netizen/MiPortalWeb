import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActividadPersonal, HabitoLogRecord } from '../../types';

interface MockStores {
  actividades_personales: Map<string, ActividadPersonal>;
  habito_cumplimiento_logs: Map<string, HabitoLogRecord>;
}

const mockStores = vi.hoisted<MockStores>(() => ({
  actividades_personales: new Map<string, ActividadPersonal>(),
  habito_cumplimiento_logs: new Map<string, HabitoLogRecord>()
}));

const registrarTombstoneMock = vi.hoisted(() =>
  vi.fn<(tabla: string, registroId: string) => Promise<void>>(async () => {})
);
const syncPendingRecordsMock = vi.hoisted(() => vi.fn<() => Promise<void>>(async () => {}));

function crearTablaMock<T extends { id: string }>(mapa: Map<string, T>) {
  return {
    get: async (id: string): Promise<T | undefined> => mapa.get(id),
    toArray: async (): Promise<T[]> => Array.from(mapa.values()),
    put: async (item: T): Promise<string> => {
      mapa.set(item.id, { ...item });
      return item.id;
    },
    update: async (id: string, patch: Partial<T>): Promise<number> => {
      const existente = mapa.get(id);
      if (!existente) return 0;
      mapa.set(id, { ...existente, ...patch });
      return 1;
    },
    delete: async (id: string): Promise<void> => {
      mapa.delete(id);
    },
    where: (campo: keyof T) => ({
      equals: (valor: unknown) => ({
        filter: (pred: (item: T) => boolean) => ({
          toArray: async (): Promise<T[]> =>
            Array.from(mapa.values()).filter((item) => item[campo] === valor && pred(item))
        }),
        toArray: async (): Promise<T[]> =>
          Array.from(mapa.values()).filter((item) => item[campo] === valor)
      })
    })
  };
}

vi.mock('../../db/db', () => ({
  db: {
    actividades_personales: crearTablaMock<ActividadPersonal>(mockStores.actividades_personales),
    habito_cumplimiento_logs: crearTablaMock<HabitoLogRecord>(mockStores.habito_cumplimiento_logs)
  },
  registrarTombstone: registrarTombstoneMock
}));

vi.mock('../syncManager', () => ({
  syncManager: {
    syncPendingRecords: syncPendingRecordsMock
  }
}));

import {
  acreditarHorasFocoEnHabitoPorId,
  completarActividadPersonalLocal,
  formatFechaIsoLocal,
  registrarAvanceCuantitativoLocal
} from '../habitosService';
import { sanitizarHabitoLogPayload } from '../syncPayloadSanitizer';

function crearActividadBase(overrides: Partial<ActividadPersonal> = {}): ActividadPersonal {
  const hoy = formatFechaIsoLocal();
  return {
    id: '11111111-1111-4111-8111-111111111111',
    user_id: '22222222-2222-4222-8222-222222222222',
    codigo_legado: 'ACT-010',
    nombre_actividad: 'Leer documentación técnica',
    tipo_compromiso: 'HABITUAL',
    categoria_vida: 'DESARROLLO_ESTUDIO',
    unidad_medida: 'págs',
    meta_objetivo_total: 100,
    valor_acumulado_actual: 10,
    nivel_rescate_minimo: 5,
    estado: '02_Por_Hacer',
    racha_actual: 2,
    fecha_programada: hoy,
    duracion_horas: 1.0,
    agendado_calendar: 'No',
    frecuencia_ciclo: 'DIARIA',
    updated_at: '2026-06-10T00:00:00.000Z',
    version: 1,
    sync_status: 'synced',
    ...overrides
  };
}

describe('REQ-HABITOS-06 — Logs de Hábitos, Tombstones y Acreditación Pomodoro', () => {
  beforeEach(() => {
    mockStores.actividades_personales.clear();
    mockStores.habito_cumplimiento_logs.clear();
    vi.clearAllMocks();
  });

  it('registrarAvanceCuantitativoLocal crea y acumula valor_cuantitativo_sumado en habito_cumplimiento_logs con sync_status pending', async () => {
    const act = crearActividadBase();
    mockStores.actividades_personales.set(act.id, act);

    await registrarAvanceCuantitativoLocal(act, 5);
    let logs = Array.from(mockStores.habito_cumplimiento_logs.values());
    expect(logs).toHaveLength(1);
    expect(logs[0].valor_cuantitativo_sumado).toBe(5);
    expect(logs[0].sync_status).toBe('pending');
    expect(logs[0].es_rescate).toBe(true);

    // Segundo avance el mismo día: acumula en el mismo log
    await registrarAvanceCuantitativoLocal(act, 3);
    logs = Array.from(mockStores.habito_cumplimiento_logs.values());
    expect(logs).toHaveLength(1);
    expect(logs[0].valor_cuantitativo_sumado).toBe(8);
    expect(logs[0].sync_status).toBe('pending');
    expect(syncPendingRecordsMock).toHaveBeenCalled();
  });

  it('completarActividadPersonalLocal al desmarcar registra tombstone en habito_cumplimiento_logs antes de eliminar', async () => {
    const hoy = formatFechaIsoLocal();
    const act = crearActividadBase({
      estado: '04_Completado',
      ultima_fecha_completado: hoy,
      historial_fechas: [hoy]
    });
    mockStores.actividades_personales.set(act.id, act);

    const logHoy: HabitoLogRecord = {
      id: '33333333-3333-4333-8333-333333333333',
      user_id: act.user_id,
      habito_id: act.id,
      fecha_registro: hoy,
      completado: true,
      valor_cuantitativo_sumado: 1,
      updated_at: '2026-06-10T10:00:00.000Z',
      sync_status: 'synced'
    };
    mockStores.habito_cumplimiento_logs.set(logHoy.id, logHoy);

    await completarActividadPersonalLocal(act, false);

    expect(registrarTombstoneMock).toHaveBeenCalledWith('habito_cumplimiento_logs', logHoy.id);
    expect(mockStores.habito_cumplimiento_logs.has(logHoy.id)).toBe(false);
  });

  it('acreditarHorasFocoEnHabitoPorId registra y acumula duracion_real_horas diferente a la estimada', async () => {
    const act = crearActividadBase({ duracion_horas: 1.0 });
    mockStores.actividades_personales.set(act.id, act);

    // Ignorar sesiones < 10s
    const ignorada = await acreditarHorasFocoEnHabitoPorId(act.id, 5);
    expect(ignorada).toBeNull();
    expect(mockStores.habito_cumplimiento_logs.size).toBe(0);

    // 1800s = 0.5h (vs 1.0h estimada -> deltaHoras = -0.5 !== 0)
    const horas1 = await acreditarHorasFocoEnHabitoPorId(act.id, 1800);
    expect(horas1).toBe(0.5);

    // +900s = 0.25h -> total 0.75h
    const horas2 = await acreditarHorasFocoEnHabitoPorId(act.id, 900);
    expect(horas2).toBe(0.75);

    const logs = Array.from(mockStores.habito_cumplimiento_logs.values());
    expect(logs).toHaveLength(1);
    expect(logs[0].duracion_estimada_horas).toBe(1.0);
    expect(logs[0].duracion_real_horas).toBe(0.75);
    expect((logs[0].duracion_real_horas ?? 0) - (logs[0].duracion_estimada_horas ?? 0)).toBe(-0.25);
    expect(logs[0].sync_status).toBe('pending');
  });

  it('sanitizarHabitoLogPayload excluye sync_status y preserva campos numéricos finitos', () => {
    const log: HabitoLogRecord = {
      id: '44444444-4444-4444-8444-444444444444',
      user_id: '00000000-0000-0000-0000-000000000001',
      habito_id: 'ACT-010',
      fecha_registro: '2026-06-10',
      completado: true,
      valor_cuantitativo_sumado: 12.5,
      es_rescate: true,
      dias_desfase: -1,
      duracion_estimada_horas: 1,
      duracion_real_horas: 0.75,
      updated_at: '2026-06-10T12:00:00.000Z',
      sync_status: 'pending'
    };

    const habitoUuidRemoto = '55555555-5555-4555-8555-555555555555';
    const userUuidReal = '66666666-6666-4666-8666-666666666666';

    const payload = sanitizarHabitoLogPayload(log, habitoUuidRemoto, userUuidReal);

    expect('sync_status' in payload).toBe(false);
    expect(payload.habito_id).toBe(habitoUuidRemoto);
    expect(payload.user_id).toBe(userUuidReal);
    expect(payload.valor_cuantitativo_sumado).toBe(12.5);
    expect(payload.duracion_estimada_horas).toBe(1);
    expect(payload.duracion_real_horas).toBe(0.75);
    expect(payload.dias_desfase).toBe(-1);
    expect(payload.es_rescate_minimo).toBe(true);
  });
});
