import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  HabitoMetaVinculo,
  HitoPlanRecord,
  MetaPlanRecord,
  TipoEntidadVinculable,
  VinculoEntidad
} from '../../types';

interface MockStores {
  metas_planes: Map<string, MetaPlanRecord>;
  planes_accion_hitos: Map<string, HitoPlanRecord>;
  habitos_metas_vinculos: Map<string, HabitoMetaVinculo>;
}

const mockStores = vi.hoisted<MockStores>(() => ({
  metas_planes: new Map<string, MetaPlanRecord>(),
  planes_accion_hitos: new Map<string, HitoPlanRecord>(),
  habitos_metas_vinculos: new Map<string, HabitoMetaVinculo>()
}));

const registrarTombstoneMock = vi.hoisted(() => vi.fn(async () => {}));
const syncPendingRecordsMock = vi.hoisted(() => vi.fn(async () => {}));

function crearTablaMock<T extends { id: string }>(mapa: Map<string, T>) {
  return {
    get: async (id: string): Promise<T | undefined> => mapa.get(id),
    toArray: async (): Promise<T[]> => Array.from(mapa.values()),
    put: async (item: T): Promise<string> => {
      mapa.set(item.id, { ...item });
      return item.id;
    },
    bulkPut: async (items: T[]): Promise<void> => {
      for (const item of items) mapa.set(item.id, { ...item });
    },
    delete: async (id: string): Promise<void> => {
      mapa.delete(id);
    },
    where: (campo: keyof T) => ({
      equals: (valor: unknown) => ({
        toArray: async (): Promise<T[]> =>
          Array.from(mapa.values()).filter((item) => item[campo] === valor),
        delete: async (): Promise<number> => {
          let count = 0;
          for (const [k, v] of Array.from(mapa.entries())) {
            if (v[campo] === valor) {
              mapa.delete(k);
              count++;
            }
          }
          return count;
        }
      })
    })
  };
}

vi.mock('../../db/db', () => ({
  db: {
    metas_planes: crearTablaMock<MetaPlanRecord>(mockStores.metas_planes),
    planes_accion_hitos: crearTablaMock<HitoPlanRecord>(mockStores.planes_accion_hitos),
    habitos_metas_vinculos: crearTablaMock<HabitoMetaVinculo>(mockStores.habitos_metas_vinculos),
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

import { guardarMetaPlanLocal } from '../metasService';
import { sanitizarMetaPlanPayload } from '../syncPayloadSanitizer';
import { normalizeNota } from '../../utils/entityNormalizer';

describe('REQ-HABITOS-07 — Integraciones Life OS (Metas ↔ Proyectos y Notas ↔ Metas)', () => {
  const PROYECTO_UUID = '11111111-1111-4111-8111-111111111111';
  const USER_UUID = '22222222-2222-4222-8222-222222222222';

  beforeEach(() => {
    mockStores.metas_planes.clear();
    mockStores.planes_accion_hitos.clear();
    mockStores.habitos_metas_vinculos.clear();
    vi.clearAllMocks();
  });

  it('guardarMetaPlanLocal persiste proyecto_id (UUID) y sanitizarMetaPlanPayload lo preserva para Supabase', async () => {
    const metaGuardada = await guardarMetaPlanLocal({
      nombre_meta: 'Lanzar Certificación PMO',
      proyecto_id: PROYECTO_UUID,
      user_id: USER_UUID
    });

    expect(metaGuardada.proyecto_id).toBe(PROYECTO_UUID);
    expect(mockStores.metas_planes.get(metaGuardada.id)?.proyecto_id).toBe(PROYECTO_UUID);

    const payloadSupabase = sanitizarMetaPlanPayload(metaGuardada, USER_UUID);
    expect(payloadSupabase.proyecto_id).toBe(PROYECTO_UUID);
  });

  it('desvincular proyecto (proyecto_id: null) limpia el vínculo en Dexie y en el payload de Supabase', async () => {
    const creada = await guardarMetaPlanLocal({
      nombre_meta: 'Meta Vinculada',
      proyecto_id: PROYECTO_UUID,
      user_id: USER_UUID
    });
    expect(creada.proyecto_id).toBe(PROYECTO_UUID);

    const actualizada = await guardarMetaPlanLocal({
      ...creada,
      proyecto_id: null
    });

    expect(actualizada.proyecto_id).toBeNull();
    expect(mockStores.metas_planes.get(creada.id)?.proyecto_id).toBeNull();

    const payloadSupabase = sanitizarMetaPlanPayload(actualizada, USER_UUID);
    expect(payloadSupabase.proyecto_id).toBeNull();
  });

  it('TipoEntidadVinculable acepta META y normalizeNota preserva vínculos de tipo META intactos', () => {
    const tipoMeta: TipoEntidadVinculable = 'META';
    const vinculo: VinculoEntidad = {
      tipo: tipoMeta,
      codigo: 'MET-001',
      titulo: 'Leer 20 libros'
    };

    const notaNormalizada = normalizeNota({
      id: '33333333-3333-4333-8333-333333333333',
      codigo_legado: 'NOT-00010',
      titulo: 'Bitácora de lectura',
      enlaces_entidades_json: [vinculo]
    });

    expect(notaNormalizada.enlaces_entidades_json).toHaveLength(1);
    expect(notaNormalizada.enlaces_entidades_json[0].tipo).toBe('META');
    expect(notaNormalizada.enlaces_entidades_json[0].codigo).toBe('MET-001');
  });
});
