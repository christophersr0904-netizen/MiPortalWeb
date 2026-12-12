import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ActividadPersonal,
  HabitoLogRecord,
  HabitoMetaVinculo,
  HitoPlanRecord,
  MetaPlanRecord
} from '../../types';

interface MockStores {
  metas_planes: Map<string, MetaPlanRecord>;
  planes_accion_hitos: Map<string, HitoPlanRecord>;
  habitos_metas_vinculos: Map<string, HabitoMetaVinculo>;
  actividades_personales: Map<string, ActividadPersonal>;
}

const mockStores = vi.hoisted<MockStores>(() => ({
  metas_planes: new Map<string, MetaPlanRecord>(),
  planes_accion_hitos: new Map<string, HitoPlanRecord>(),
  habitos_metas_vinculos: new Map<string, HabitoMetaVinculo>(),
  actividades_personales: new Map<string, ActividadPersonal>()
}));

const registrarTombstoneMock = vi.hoisted(() =>
  vi.fn<(tabla: string, registroId: string) => Promise<void>>(async () => {})
);
const syncPendingRecordsMock = vi.hoisted(() => vi.fn<() => Promise<void>>(async () => {}));
const actividadesUpdateSpy = vi.hoisted(() => vi.fn());
const actividadesPutSpy = vi.hoisted(() => vi.fn());
const metasUpdateSpy = vi.hoisted(() => vi.fn());

function crearTablaMock<T extends { id: string }>(
  mapa: Map<string, T>,
  onUpdate?: (id: string, patch: Partial<T>) => void,
  onPut?: (item: T) => void
) {
  return {
    get: async (id: string): Promise<T | undefined> => mapa.get(id),
    toArray: async (): Promise<T[]> => Array.from(mapa.values()),
    put: async (item: T): Promise<string> => {
      onPut?.(item);
      mapa.set(item.id, { ...item });
      return item.id;
    },
    bulkPut: async (items: T[]): Promise<void> => {
      for (const item of items) {
        onPut?.(item);
        mapa.set(item.id, { ...item });
      }
    },
    update: async (id: string, patch: Partial<T>): Promise<number> => {
      onUpdate?.(id, patch);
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
        toArray: async (): Promise<T[]> =>
          Array.from(mapa.values()).filter((item) => item[campo] === valor),
        delete: async (): Promise<number> => {
          let eliminados = 0;
          for (const [k, v] of Array.from(mapa.entries())) {
            if (v[campo] === valor) {
              mapa.delete(k);
              eliminados++;
            }
          }
          return eliminados;
        }
      })
    })
  };
}

vi.mock('../../db/db', () => ({
  db: {
    metas_planes: crearTablaMock<MetaPlanRecord>(
      mockStores.metas_planes,
      (id, patch) => metasUpdateSpy(id, patch)
    ),
    planes_accion_hitos: crearTablaMock<HitoPlanRecord>(mockStores.planes_accion_hitos),
    habitos_metas_vinculos: crearTablaMock<HabitoMetaVinculo>(mockStores.habitos_metas_vinculos),
    actividades_personales: crearTablaMock<ActividadPersonal>(
      mockStores.actividades_personales,
      (id, patch) => actividadesUpdateSpy(id, patch),
      (item) => actividadesPutSpy(item)
    ),
    transaction: async (_mode: string, _tables: unknown, fn: () => Promise<void>) => {
      await fn();
    }
  },
  registrarTombstone: registrarTombstoneMock
}));

vi.mock('../syncManager', () => ({
  syncManager: {
    syncPendingRecords: syncPendingRecordsMock
  }
}));

import {
  calcularProyeccionMeta,
  desvincularHabitoLocal,
  guardarMetaPlanLocal,
  recalcularProgresoMetaLocal,
  registrarAvanceMetaLocal
} from '../metasService';

describe('REQ-HABITOS-02 — Integridad de Metas y Hábitos (Fase 1)', () => {
  beforeEach(() => {
    mockStores.metas_planes.clear();
    mockStores.planes_accion_hitos.clear();
    mockStores.habitos_metas_vinculos.clear();
    mockStores.actividades_personales.clear();
    vi.clearAllMocks();
  });

  it('B1/B2: registrarAvanceMetaLocal suma exactamente una vez en metas_planes con version++ y sync pending sin tocar actividades_personales', async () => {
    const metaInicial: MetaPlanRecord = {
      id: 'meta-uuid-01',
      user_id: 'user-01',
      codigo_legado: 'MET-001',
      nombre_meta: 'Leer 20 libros',
      categoria_vida: 'DESARROLLO_ESTUDIO',
      tipo_meta: 'CUANTITATIVA',
      unidad_medida: 'libros',
      meta_objetivo_total: 20,
      valor_acumulado_actual: 5,
      nivel_rescate_minimo: 1,
      peso_hitos_pct: 0,
      peso_habitos_pct: 100,
      fecha_inicio: '2026-01-01',
      estado: '02_En_Progreso',
      updated_at: '2026-01-01T00:00:00.000Z',
      version: 2,
      sync_status: 'synced'
    };
    mockStores.metas_planes.set(metaInicial.id, metaInicial);

    const resultado = await registrarAvanceMetaLocal(metaInicial.id, 3);

    expect(resultado).not.toBeNull();
    expect(resultado?.valor_acumulado_actual).toBe(8);
    expect(resultado?.version).toBe(3);
    expect(resultado?.sync_status).toBe('pending');
    expect(mockStores.metas_planes.get(metaInicial.id)?.valor_acumulado_actual).toBe(8);
    expect(actividadesUpdateSpy).not.toHaveBeenCalled();
    expect(actividadesPutSpy).not.toHaveBeenCalled();
    expect(mockStores.actividades_personales.size).toBe(0);
    expect(syncPendingRecordsMock).toHaveBeenCalled();
  });

  it('B3: guardarMetaPlanLocal genera correlativos globales únicos HIT-PLN-XXX entre distintas metas sin colisión', async () => {
    await guardarMetaPlanLocal(
      { nombre_meta: 'Meta Alpha' },
      [
        { titulo_hito: 'Hito A1', peso_relativo: 50 },
        { titulo_hito: 'Hito A2', peso_relativo: 50 }
      ]
    );

    await guardarMetaPlanLocal(
      { nombre_meta: 'Meta Beta' },
      [{ titulo_hito: 'Hito B1', peso_relativo: 100 }]
    );

    const codigosHitos = Array.from(mockStores.planes_accion_hitos.values())
      .map((h) => h.codigo_legado)
      .sort();

    expect(codigosHitos).toEqual(['HIT-PLN-001', 'HIT-PLN-002', 'HIT-PLN-003']);
  });

  it('R1: guardarMetaPlanLocal reutiliza el UUID de vínculos intactos sin emitir tombstones y solo registra tombstone para vínculos removidos', async () => {
    const metaCreada = await guardarMetaPlanLocal(
      { nombre_meta: 'Meta Vínculos' },
      [],
      [{ habito_id: 'hab-1' }, { habito_id: 'hab-2' }]
    );

    const vinculosIniciales = Array.from(mockStores.habitos_metas_vinculos.values());
    const vinculoHab1 = vinculosIniciales.find((v) => v.habito_id === 'hab-1');
    const vinculoHab2 = vinculosIniciales.find((v) => v.habito_id === 'hab-2');
    expect(vinculoHab1).toBeDefined();
    expect(vinculoHab2).toBeDefined();

    vi.clearAllMocks();

    // Editar manteniendo hab-1 y removiendo hab-2
    await guardarMetaPlanLocal(
      metaCreada,
      [],
      [{ habito_id: 'hab-1', factor_conversion: 2 }]
    );

    const vinculosActuales = Array.from(mockStores.habitos_metas_vinculos.values());
    expect(vinculosActuales).toHaveLength(1);
    expect(vinculosActuales[0].id).toBe(vinculoHab1?.id);
    expect(vinculosActuales[0].factor_conversion).toBe(2);

    expect(registrarTombstoneMock).toHaveBeenCalledTimes(1);
    expect(registrarTombstoneMock).toHaveBeenCalledWith('habitos_metas_vinculos', vinculoHab2?.id);
  });

  it('B4: desvincularHabitoLocal registra tombstone y elimina el vínculo disparando sync', async () => {
    const metaCreada = await guardarMetaPlanLocal(
      { nombre_meta: 'Meta Desvincular' },
      [],
      [{ habito_id: 'hab-x' }]
    );
    const vinculo = Array.from(mockStores.habitos_metas_vinculos.values())[0];
    expect(metaCreada.id).toBeTruthy();
    expect(vinculo).toBeDefined();
    vi.clearAllMocks();

    const ok = await desvincularHabitoLocal(vinculo.id);

    expect(ok).toBe(true);
    expect(registrarTombstoneMock).toHaveBeenCalledWith('habitos_metas_vinculos', vinculo.id);
    expect(mockStores.habitos_metas_vinculos.has(vinculo.id)).toBe(false);
    expect(syncPendingRecordsMock).toHaveBeenCalled();
  });

  it('R3: recalcularProgresoMetaLocal no realiza update innecesario si el estado de la meta no cambia', async () => {
    const meta: MetaPlanRecord = {
      id: 'meta-r3',
      user_id: 'user-01',
      codigo_legado: 'MET-099',
      nombre_meta: 'Meta estable',
      categoria_vida: 'SALUD_DEPORTE',
      tipo_meta: 'CUANTITATIVA',
      unidad_medida: 'km',
      meta_objetivo_total: 100,
      valor_acumulado_actual: 40,
      nivel_rescate_minimo: 1,
      peso_hitos_pct: 0,
      peso_habitos_pct: 100,
      fecha_inicio: '2026-01-01',
      estado: '02_En_Progreso',
      updated_at: '2026-01-01T00:00:00.000Z',
      version: 1,
      sync_status: 'synced'
    };
    mockStores.metas_planes.set(meta.id, meta);

    const progreso = await recalcularProgresoMetaLocal(meta.id);

    expect(progreso).toBe(40);
    expect(metasUpdateSpy).not.toHaveBeenCalled();
  });

  it('B5: calcularProyeccionMeta devuelve mensajeBadge libre de emojis en escenarios de riesgo, crítico e hitos vencidos', () => {
    const meta: MetaPlanRecord = {
      id: 'meta-b5',
      user_id: 'user-01',
      codigo_legado: 'MET-100',
      nombre_meta: 'Meta Proyección',
      categoria_vida: 'FINANZAS_TRAMITES',
      tipo_meta: 'CUANTITATIVA',
      unidad_medida: 'sesiones',
      meta_objetivo_total: 100,
      valor_acumulado_actual: 10,
      nivel_rescate_minimo: 1,
      peso_hitos_pct: 50,
      peso_habitos_pct: 50,
      fecha_inicio: '2026-01-01',
      fecha_fin: '2026-02-01',
      estado: '02_En_Progreso',
      updated_at: '2026-01-01T00:00:00.000Z',
      version: 1,
      sync_status: 'synced'
    };

    const logs: HabitoLogRecord[] = [
      {
        id: 'log-1',
        user_id: 'user-01',
        habito_id: 'hab-1',
        fecha_registro: '2026-01-20',
        completado: true,
        valor_cuantitativo_sumado: 15,
        updated_at: '2026-01-20T00:00:00.000Z',
        sync_status: 'synced'
      }
    ];

    const hitoVencido: HitoPlanRecord = {
      id: 'hito-v1',
      user_id: 'user-01',
      meta_id: meta.id,
      codigo_legado: 'HIT-PLN-001',
      titulo_hito: 'Hito vencido',
      fecha_objetivo: '2026-01-10',
      completado: false,
      peso_relativo: 50,
      orden_secuencia: 1,
      updated_at: '2026-01-01T00:00:00.000Z',
      version: 1,
      sync_status: 'synced'
    };

    const proyeccionCritica = calcularProyeccionMeta(meta, logs, [], '2026-01-25');
    const proyeccionConHitoVencido = calcularProyeccionMeta(meta, logs, [hitoVencido], '2026-01-25');

    const emojiRegex = /\p{Extended_Pictographic}/u;
    expect(proyeccionCritica.estadoSalud).toBe('CRITICO');
    expect(emojiRegex.test(proyeccionCritica.mensajeBadge)).toBe(false);
    expect(proyeccionConHitoVencido.estadoSalud).toBe('CRITICO');
    expect(emojiRegex.test(proyeccionConHitoVencido.mensajeBadge)).toBe(false);
  });
});
