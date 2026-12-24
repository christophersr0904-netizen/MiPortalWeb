/**
 * ============================================================================
 * ARCHIVO: src/services/__tests__/tareasService.test.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYNC-44-EXEC
 * DESCRIPCIÓN: Pruebas unitarias de tareasService (crear, actualizar, eliminar,
 *              Google Calendar polimórfico y push inmediato).
 * ============================================================================
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ActividadPersonal, IdeaRecord, SubtareaPaso, TareaRecord } from '../../types';
import {
  sanitizarTareaPayload,
  sanitizarTareaInbound,
  sanitizarSubtareaPayload
} from '../syncPayloadSanitizer';

const memoryTareas = new Map<string, TareaRecord>();
const memoryActividades = new Map<string, ActividadPersonal>();
const memoryIdeas = new Map<string, IdeaRecord>();
const memoryGastos = new Map<string, { id: string; tipo_origen?: string; id_origen_vinculado?: string; id_tarea?: string; sync_status?: string; updated_at?: string }>();
const memoryTombstones: Array<Record<string, unknown>> = [];

vi.mock('../../db/db', () => ({
  db: {
    tareas: {
      toArray: vi.fn(async () => Array.from(memoryTareas.values())),
      add: vi.fn(async (item: TareaRecord) => {
        memoryTareas.set(item.id, item);
        return item.id;
      }),
      put: vi.fn(async (item: TareaRecord) => {
        memoryTareas.set(item.id, item);
        return item.id;
      }),
      get: vi.fn(async (id: string) => memoryTareas.get(id)),
      update: vi.fn(async (id: string, changes: Partial<TareaRecord>) => {
        const existing = memoryTareas.get(id);
        if (existing) {
          const updated = { ...existing, ...changes };
          memoryTareas.set(id, updated);
        }
        return 1;
      }),
      delete: vi.fn(async (id: string) => {
        memoryTareas.delete(id);
      })
    },
    actividades_personales: {
      toArray: vi.fn(async () => Array.from(memoryActividades.values())),
      add: vi.fn(async (item: ActividadPersonal) => {
        memoryActividades.set(item.id, item);
        return item.id;
      }),
      get: vi.fn(async (id: string) => memoryActividades.get(id))
    },
    ideas: {
      toArray: vi.fn(async () => Array.from(memoryIdeas.values())),
      add: vi.fn(async (item: IdeaRecord) => {
        memoryIdeas.set(item.id, item);
        return item.id;
      }),
      get: vi.fn(async (id: string) => memoryIdeas.get(id))
    },
    subtareas_pasos: {
      add: vi.fn(async () => 'sub_1'),
      put: vi.fn(async () => 'sub_1'),
      count: vi.fn(async () => 0),
      where: vi.fn(() => ({
        equals: vi.fn(() => ({
          toArray: vi.fn(async () => []),
          delete: vi.fn(async () => 0)
        })),
        anyOf: vi.fn(() => ({
          toArray: vi.fn(async () => []),
          delete: vi.fn(async () => 0)
        }))
      }))
    },
    gastos: {
      where: vi.fn(() => ({
        equals: vi.fn((val: string) => ({
          toArray: vi.fn(async () => Array.from(memoryGastos.values()).filter((g) => g.id_origen_vinculado === val))
        })),
        anyOf: vi.fn((vals: string[]) => ({
          toArray: vi.fn(async () => Array.from(memoryGastos.values()).filter((g) => g.id_origen_vinculado && vals.includes(g.id_origen_vinculado)))
        }))
      })),
      update: vi.fn(async (id: string, changes: Record<string, unknown>) => {
        const existing = memoryGastos.get(id);
        if (existing) {
          memoryGastos.set(id, { ...existing, ...changes });
        }
        return 1;
      })
    },
    tombstones: {
      put: vi.fn(async (t: Record<string, unknown>) => {
        memoryTombstones.push(t);
        return String(t.id ?? '');
      })
    },
    isOpen: vi.fn().mockReturnValue(true)
  },
  registrarTombstone: vi.fn(async (tabla: string, id: string) => {
    memoryTombstones.push({
      id,
      tabla,
      tabla_afectada: tabla,
      sync_status: 'pending'
    });
  })
}));

vi.mock('../syncManager', () => ({
  syncManager: {
    syncPendingRecords: vi.fn(() => Promise.resolve({ totalProcesados: 1, exitosos: 1, fallidos: 0, errores: [] })),
    guardarSnapshotEnPuenteLocal: vi.fn(() => Promise.resolve(true))
  }
}));

import {
  crearTarea,
  actualizarTarea,
  eliminarTarea,
  convertirTareaAHabito,
  convertirTareaAIdea
} from '../tareasService';
import { syncManager } from '../syncManager';
import * as calendarSyncService from '../calendarSyncService';

describe('tareasService Omni-Sincronización y Calendar Polimórfico [REQ-SYNC-44-EXEC]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memoryTareas.clear();
    memoryActividades.clear();
    memoryIdeas.clear();
    memoryGastos.clear();
    memoryTombstones.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. crearTarea: persiste con sync_status: pending, genera TAR-XXX y dispara syncPendingRecords()', async () => {
    const sincronizarCalendarSpy = vi.spyOn(calendarSyncService, 'sincronizarTareaCalendar').mockResolvedValue({
      success: true,
      eventId: 'gcal-test-tar-1'
    });

    const res = await crearTarea({
      nombre_tarea_actividad: 'Test Implementar WBS Selector',
      proyecto_codigo: 'PRO-001',
      hito_codigo: 'HIT-001',
      estado_tarea: '02_Por_Hacer',
      prioridad_eisenhower: 'DO_FIRST',
      fecha_programada: '2026-11-15',
      horas_estimadas: 2,
      agendado_calendar: 'Sí'
    });

    expect(res).toBeDefined();
    expect(res.tarea).toBeDefined();
    const { tarea } = res;
    expect(tarea.id).toBeDefined();
    expect(tarea.codigo_legado).toMatch(/^TAR-\d{3,}$/);
    expect(tarea.nombre_tarea_actividad).toBe('Test Implementar WBS Selector');
    expect(tarea.sync_status).toBe('pending');

    // Verificar persistencia en memoria/Dexie
    expect(memoryTareas.has(tarea.id)).toBe(true);
    expect(memoryTareas.get(tarea.id)?.codigo_legado).toBe(tarea.codigo_legado);

    // Verificar llamada a calendarSyncService
    expect(sincronizarCalendarSpy).toHaveBeenCalledTimes(1);
    expect(sincronizarCalendarSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre_tarea_actividad: 'Test Implementar WBS Selector',
        proyecto_codigo: 'PRO-001'
      }),
      'UPSERT'
    );

    // Verificar disparo inmediato de sincronización Cloud y Puente Local
    expect(syncManager.syncPendingRecords).toHaveBeenCalled();
  });

  it('2. actualizarTarea: muta campos, actualiza updated_at, setea pending y dispara syncPendingRecords()', async () => {
    const { tarea: tareaInicial } = await crearTarea({
      nombre_tarea_actividad: 'Tarea Para Actualizar',
      proyecto_codigo: 'PRO-001',
      estado_tarea: '01_Backlog'
    });

    const sincronizarUpdateSpy = vi.spyOn(calendarSyncService, 'sincronizarTareaCalendar').mockResolvedValue({
      success: true,
      eventId: 'gcal-test-tar-updated'
    });

    const resActualizado = await actualizarTarea(tareaInicial.id, {
      estado_tarea: '03_En_Proceso',
      horas_reales: 1.5,
      agendado_calendar: 'Sí'
    });

    const { tarea: tareaActualizada } = resActualizado;
    expect(tareaActualizada.estado_tarea).toBe('03_En_Proceso');
    expect(tareaActualizada.horas_reales).toBe(1.5);
    expect(tareaActualizada.sync_status).toBe('pending');

    const enMemoria = memoryTareas.get(tareaInicial.id);
    expect(enMemoria?.estado_tarea).toBe('03_En_Proceso');
    expect(enMemoria?.horas_reales).toBe(1.5);

    expect(sincronizarUpdateSpy).toHaveBeenCalledTimes(1);
    expect(syncManager.syncPendingRecords).toHaveBeenCalled();
  });

  it('3. eliminarTarea: crea tombstone, remueve de Dexie, sincroniza eliminación en Calendar y dispara syncPendingRecords()', async () => {
    const { tarea: tareaInicial } = await crearTarea({
      nombre_tarea_actividad: 'Tarea Para Eliminar',
      proyecto_codigo: 'PRO-001',
      agendado_calendar: 'Sí'
    });

    const sincronizarDeleteSpy = vi.spyOn(calendarSyncService, 'sincronizarTareaCalendar').mockResolvedValue({
      success: true
    });

    const res = await eliminarTarea(tareaInicial.id, tareaInicial.codigo_legado);
    expect(res.success).toBe(true);

    expect(memoryTareas.has(tareaInicial.id)).toBe(false);

    const miTombstone = memoryTombstones.find((t) => t.id === tareaInicial.id);
    expect(miTombstone).toBeDefined();
    expect(miTombstone?.sync_status).toBe('pending');
    expect(miTombstone?.tabla_afectada).toBe('tareas');

    expect(sincronizarDeleteSpy).toHaveBeenCalledTimes(1);
    expect(sincronizarDeleteSpy).toHaveBeenCalledWith(
      expect.objectContaining({ id: tareaInicial.id, codigo_legado: tareaInicial.codigo_legado }),
      'DELETE'
    );
    expect(syncManager.syncPendingRecords).toHaveBeenCalled();
  });

  it('4. REQ-FIX-CALENDARIO-GCAL-02: completar tarea (solo cambio de estado_tarea) NO dispara UPSERT ni DELETE en Google Calendar', async () => {
    const { tarea: tareaInicial } = await crearTarea({
      nombre_tarea_actividad: 'Tarea Agendada',
      proyecto_codigo: 'PRO-001',
      estado_tarea: '02_Por_Hacer',
      agendado_calendar: 'Sí'
    });

    const sincronizarSpy = vi.spyOn(calendarSyncService, 'sincronizarTareaCalendar').mockResolvedValue({
      success: true
    });

    const { tarea: tareaCompletada } = await actualizarTarea(tareaInicial.id, {
      estado_tarea: '04_Completado',
      updated_at: new Date().toISOString()
    });

    expect(tareaCompletada.estado_tarea).toBe('04_Completado');
    expect(tareaCompletada.fecha_completado).toBeDefined();
    expect(sincronizarSpy).not.toHaveBeenCalled();
  });

  it('5. REQ-KANBAN-02: eliminarTarea desvincula gastos con tipo_origen TAREA_PROYECTO limpiando id_origen_vinculado e id_tarea', async () => {
    const { tarea } = await crearTarea({
      nombre_tarea_actividad: 'Tarea con gasto vinculado',
      proyecto_codigo: 'PRO-001',
      agendado_calendar: 'No'
    });

    memoryGastos.set('gas-uuid-1', {
      id: 'gas-uuid-1',
      tipo_origen: 'TAREA_PROYECTO',
      id_origen_vinculado: tarea.codigo_legado,
      id_tarea: tarea.codigo_legado,
      sync_status: 'synced'
    });

    await eliminarTarea(tarea.id, tarea.codigo_legado);

    const gastoActualizado = memoryGastos.get('gas-uuid-1');
    expect(gastoActualizado).toBeDefined();
    expect(gastoActualizado?.id_origen_vinculado).toBeUndefined();
    expect(gastoActualizado?.id_tarea).toBeUndefined();
    expect(gastoActualizado?.tipo_origen).toBeUndefined();
    expect(gastoActualizado?.sync_status).toBe('pending');
  });

  it('6. REQ-KANBAN-09: convertirTareaAHabito crea ACT-XXX pending, archiva tarea origen sin tombstone y limpia evento GCal si existía', async () => {
    const { tarea } = await crearTarea({
      nombre_tarea_actividad: 'Meditar 20 minutos',
      proyecto_codigo: 'PRO-001',
      estado_tarea: '01_Backlog',
      fecha_programada: '2026-12-11',
      hora_inicio: '07:00',
      horas_estimadas: 0.5,
      notas_impedimentos: 'Respiración guiada',
      agendado_calendar: 'No'
    });
    memoryTareas.set(tarea.id, { ...tarea, id_evento_calendar: 'gcal-ev-123' });

    const deleteCalSpy = vi
      .spyOn(calendarSyncService, 'sincronizarTareaCalendar')
      .mockResolvedValue({ success: true });

    const { actividadId, codigoLegado } = await convertirTareaAHabito(tarea.id);

    expect(codigoLegado).toMatch(/^ACT-\d{3,}$/);
    const actCreada = memoryActividades.get(actividadId);
    expect(actCreada).toBeDefined();
    expect(actCreada?.nombre_actividad).toBe('Meditar 20 minutos');
    expect(actCreada?.tipo_compromiso).toBe('HABITUAL');
    expect(actCreada?.estado).toBe('01_Backlog');
    expect(actCreada?.racha_actual).toBe(0);
    expect(actCreada?.agendado_calendar).toBe('No');
    expect(actCreada?.notas_checklist).toBe('Respiración guiada');
    expect(actCreada?.sync_status).toBe('pending');

    const tareaArchivada = memoryTareas.get(tarea.id);
    expect(tareaArchivada?.estado_tarea).toBe('05_Archivado');
    expect(tareaArchivada?.archivado).toBe(true);
    expect(tareaArchivada?.agendado_calendar).toBe('No');
    expect(tareaArchivada?.id_evento_calendar).toBe('');
    expect(tareaArchivada?.sync_status).toBe('pending');
    expect(memoryTombstones).toHaveLength(0);
    expect(deleteCalSpy).toHaveBeenCalledWith(expect.objectContaining({ id: tarea.id }), 'DELETE');
    expect(syncManager.syncPendingRecords).toHaveBeenCalled();
  });

  it('7. REQ-KANBAN-09: convertirTareaAIdea crea IDE-YYMMDD-XXXX pending en Inbox y archiva tarea origen sin tombstone', async () => {
    const { tarea } = await crearTarea({
      nombre_tarea_actividad: 'Explorar integración Notion',
      proyecto_codigo: 'PRO-002',
      estado_tarea: '02_Por_Hacer',
      notas_impedimentos: 'Evaluar API webhooks',
      agendado_calendar: 'No'
    });

    const { ideaId, codigoLegado } = await convertirTareaAIdea(tarea.id);

    expect(codigoLegado).toMatch(/^IDE-\d{6}-[A-Z0-9]{4}$/);
    const ideaCreada = memoryIdeas.get(ideaId);
    expect(ideaCreada).toBeDefined();
    expect(ideaCreada?.enunciado_idea).toBe('Explorar integración Notion');
    expect(ideaCreada?.detalle_contexto).toContain('Evaluar API webhooks');
    expect(ideaCreada?.detalle_contexto).toContain(`[Devuelta desde ${tarea.codigo_legado}]`);
    expect(ideaCreada?.tipo_captura).toBe('TEXTO');
    expect(ideaCreada?.estado).toBe('CAPTURA');
    expect(ideaCreada?.sync_status).toBe('pending');

    const tareaArchivada = memoryTareas.get(tarea.id);
    expect(tareaArchivada?.estado_tarea).toBe('05_Archivado');
    expect(tareaArchivada?.archivado).toBe(true);
    expect(tareaArchivada?.sync_status).toBe('pending');
    expect(memoryTombstones).toHaveLength(0);
    expect(syncManager.syncPendingRecords).toHaveBeenCalled();
  });

  it('8. REQ-KANBAN-14: sanitizarTareaPayload y sanitizarSubtareaPayload priorizan userId autenticado sobre DEFAULT_USER_ID', () => {
    const authUserId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
    const tareaRaw: TareaRecord = {
      id: '11111111-2222-4333-8444-555555555555',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'TAR-099',
      proyecto_codigo: '',
      nombre_tarea_actividad: 'Prueba RLS',
      estado_tarea: '02_Por_Hacer',
      prioridad_eisenhower: '02_P2_Media',
      horas_estimadas: 0,
      horas_reales: Number.POSITIVE_INFINITY,
      costo_real_pen: -50,
      updated_at: '2026-12-24T00:00:00.000Z',
      sync_status: 'pending'
    };

    const payloadTarea = sanitizarTareaPayload(tareaRaw, new Map(), new Map(), authUserId);
    expect(payloadTarea.user_id).toBe(authUserId);
    expect(payloadTarea.horas_estimadas).toBe(0);
    expect(payloadTarea.horas_reales).toBe(0);
    expect(payloadTarea.costo_real_pen).toBe(0);

    const subtareaRaw: SubtareaPaso = {
      id: '22222222-3333-4444-8555-666666666666',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'SUB-099',
      id_padre_vinculado: 'TAR-099',
      tipo_padre: 'TAREA',
      numero_paso: Number.NaN,
      descripcion_paso: 'Paso RLS',
      completado: false,
      version: 1,
      updated_at: '2026-12-24T00:00:00.000Z',
      sync_status: 'pending'
    };

    const payloadSub = sanitizarSubtareaPayload(subtareaRaw, new Map(), new Map(), authUserId);
    expect(payloadSub.user_id).toBe(authUserId);
    expect(payloadSub.numero_paso).toBe(1);
  });

  it('9. REQ-KANBAN-14: sanitizarTareaInbound, crearTarea y actualizarTarea neutralizan NaN, Infinity y negativos', async () => {
    const inbound = sanitizarTareaInbound({
      id: '33333333-4444-4555-8666-777777777777',
      codigo_legado: 'TAR-100',
      nombre_tarea_actividad: 'Inbound corrupto',
      estado_tarea: '02_Por_Hacer',
      horas_estimadas: 'no-es-numero',
      horas_reales: Number.POSITIVE_INFINITY,
      costo_real_pen: -999,
      version: 'invalida'
    });
    expect(Number.isFinite(inbound.horas_estimadas)).toBe(true);
    expect(inbound.horas_estimadas).toBe(1);
    expect(inbound.horas_reales).toBe(0);
    expect(inbound.costo_real_pen).toBe(0);
    expect((inbound as TareaRecord & { version?: number }).version).toBe(1);

    const { tarea } = await crearTarea({
      nombre_tarea_actividad: 'Tarea con cero horas y valores extremos',
      horas_estimadas: 0,
      horas_reales: Number.POSITIVE_INFINITY,
      costo_real_pen: -120,
      agendado_calendar: 'No'
    });
    expect(tarea.horas_estimadas).toBe(0);
    expect(tarea.horas_reales).toBe(0);
    expect(tarea.costo_real_pen).toBe(0);

    const { tarea: actualizada } = await actualizarTarea(
      tarea.id,
      {
        horas_estimadas: Number.NaN,
        horas_reales: 999999,
        costo_real_pen: Number.POSITIVE_INFINITY
      },
      { omitirSyncCalendar: true }
    );
    expect(actualizada.horas_estimadas).toBe(0);
    expect(actualizada.horas_reales).toBe(10000);
    expect(actualizada.costo_real_pen).toBe(0);
  });

  it('10. REQ-KANBAN-14: archivar una tarea vía actualizarTarea marca 05_Archivado sin escribir tombstones', async () => {
    const { tarea } = await crearTarea({
      nombre_tarea_actividad: 'Tarea a archivar sin borrar en nube',
      estado_tarea: '03_En_Proceso',
      agendado_calendar: 'No'
    });

    await actualizarTarea(
      tarea.id,
      { estado_tarea: '05_Archivado', archivado: true },
      { omitirSyncCalendar: true }
    );

    const guardada = memoryTareas.get(tarea.id);
    expect(guardada?.estado_tarea).toBe('05_Archivado');
    expect(guardada?.archivado).toBe(true);
    expect(guardada?.sync_status).toBe('pending');
    expect(memoryTombstones).toHaveLength(0);
  });
});
