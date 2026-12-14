import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { IdeaRecord, NotaRecord } from '../../types';

const memoryNotas = new Map<string, NotaRecord>();
const memoryIdeas = new Map<string, IdeaRecord>();

vi.mock('../../db/db', () => ({
  db: {
    notas: {
      toArray: vi.fn(async () => Array.from(memoryNotas.values())),
      count: vi.fn(async () => memoryNotas.size),
      add: vi.fn(async (item: NotaRecord) => {
        memoryNotas.set(item.id, item);
        return item.id;
      }),
      put: vi.fn(async (item: NotaRecord) => {
        memoryNotas.set(item.id, item);
        return item.id;
      }),
      get: vi.fn(async (id: string) => memoryNotas.get(id)),
      update: vi.fn(async (id: string, changes: Partial<NotaRecord>) => {
        const existing = memoryNotas.get(id);
        if (existing) {
          memoryNotas.set(id, { ...existing, ...changes });
          return 1;
        }
        return 0;
      }),
      delete: vi.fn(async (id: string) => {
        memoryNotas.delete(id);
      }),
      clear: vi.fn(async () => {
        memoryNotas.clear();
      })
    },
    ideas: {
      toArray: vi.fn(async () => Array.from(memoryIdeas.values())),
      put: vi.fn(async (item: IdeaRecord) => {
        memoryIdeas.set(item.id, item);
        return item.id;
      }),
      get: vi.fn(async (id: string) => memoryIdeas.get(id)),
      update: vi.fn(async (id: string, changes: Partial<IdeaRecord>) => {
        const existing = memoryIdeas.get(id);
        if (existing) {
          memoryIdeas.set(id, { ...existing, ...changes });
          return 1;
        }
        return 0;
      }),
      clear: vi.fn(async () => {
        memoryIdeas.clear();
      })
    }
  }
}));

import { db } from '../../db/db';
import { crearNota } from '../notasService';
import { crearNotaConVinculo } from '../../hooks/useNotasVinculadas';
import { marcarIdeaConvertida } from '../../utils/ideasConversionHelpers';
import { syncManager } from '../syncManager';

describe('REQ-NOTAS-01: Integridad de Notas e Ideas (Fase 1)', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);
    memoryNotas.clear();
    memoryIdeas.clear();
  });

  it('notasService.crearNota con block_nombre undefined persiste cadena vacía "" y no "Inbox"', async () => {
    const nota = await crearNota({
      titulo: 'Nota suelta sin cuaderno',
      contenido_markdown: 'Contenido de prueba',
      block_nombre: undefined
    });

    expect(nota.block_nombre).toBe('');
    expect(nota.block_nombre).not.toBe('Inbox');

    const enDb = await db.notas.get(nota.id);
    expect(enDb).toBeDefined();
    expect(enDb?.block_nombre).toBe('');
  });

  it('crearNotaConVinculo genera correlativo NOT-00001 (5 dígitos) y evita colisiones tras borrados', async () => {
    const primera = await crearNotaConVinculo(
      { titulo: 'Primera nota vinculada' },
      { tipo: 'PROYECTO', codigo: 'PRO-001', titulo: 'Proyecto Alpha' }
    );
    expect(primera.codigo_legado).toBe('NOT-00001');

    const segunda = await crearNotaConVinculo(
      { titulo: 'Segunda nota vinculada' },
      { tipo: 'PROYECTO', codigo: 'PRO-001', titulo: 'Proyecto Alpha' }
    );
    expect(segunda.codigo_legado).toBe('NOT-00002');

    // Simular borrado de NOT-00001: count() vuelve a 1, pero el correlativo seguro debe saltar a NOT-00003
    await db.notas.delete(primera.id);
    expect(await db.notas.count()).toBe(1);

    const tercera = await crearNotaConVinculo(
      { titulo: 'Tercera nota tras borrado' },
      { tipo: 'TAREA', codigo: 'TAR-010', titulo: 'Tarea Beta' }
    );
    expect(tercera.codigo_legado).toBe('NOT-00003');
  });

  it('marcarIdeaConvertida actualiza estado CONVERTIDA, entidad_convertida, id_entidad_destino y sync_status pending', async () => {
    const syncSpy = vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);
    const ideaId = 'idea-test-001';
    const ahora = new Date().toISOString();

    await db.ideas.put({
      id: ideaId,
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'IDE-001',
      enunciado_idea: 'Idea pendiente de convertir',
      tipo_captura: 'TEXTO',
      estado: 'CAPTURA',
      fecha_captura: ahora,
      updated_at: ahora,
      sync_status: 'synced'
    });

    await marcarIdeaConvertida(ideaId, 'PROYECTO', 'PRO-042');

    const actualizada = await db.ideas.get(ideaId);
    expect(actualizada).toBeDefined();
    expect(actualizada?.estado).toBe('CONVERTIDA');
    expect(actualizada?.entidad_convertida).toBe('Proyecto');
    expect(actualizada?.id_entidad_destino).toBe('PRO-042');
    expect(actualizada?.sync_status).toBe('pending');
    expect(syncSpy).toHaveBeenCalledTimes(1);
  });
});
