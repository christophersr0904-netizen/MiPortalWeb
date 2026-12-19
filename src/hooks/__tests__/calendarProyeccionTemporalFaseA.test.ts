import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  construirMapasLogsCumplimiento,
  evaluarProyeccionActividadEnCalendario,
  toggleCompletarEventoLocal,
  type CalendarEventItem
} from '../useCalendarEngine';
import { completarActividadPersonalLocal } from '../../services/habitosService';
import { crearTarea } from '../../services/tareasService';
import { crearGastoDetallado } from '../../services/gastosService';
import { db } from '../../db/db';
import type { ActividadPersonal, HabitoLogRecord } from '../../types';

function crearHabitoSemanalMock(overrides: Partial<ActividadPersonal> = {}): ActividadPersonal {
  return {
    id: 'hab-fase-a-1',
    user_id: '00000000-0000-0000-0000-000000000001',
    codigo_legado: 'ACT-101',
    nombre_actividad: 'Revisión semanal PMO',
    tipo_compromiso: 'HABITUAL',
    categoria_vida: 'DESARROLLO_ESTUDIO',
    estado: '02_Por_Hacer',
    racha_actual: 2,
    fecha_programada: '2026-12-10', // Jueves
    hora_inicio: '10:00',
    duracion_horas: 1,
    agendado_calendar: 'No',
    frecuencia_ciclo: 'SEMANAL',
    regla_repeticion: 'DIAS:J',
    historial_fechas: [],
    created_at: '2026-12-01T12:00:00.000Z',
    updated_at: '2026-12-01T12:00:00.000Z',
    version: 1,
    sync_status: 'synced',
    ...overrides
  };
}

describe('REQ-CALENDARIO-08 (Fase A): Integridad de Proyección Temporal y Cero Desapariciones', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('1. Hábito programado en D (2026-12-10) completado en D+1 (mora 2026-12-11): permanece visible y completado en D y NO aparece en D+1', () => {
    const habitoPostMora = crearHabitoSemanalMock({
      // Avanzó al siguiente jueves 2026-12-17 tras completarse en mora
      fecha_programada: '2026-12-17',
      ultima_fecha_completado: '2026-12-11',
      historial_fechas: ['2026-12-10']
    });

    const logMora: HabitoLogRecord = {
      id: 'log-mora-1',
      user_id: habitoPostMora.user_id,
      habito_id: habitoPostMora.id,
      fecha_registro: '2026-12-11',
      hora_registro: '18:30',
      completado: true,
      fecha_programada_original: '2026-12-10',
      dias_desfase: 1,
      duracion_estimada_horas: 1,
      duracion_real_horas: 1,
      created_at: '2026-12-11T23:30:00.000Z',
      updated_at: '2026-12-11T23:30:00.000Z',
      sync_status: 'pending'
    };

    const { mapaLogsCumplimiento, fechasEjecucionDesfasadas } = construirMapasLogsCumplimiento([logMora]);
    const historialSet = new Set(habitoPostMora.historial_fechas || []);

    // En D (2026-12-10): debe permanecer visible y marcado completado
    const enD = evaluarProyeccionActividadEnCalendario(
      habitoPostMora,
      '2026-12-10',
      mapaLogsCumplimiento,
      historialSet,
      '2026-12-11',
      fechasEjecucionDesfasadas
    );
    expect(enD).toEqual({ visible: true, completadoEnFecha: true });

    // En D+1 (2026-12-11): NO debe aparecer como bloque programado aunque ultima_fecha_completado y fecha_registro sean D+1
    const enDPlus1 = evaluarProyeccionActividadEnCalendario(
      habitoPostMora,
      '2026-12-11',
      mapaLogsCumplimiento,
      historialSet,
      '2026-12-11',
      fechasEjecucionDesfasadas
    );
    expect(enDPlus1).toEqual({ visible: false, completadoEnFecha: false });

    // En el siguiente ciclo (2026-12-17): visible como pendiente
    const enSiguiente = evaluarProyeccionActividadEnCalendario(
      habitoPostMora,
      '2026-12-17',
      mapaLogsCumplimiento,
      historialSet,
      '2026-12-11',
      fechasEjecucionDesfasadas
    );
    expect(enSiguiente).toEqual({ visible: true, completadoEnFecha: false });
  });

  it('2. Hábito programado en D (2026-12-10) completado en D-1 (adelanto 2026-12-09): permanece visible y completado en D y NO aparece en D-1', () => {
    const habitoAdelantado = crearHabitoSemanalMock({
      fecha_programada: '2026-12-17',
      ultima_fecha_completado: '2026-12-09',
      historial_fechas: ['2026-12-10']
    });

    const logAdelanto: HabitoLogRecord = {
      id: 'log-adelanto-1',
      user_id: habitoAdelantado.user_id,
      habito_id: habitoAdelantado.id,
      fecha_registro: '2026-12-09',
      hora_registro: '16:00',
      completado: true,
      fecha_programada_original: '2026-12-10',
      dias_desfase: -1,
      duracion_estimada_horas: 1,
      duracion_real_horas: 1,
      created_at: '2026-12-09T21:00:00.000Z',
      updated_at: '2026-12-09T21:00:00.000Z',
      sync_status: 'pending'
    };

    const { mapaLogsCumplimiento, fechasEjecucionDesfasadas } = construirMapasLogsCumplimiento([logAdelanto]);
    const historialSet = new Set(habitoAdelantado.historial_fechas || []);

    const enD = evaluarProyeccionActividadEnCalendario(
      habitoAdelantado,
      '2026-12-10',
      mapaLogsCumplimiento,
      historialSet,
      '2026-12-09',
      fechasEjecucionDesfasadas
    );
    expect(enD).toEqual({ visible: true, completadoEnFecha: true });

    const enDMinus1 = evaluarProyeccionActividadEnCalendario(
      habitoAdelantado,
      '2026-12-09',
      mapaLogsCumplimiento,
      historialSet,
      '2026-12-09',
      fechasEjecucionDesfasadas
    );
    expect(enDMinus1).toEqual({ visible: false, completadoEnFecha: false });
  });

  it('3. Desmarcar desde el Calendario una ocurrencia completada en D (estando hoy en D+1) limpia el log por fecha_programada_original === D con tombstone', async () => {
    // Fijamos hoy en D+1 (2026-12-11 11:00 local)
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 11, 11, 0, 0));

    const habitoCompletado = crearHabitoSemanalMock({
      fecha_programada: '2026-12-17',
      ultima_fecha_completado: '2026-12-11',
      historial_fechas: ['2026-12-10']
    });

    const logEnD: HabitoLogRecord = {
      id: 'log-original-d',
      user_id: habitoCompletado.user_id,
      habito_id: habitoCompletado.id,
      fecha_registro: '2026-12-11',
      hora_registro: '09:00',
      completado: true,
      fecha_programada_original: '2026-12-10',
      dias_desfase: 1,
      created_at: '2026-12-11T14:00:00.000Z',
      updated_at: '2026-12-11T14:00:00.000Z',
      sync_status: 'synced'
    };

    const logsStore: HabitoLogRecord[] = [logEnD];
    const tombstonesRegistrados: Array<{ tabla: string; id: string }> = [];
    const logsEliminados: string[] = [];

    vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(habitoCompletado);
    const putActSpy = vi.spyOn(db.actividades_personales, 'put').mockResolvedValue(habitoCompletado.id);

    vi.spyOn(db.habito_cumplimiento_logs, 'where').mockImplementation((() => ({
      equals: () => ({
        filter: (fn: (l: HabitoLogRecord) => boolean) => ({
          first: async () => logsStore.find(fn),
          toArray: async () => logsStore.filter(fn)
        })
      })
    })) as unknown as typeof db.habito_cumplimiento_logs.where);

    vi.spyOn(db.habito_cumplimiento_logs, 'delete').mockImplementation((async (id: string) => {
      logsEliminados.push(id);
    }) as unknown as typeof db.habito_cumplimiento_logs.delete);
    vi.spyOn(db.tombstones, 'put').mockImplementation((async (rec: { tabla: string; id: string }) => {
      tombstonesRegistrados.push({ tabla: rec.tabla, id: rec.id });
      return rec.id;
    }) as unknown as typeof db.tombstones.put);
    vi.spyOn(db.sync_deletions, 'put').mockResolvedValue('ok');

    const eventoCalendarioEnD: CalendarEventItem = {
      id: `habito:${habitoCompletado.id}:2026-12-10`,
      sourceId: habitoCompletado.id,
      entidad: 'habito',
      codigoLegado: habitoCompletado.codigo_legado,
      titulo: habitoCompletado.nombre_actividad,
      fecha: '2026-12-10',
      horaInicio: '10:00',
      horaFin: '11:00',
      duracionMinutos: 60,
      allDay: false,
      completado: true,
      rawRef: { kind: 'habito', record: habitoCompletado }
    };

    const res = await toggleCompletarEventoLocal(eventoCalendarioEnD);
    expect(res.ok).toBe(true);
    expect(logsEliminados).toEqual(['log-original-d']);
    expect(tombstonesRegistrados).toContainEqual({
      tabla: 'habito_cumplimiento_logs',
      id: 'log-original-d'
    });

    const actGuardada = putActSpy.mock.calls[0]?.[0] as ActividadPersonal | undefined;
    expect(actGuardada?.fecha_programada).toBe('2026-12-10');
    expect(actGuardada?.historial_fechas).toEqual([]);

    // También validamos que completar con fechaProgramadaOcurrencia persiste fecha_programada_original === D
    const putLogSpy = vi.spyOn(db.habito_cumplimiento_logs, 'put').mockResolvedValue('log-new');
    const resComp = await completarActividadPersonalLocal(
      crearHabitoSemanalMock({ fecha_programada: '2026-12-10' }),
      true,
      'AVANZAR_UN_PASO',
      '2026-12-10'
    );
    expect(resComp.actividadActualizada.historial_fechas).toContain('2026-12-10');
    const logInsertado = putLogSpy.mock.calls[0]?.[0] as HabitoLogRecord | undefined;
    expect(logInsertado?.fecha_programada_original).toBe('2026-12-10');
    expect(logInsertado?.fecha_registro).toBe('2026-12-11');
  });

  it('4. Creación de tarea y gasto sin fecha explícita a las 22:30 hora local (UTC = día siguiente) asigna la fecha local de hoy', async () => {
    vi.useFakeTimers();
    // 2026-12-14 22:30 hora local (en GMT-5 equivale a 2026-12-15T03:30:00.000Z)
    vi.setSystemTime(new Date(2026, 11, 14, 22, 30, 0));

    vi.spyOn(db.tareas, 'toArray').mockResolvedValue([]);
    vi.spyOn(db.tareas, 'add').mockResolvedValue('tar-local-1');
    vi.spyOn(db.gastos, 'toArray').mockResolvedValue([]);
    vi.spyOn(db.gastos, 'put').mockResolvedValue('gas-local-1');

    const { tarea } = await crearTarea({
      nombre_tarea_actividad: 'Tarea nocturna',
      agendado_calendar: 'No'
    });
    expect(tarea.fecha_programada).toBe('2026-12-14');

    const { gasto } = await crearGastoDetallado({
      descripcion_gasto: 'Cena nocturna',
      monto_original: 35,
      monto_pen: 35,
      agendar_calendar: false,
      agendado_calendar: 'No'
    });
    expect(gasto.fecha_gasto).toBe('2026-12-14');
  });
});
