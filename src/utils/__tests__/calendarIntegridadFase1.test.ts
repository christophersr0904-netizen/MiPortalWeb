import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  normalizarPreferenciasCalendario,
  obtenerEtiquetaZonaHorariaLocal,
  CALENDARIO_PREFERENCIAS_DEFAULT
} from '../calendarConfigHelpers';
import {
  crearEventoRapidoLocal,
  toggleCompletarEventoLocal,
  reprogramarEventoLocal,
  aplicarUndoEntryLocal,
  type CalendarEventItem
} from '../../hooks/useCalendarEngine';
import { db } from '../../db/db';
import { syncManager } from '../../services/syncManager';
import * as calendarSyncService from '../../services/calendarSyncService';
import * as habitosService from '../../services/habitosService';
import type {
  ActividadPersonal,
  HabitoLogRecord,
  SubtareaPaso,
  TareaRecord
} from '../../types';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('REQ-CALENDARIO-01 (Fase 1): Integridad, Preferencias, DoD, Recurrencias y Undo', () => {
  it('1. normalizarPreferenciasCalendario acota capacidad 1..18 y valida monedas; obtenerEtiquetaZonaHorariaLocal calcula offsets reales', () => {
    expect(normalizarPreferenciasCalendario(undefined)).toEqual(CALENDARIO_PREFERENCIAS_DEFAULT);
    expect(
      normalizarPreferenciasCalendario({ capacidadDiariaHoras: 0, monedaPredeterminada: 'usd' })
    ).toEqual({
      capacidadDiariaHoras: 1,
      monedaPredeterminada: 'USD'
    });
    expect(
      normalizarPreferenciasCalendario({ capacidadDiariaHoras: 30, monedaPredeterminada: 'EUR' })
    ).toEqual({
      capacidadDiariaHoras: 18,
      monedaPredeterminada: 'EUR'
    });
    expect(
      normalizarPreferenciasCalendario({ capacidadDiariaHoras: 'abc', monedaPredeterminada: 'JPY' })
    ).toEqual({
      capacidadDiariaHoras: 8,
      monedaPredeterminada: 'PEN'
    });

    const mkDateWithOffset = (offsetMin: number): Date =>
      ({ getTimezoneOffset: () => offsetMin } as unknown as Date);

    expect(obtenerEtiquetaZonaHorariaLocal(mkDateWithOffset(300))).toBe('GMT-5');
    expect(obtenerEtiquetaZonaHorariaLocal(mkDateWithOffset(-120))).toBe('GMT+2');
    expect(obtenerEtiquetaZonaHorariaLocal(mkDateWithOffset(-330))).toBe('GMT+5:30');
    expect(obtenerEtiquetaZonaHorariaLocal(mkDateWithOffset(0))).toBe('UTC');
  });

  it('2. crearEventoRapidoLocal calcula tipo_cambio y monto_pen reales para USD, EUR y PEN', async () => {
    const gastoPutSpy = vi.spyOn(db.gastos, 'put').mockResolvedValue('gas-multi-1');
    const gastoToArrSpy = vi.spyOn(db.gastos, 'toArray').mockResolvedValue([]);
    const ingPutSpy = vi.spyOn(db.ingresos, 'put').mockResolvedValue('ing-multi-1');
    const ingToArrSpy = vi.spyOn(db.ingresos, 'toArray').mockResolvedValue([]);
    vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);
    vi.spyOn(calendarSyncService, 'sincronizarGastoCalendar').mockResolvedValue({
      success: true,
      mode: 'API_V3',
      eventId: 'gcal-gas-multi'
    });
    vi.spyOn(calendarSyncService, 'sincronizarIngresoCalendar').mockResolvedValue({
      success: true,
      mode: 'API_V3',
      eventId: 'gcal-ing-multi'
    });

    // Gasto en USD (100 * 3.75 = 375 PEN)
    const resUsd = await crearEventoRapidoLocal({
      tipo: 'gasto',
      titulo: 'Suscripción Cloud',
      fecha: '2026-12-15',
      horaInicio: '10:00',
      monto: 100,
      moneda: 'USD'
    });
    expect(resUsd.ok).toBe(true);
    expect(resUsd.createdId).toBeTruthy();
    expect(gastoPutSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        moneda_original: 'USD',
        monto_original: 100,
        tipo_cambio: 3.75,
        monto_pen: 375
      })
    );

    // Ingreso en EUR heredando monedaPredeterminada = 'EUR' (50 * 4.1 = 205 PEN)
    const resEur = await crearEventoRapidoLocal(
      {
        tipo: 'ingreso',
        titulo: 'Consultoría Europa',
        fecha: '2026-12-16',
        horaInicio: '15:00',
        monto: 50
      },
      'EUR'
    );
    expect(resEur.ok).toBe(true);
    expect(resEur.createdId).toBeTruthy();
    expect(ingPutSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        moneda_original: 'EUR',
        monto_original: 50,
        tipo_cambio: 4.1,
        monto_pen: 205
      })
    );

    expect(gastoToArrSpy).toHaveBeenCalled();
    expect(ingToArrSpy).toHaveBeenCalled();
  });

  it('3. toggleCompletarEventoLocal bloquea por DoD con subtareas pendientes y permite completar con forzarDoD: true', async () => {
    const tarea: TareaRecord = {
      id: 'tar-dod-1',
      user_id: 'u1',
      codigo_legado: 'TAR-901',
      nombre_tarea_actividad: 'Desplegar release',
      estado_tarea: '02_Por_Hacer',
      fecha_programada: '2026-12-15',
      hora_inicio: '09:00',
      horas_estimadas: 1,
      updated_at: '2026-12-13T10:00:00Z',
      sync_status: 'synced'
    };

    const subtareas: SubtareaPaso[] = [
      {
        id: 'sub-1',
        user_id: 'u1',
        codigo_legado: 'SUB-001',
        id_padre_vinculado: 'TAR-901',
        tipo_padre: 'TAREA',
        numero_paso: 1,
        descripcion_paso: 'Correr QA',
        completado: false,
        version: 1,
        updated_at: '2026-12-13T10:00:00Z',
        sync_status: 'synced'
      },
      {
        id: 'sub-2',
        user_id: 'u1',
        codigo_legado: 'SUB-002',
        id_padre_vinculado: 'TAR-901',
        tipo_padre: 'TAREA',
        numero_paso: 2,
        descripcion_paso: 'Build',
        completado: true,
        version: 1,
        updated_at: '2026-12-13T10:00:00Z',
        sync_status: 'synced'
      }
    ];

    const eventoTarea: CalendarEventItem = {
      id: 'tarea:tar-dod-1',
      sourceId: 'tar-dod-1',
      entidad: 'tarea',
      codigoLegado: 'TAR-901',
      titulo: tarea.nombre_tarea_actividad,
      fecha: '2026-12-15',
      horaInicio: '09:00',
      horaFin: '10:00',
      duracionMinutos: 60,
      allDay: false,
      completado: false,
      rawRef: { kind: 'tarea', record: tarea }
    };

    vi.spyOn(db.tareas, 'get').mockResolvedValue(tarea);
    const updateSpy = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);
    vi.spyOn(db.subtareas_pasos, 'toArray').mockResolvedValue(subtareas);
    vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);

    // Intento normal -> bloqueado por DoD sin mutar Dexie
    const resBloqueado = await toggleCompletarEventoLocal(eventoTarea);
    expect(resBloqueado).toEqual({
      ok: false,
      bloqueadoDoD: true,
      subtareasPendientes: 1,
      subtareasTotal: 2
    });
    expect(updateSpy).not.toHaveBeenCalled();

    // Intento con forzarDoD: true -> completa vía actualizarTarea
    const resForzado = await toggleCompletarEventoLocal(eventoTarea, { forzarDoD: true });
    expect(resForzado).toEqual({ ok: true });
    expect(updateSpy).toHaveBeenCalledWith(
      'tar-dod-1',
      expect.objectContaining({
        estado_tarea: '04_Completado',
        sync_status: 'pending'
      })
    );

    // Bloque informativo tarjeta_tc -> retorna noCompletable sin mutación
    const eventoTc: CalendarEventItem = {
      id: 'tc:1',
      sourceId: 'cta-1',
      entidad: 'gasto',
      codigoLegado: 'TC-001',
      titulo: 'Cierre Visa',
      fecha: '2026-12-20',
      allDay: true,
      completado: false,
      rawRef: {
        kind: 'tarjeta_tc',
        record: {
          id: 'tc:1',
          cuentaId: 'cta-1',
          codigoLegado: 'TC-001',
          nombreTarjeta: 'Visa',
          tipoEvento: 'CORTE_TC',
          fecha: '2026-12-20',
          moneda: 'PEN',
          montoEstimadoCiclo: 500,
          titulo: 'Cierre Visa'
        }
      }
    };
    const resTc = await toggleCompletarEventoLocal(eventoTc);
    expect(resTc).toEqual({ ok: false, noCompletable: true });
  });

  it('4. reprogramarEventoLocal protege series recurrentes exigiendo alcance y delegando a editarActividadConAlcance', async () => {
    const habitoRecurrente: ActividadPersonal = {
      id: 'act-rec-1',
      user_id: 'u1',
      codigo_legado: 'ACT-701',
      nombre_actividad: 'Gimnasio',
      tipo_compromiso: 'HABITUAL',
      categoria_vida: 'SALUD_DEPORTE',
      estado: '02_Por_Hacer',
      racha_actual: 5,
      fecha_programada: '2026-12-01',
      hora_inicio: '07:00',
      duracion_horas: 1,
      frecuencia_ciclo: 'DIARIA',
      agendado_calendar: 'Sí',
      version: 1,
      updated_at: '2026-12-10T07:00:00Z',
      sync_status: 'synced'
    };

    const eventoRecurrente: CalendarEventItem = {
      id: 'habito:act-rec-1:2026-12-15',
      sourceId: 'act-rec-1',
      entidad: 'habito',
      codigoLegado: 'ACT-701',
      titulo: 'Gimnasio',
      fecha: '2026-12-15',
      horaInicio: '07:00',
      horaFin: '08:00',
      duracionMinutos: 60,
      allDay: false,
      completado: false,
      rawRef: { kind: 'habito', record: habitoRecurrente }
    };

    vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(habitoRecurrente);
    const updateSpy = vi.spyOn(db.actividades_personales, 'update').mockResolvedValue(1);
    const editarAlcanceSpy = vi
      .spyOn(habitosService, 'editarActividadConAlcance')
      .mockResolvedValue({
        actividadPrincipal: habitoRecurrente,
        alcanceAplicado: 'SINGLE'
      });
    vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);

    // Sin alcance -> bloquea mutación y pide alcance
    const resSinAlcance = await reprogramarEventoLocal(eventoRecurrente, '2026-12-15', '08:30', 60);
    expect(resSinAlcance).toEqual({ ok: false, requiereAlcance: true });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(editarAlcanceSpy).not.toHaveBeenCalled();

    // Con alcance 'SINGLE' -> delega a editarActividadConAlcance preservando fecha de ocurrencia
    const resSingle = await reprogramarEventoLocal(
      eventoRecurrente,
      '2026-12-15',
      '08:30',
      60,
      'SINGLE'
    );
    expect(resSingle).toEqual({ ok: true });
    expect(editarAlcanceSpy).toHaveBeenCalledWith(
      habitoRecurrente,
      {
        fecha_programada: '2026-12-15',
        hora_inicio: '08:30',
        duracion_horas: 1
      },
      'SINGLE',
      '2026-12-15'
    );
  });

  it('5. aplicarUndoEntryLocal revierte habito_cumplimiento_logs con tombstone y deshace crearEventoRapido eliminando el registro', async () => {
    const logCreado: HabitoLogRecord = {
      id: 'log-hab-1',
      user_id: 'u1',
      habito_id: 'act-undo-1',
      fecha_registro: '2026-12-15',
      completado: true,
      updated_at: '2026-12-15T08:00:00Z',
      sync_status: 'pending'
    };

    vi.spyOn(db.actividades_personales, 'update').mockResolvedValue(1);
    vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(undefined);
    const whereLogsSpy = vi.spyOn(db.habito_cumplimiento_logs, 'where').mockReturnValue({
      equals: () => ({
        filter: () => ({
          toArray: async () => [logCreado]
        })
      })
    } as unknown as ReturnType<typeof db.habito_cumplimiento_logs.where>);
    const logDeleteSpy = vi.spyOn(db.habito_cumplimiento_logs, 'delete').mockResolvedValue(undefined);
    const tombPutSpy = vi.spyOn(db.tombstones, 'put').mockResolvedValue('tomb-1');
    const delRecPutSpy = vi.spyOn(db.sync_deletions, 'put').mockResolvedValue('del-1');
    vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    const syncPendingSpy = vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);

    const okUndoHabito = await aplicarUndoEntryLocal({
      entidad: 'habito',
      id: 'act-undo-1',
      etiqueta: 'Estado de ACT-001',
      snapshot: {
        fecha_programada: '2026-12-01',
        hora_inicio: '07:00',
        duracion_horas: 1,
        estado: '02_Por_Hacer',
        racha_actual: 2,
        fechaOcurrencia: '2026-12-15',
        logPrevio: null
      }
    });
    expect(okUndoHabito).toBe(true);
    expect(whereLogsSpy).toHaveBeenCalledWith('habito_id');
    expect(logDeleteSpy).toHaveBeenCalledWith('log-hab-1');
    expect(tombPutSpy).toHaveBeenCalled();

    // Deshacer creación rápida de tarea -> elimina de db.tareas + registra tombstone + syncPendingRecords
    vi.spyOn(db.tareas, 'get').mockResolvedValue(undefined);
    const tareaDeleteSpy = vi.spyOn(db.tareas, 'delete').mockResolvedValue(undefined);

    const okUndoCrear = await aplicarUndoEntryLocal({
      accion: 'crear',
      entidad: 'tarea',
      id: 'tar-creada-1',
      etiqueta: 'Creación de tarea TAR-500'
    });
    expect(okUndoCrear).toBe(true);
    expect(tareaDeleteSpy).toHaveBeenCalledWith('tar-creada-1');
    expect(delRecPutSpy).toHaveBeenCalled();
    expect(syncPendingSpy).toHaveBeenCalled();
  });
});
