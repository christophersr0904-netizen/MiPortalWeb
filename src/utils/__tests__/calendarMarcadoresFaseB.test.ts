import { describe, it, expect } from 'vitest';
import {
  esEjecucionFueraDeHorario,
  construirMarcadoresEjecucionReal
} from '../calendarMarcadoresHelpers';
import { calcularHuecosLibresDia } from '../calendarHuecosHelpers';
import type { CalendarEventItem } from '../../hooks/useCalendarEngine';
import type { ActividadPersonal, HabitoLogRecord, TareaRecord } from '../../types';

describe('REQ-CALENDARIO-09 (Fase B): Marcadores de Ejecución Real Fuera de Horario', () => {
  it('esEjecucionFueraDeHorario retorna false en mismo día con diferencia < 15 min y true si cambia el día o difiere >= 15 min', () => {
    // Mismo día, diferencia de 10 minutos -> false (dentro de margen normal)
    expect(
      esEjecucionFueraDeHorario({
        fechaProgramada: '2026-12-14',
        horaProgramada: '10:00',
        fechaEjecucion: '2026-12-14',
        horaEjecucion: '10:10'
      })
    ).toBe(false);

    // Mismo día, diferencia exacta de 15 minutos -> true
    expect(
      esEjecucionFueraDeHorario({
        fechaProgramada: '2026-12-14',
        horaProgramada: '10:00',
        fechaEjecucion: '2026-12-14',
        horaEjecucion: '10:15'
      })
    ).toBe(true);

    // Mismo día, completado horas después -> true
    expect(
      esEjecucionFueraDeHorario({
        fechaProgramada: '2026-12-14',
        horaProgramada: '08:00',
        fechaEjecucion: '2026-12-14',
        horaEjecucion: '18:30'
      })
    ).toBe(true);

    // Día distinto (mora D+1 o adelanto D-1) -> true incluso a la misma hora
    expect(
      esEjecucionFueraDeHorario({
        fechaProgramada: '2026-12-14',
        horaProgramada: '10:00',
        fechaEjecucion: '2026-12-15',
        horaEjecucion: '10:00'
      })
    ).toBe(true);
    expect(
      esEjecucionFueraDeHorario({
        fechaProgramada: '2026-12-14',
        horaProgramada: '10:00',
        fechaEjecucion: '2026-12-13',
        horaEjecucion: '10:00'
      })
    ).toBe(true);

    // Sin hora de ejecución válida -> false
    expect(
      esEjecucionFueraDeHorario({
        fechaProgramada: '2026-12-14',
        horaProgramada: '10:00',
        fechaEjecucion: '2026-12-15',
        horaEjecucion: ''
      })
    ).toBe(false);
  });

  it('construirMarcadoresEjecucionReal genera marcadores desde habito_cumplimiento_logs y tareas sin duplicar ni incluir ejecuciones a tiempo', () => {
    const habito: ActividadPersonal = {
      id: 'hab-1',
      user_id: 'u1',
      codigo_legado: 'ACT-001',
      nombre_actividad: 'Leer 30 min',
      tipo_compromiso: 'HABITUAL',
      categoria_vida: 'DESARROLLO_ESTUDIO',
      estado: '02_Por_Hacer',
      racha_actual: 4,
      fecha_programada: '2026-12-15',
      hora_inicio: '07:00',
      duracion_horas: 0.5,
      agendado_calendar: 'No',
      frecuencia_ciclo: 'DIARIA',
      updated_at: '2026-12-14T20:00:00Z',
      version: 1,
      sync_status: 'synced'
    };

    const logs: HabitoLogRecord[] = [
      // Fuera de horario el mismo día (programado 07:00, ejecutado 19:30)
      {
        id: 'log-1',
        user_id: 'u1',
        habito_id: 'hab-1',
        fecha_registro: '2026-12-14',
        hora_registro: '19:30',
        completado: true,
        fecha_programada_original: '2026-12-14',
        dias_desfase: 0,
        created_at: '2026-12-14T19:30:00Z',
        updated_at: '2026-12-14T19:30:00Z',
        sync_status: 'synced'
      },
      // Duplicado exacto -> debe deduplicarse
      {
        id: 'log-1-dup',
        user_id: 'u1',
        habito_id: 'hab-1',
        fecha_registro: '2026-12-14',
        hora_registro: '19:30',
        completado: true,
        fecha_programada_original: '2026-12-14',
        dias_desfase: 0,
        created_at: '2026-12-14T19:30:00Z',
        updated_at: '2026-12-14T19:30:00Z',
        sync_status: 'synced'
      },
      // Completado a tiempo (07:05 vs 07:00, < 15 min) -> NO debe generar marcador
      {
        id: 'log-2',
        user_id: 'u1',
        habito_id: 'hab-1',
        fecha_registro: '2026-12-13',
        hora_registro: '07:05',
        completado: true,
        fecha_programada_original: '2026-12-13',
        dias_desfase: 0,
        created_at: '2026-12-13T07:05:00Z',
        updated_at: '2026-12-13T07:05:00Z',
        sync_status: 'synced'
      }
    ];

    const tareas: TareaRecord[] = [
      // Programada 2026-12-13 09:00, completada en mora 2026-12-14 14:20 -> marcador el 2026-12-14 14:20
      {
        id: 'tar-1',
        user_id: 'u1',
        codigo_legado: 'TAR-010',
        nombre_tarea_actividad: 'Enviar reporte mensual',
        estado_tarea: '04_Completado',
        fecha_programada: '2026-12-13',
        hora_inicio: '09:00',
        fecha_completado: '2026-12-14',
        hora_completado: '14:20',
        updated_at: '2026-12-14T14:20:00Z',
        sync_status: 'synced'
      },
      // Completada a tiempo (diferencia 5 min) -> NO debe generar marcador
      {
        id: 'tar-2',
        user_id: 'u1',
        codigo_legado: 'TAR-011',
        nombre_tarea_actividad: 'Daily standup',
        estado_tarea: '04_Completado',
        fecha_programada: '2026-12-14',
        hora_inicio: '09:00',
        fecha_completado: '2026-12-14',
        hora_completado: '09:05',
        updated_at: '2026-12-14T09:05:00Z',
        sync_status: 'synced'
      }
    ];

    const mapa = construirMarcadoresEjecucionReal({
      logsHabitos: logs,
      actividadesPorId: new Map([[habito.id, habito]]),
      tareas,
      fechasVisibles: new Set(['2026-12-13', '2026-12-14'])
    });

    expect(mapa.get('2026-12-13')).toBeUndefined();
    const del14 = mapa.get('2026-12-14') ?? [];
    // Ordenados cronológicamente: 14:20 (tarea) antes de 19:30 (hábito)
    expect(del14).toHaveLength(2);
    expect(del14[0]).toMatchObject({
      entidad: 'tarea',
      sourceId: 'tar-1',
      horaEjecucion: '14:20',
      fechaProgramada: '2026-12-13'
    });
    expect(del14[1]).toMatchObject({
      entidad: 'habito',
      sourceId: 'hab-1',
      horaEjecucion: '19:30',
      fechaProgramada: '2026-12-14'
    });
  });

  it('calcularHuecosLibresDia permanece intacto porque los marcadores de ejecución NO entran en eventosDelDia', () => {
    const eventosProgramados: CalendarEventItem[] = [
      {
        id: 'tarea:t1:2026-12-14',
        sourceId: 't1',
        entidad: 'tarea',
        codigoLegado: 'TAR-001',
        titulo: 'Bloque principal',
        fecha: '2026-12-14',
        horaInicio: '09:00',
        horaFin: '11:00',
        duracionMinutos: 120,
        allDay: false,
        completado: false,
        rawRef: {
          kind: 'tarea',
          record: {
            id: 't1',
            user_id: 'u1',
            codigo_legado: 'TAR-001',
            nombre_tarea_actividad: 'Bloque principal',
            estado_tarea: '02_Por_Hacer',
            updated_at: '2026-12-14T00:00:00Z',
            sync_status: 'synced'
          }
        }
      }
    ];

    const huecos = calcularHuecosLibresDia(eventosProgramados, {
      horaInicioJornada: 7 * 60,
      horaFinJornada: 22 * 60,
      duracionMinimaMin: 30
    });

    // El hueco de la tarde 11:00–22:00 (660m) no se fragmenta aunque existan marcadores a las 14:20 o 19:30
    expect(huecos).toEqual([
      { inicioMin: 420, finMin: 540, horaInicio: '07:00', horaFin: '09:00', duracionMinutos: 120 },
      { inicioMin: 660, finMin: 1320, horaInicio: '11:00', horaFin: '22:00', duracionMinutos: 660 }
    ]);
  });
});
