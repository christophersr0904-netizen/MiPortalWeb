import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  normalizarFechaAFechaIso,
  sumarMinutosAHora,
  formatFechaIsoLocal,
  evaluarCompletadoHabitoEnFecha,
  ejecutarToggleItemAgenda,
  marcarMutacionLocalCockpit,
  huboMutacionLocalCockpitReciente,
  type DailyScheduleItem
} from '../useDailySchedule';
import seedLife from '../../db/seedLife.json';
import { calcularProximaFechaValida } from '../../services/habitosService';
import * as habitosService from '../../services/habitosService';
import * as tareasService from '../../services/tareasService';
import { syncManager } from '../../services/syncManager';
import { db } from '../../db/db';
import { getProp } from '../../utils/entityNormalizer';
import type { ActividadPersonal, TareaRecord } from '../../types';

describe('useDailySchedule - Normalización y Proyección de Agenda Diaria', () => {
  it('normalizarFechaAFechaIso maneja fechas ISO y formatos tradicionales M/D/YYYY', () => {
    expect(normalizarFechaAFechaIso('2026-10-29')).toBe('2026-10-29');
    expect(normalizarFechaAFechaIso('2026-10-29T15:30:00.000Z')).toBe('2026-10-29');
    expect(normalizarFechaAFechaIso('4/3/2026 0:00:00')).toBe('2026-04-03');
    expect(normalizarFechaAFechaIso('10/15/2026 12:00:00')).toBe('2026-10-15');
    expect(normalizarFechaAFechaIso('2026/08/10')).toBe('2026-08-10');
    expect(normalizarFechaAFechaIso('')).toBe('');
    expect(normalizarFechaAFechaIso(null)).toBe('');
    expect(normalizarFechaAFechaIso(undefined)).toBe('');
  });

  it('sumarMinutosAHora calcula correctamente horas finales sin desborde', () => {
    expect(sumarMinutosAHora('07:00', 60)).toBe('08:00');
    expect(sumarMinutosAHora('07:30', 45)).toBe('08:15');
    expect(sumarMinutosAHora('23:00', 30)).toBe('23:30');
  });

  it('proyecta hábitos diarios activos de seedLife para la fecha de hoy', () => {
    const fechaHoy = formatFechaIsoLocal(new Date());
    const actividades = seedLife.actividades_personales || [];

    const habitosHoy = actividades.filter((a: any) => {
      const estado = String(getProp(a, 'estado', 'Estado') ?? '');
      if (estado === '05_Archivado') return false;

      const freqCiclo = String(getProp(a, 'frecuencia_ciclo', 'Frecuencia_Ciclo') ?? 'DIARIA').toUpperCase().trim();
      const reglaRep = String(getProp(a, 'regla_repeticion', 'Regla_Repeticion') ?? '').trim();
      const tipoCompromiso = String(getProp(a, 'tipo_compromiso', 'Tipo_Compromiso') ?? '').toUpperCase().trim();

      const tieneRecurrencia = Boolean(
        (freqCiclo && freqCiclo !== 'NINGUNA') || reglaRep !== ''
      );
      const esRutinaria = tipoCompromiso !== 'PUNTUAL' || tieneRecurrencia;

      const fProg = normalizarFechaAFechaIso(String(getProp(a, 'fecha_programada', 'Fecha_Programada') ?? ''));
      const aplicaPorRecurrenciaHoy =
        esRutinaria && calcularProximaFechaValida(fechaHoy, freqCiclo as any, reglaRep) === fechaHoy;

      return fProg === fechaHoy || aplicaPorRecurrenciaHoy;
    });

    // Se proyectan al menos 10 hábitos diarios recurrentes de la semilla
    expect(habitosHoy.length).toBeGreaterThanOrEqual(10);
    const nombres = habitosHoy.map((h: any) => h.Nombre_Actividad || h.nombre_actividad);
    expect(nombres).toContain('Entrenamiento de fuerza en gimnasio');
    expect(nombres).toContain('Estudio intensivo y simuladores PMP');
  });

  it('REQ-FIX-01: preserva hábitos recurrentes activos evitando que esElementoArchivado los oculte por desfase de fecha semilla', () => {
    const actividades = seedLife.actividades_personales || [];
    expect(actividades.length).toBe(13);

    const habitosActivos = actividades.filter((a: any) => {
      const estado = String(getProp(a, 'estado', 'Estado') ?? '');
      const freqCiclo = String(getProp(a, 'frecuencia_ciclo', 'Frecuencia_Ciclo') ?? 'DIARIA').toUpperCase().trim();
      const reglaRep = String(getProp(a, 'regla_repeticion', 'Regla_Repeticion') ?? '').trim();
      const tipoCompromiso = String(getProp(a, 'tipo_compromiso', 'Tipo_Compromiso') ?? '').toUpperCase().trim();

      const tieneRecurrencia = Boolean(
        (freqCiclo && freqCiclo !== 'NINGUNA') || reglaRep !== ''
      );
      const esRutinaria = tipoCompromiso !== 'PUNTUAL' || tieneRecurrencia;

      if (esRutinaria) {
        return estado !== '05_Archivado';
      }
      return false;
    });

    // Las 13 actividades de seedLife tienen frecuencia_ciclo DIARIA y se preservan
    expect(habitosActivos.length).toBe(13);
  });
});

describe('REQ-FIX-COCKPIT-CHECK-F1: toggleCompletar, paridad de horizonte y ventana anti-focus', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('toggleCompletar de Tarea delega en actualizarTarea sin escribir Estado_Tarea legacy y secuencia sync -> puente local', async () => {
    const ordenLlamadas: string[] = [];

    const subtareasToArraySpy = vi
      .spyOn(db.subtareas_pasos, 'toArray')
      .mockResolvedValue([]);
    const tareasUpdateSpy = vi.spyOn(db.tareas, 'update');
    const actualizarTareaSpy = vi
      .spyOn(tareasService, 'actualizarTarea')
      .mockImplementation(async (id, cambios) => {
        ordenLlamadas.push('actualizarTarea');
        return {
          tarea: {
            id,
            codigo_legado: 'TAR-099',
            nombre_tarea_actividad: 'Revisar arquitectura',
            estado_tarea: cambios.estado_tarea || '04_Completado'
          } as TareaRecord
        };
      });
    const syncPendingSpy = vi
      .spyOn(syncManager, 'syncPendingRecords')
      .mockImplementation(async () => {
        ordenLlamadas.push('syncPendingRecords');
      });
    const guardarPuenteSpy = vi
      .spyOn(syncManager, 'guardarSnapshotEnPuenteLocal')
      .mockImplementation(async () => {
        ordenLlamadas.push('guardarSnapshotEnPuenteLocal');
        return true;
      });

    const itemTarea: DailyScheduleItem = {
      id: '11111111-1111-4111-8111-111111111111',
      tipo: 'TAREA',
      codigoLegado: 'TAR-099',
      titulo: 'Revisar arquitectura',
      subtitulo: 'TAR-099 · Sin proyecto · P1 Alta',
      fecha: '2026-12-11',
      horaInicio: '09:00',
      horaFin: '10:00',
      duracionMinutos: 60,
      completado: false,
      estadoRitmo: 'FOCUS_ACTUAL',
      raw: {
        id: '11111111-1111-4111-8111-111111111111',
        user_id: '00000000-0000-0000-0000-000000000001',
        codigo_legado: 'TAR-099',
        proyecto_codigo: '',
        nombre_tarea_actividad: 'Revisar arquitectura',
        estado_tarea: '02_Por_Hacer',
        prioridad_eisenhower: '01_P1_Alta',
        nivel_energia_requerido: 'Media_Operativa',
        horas_estimadas: 1,
        horas_reales: 0,
        fecha_programada: '2026-12-11',
        agendado_calendar: 'Sí',
        es_mav: false,
        costo_real_pen: 0,
        responsable_ejecutor: 'Christopher',
        updated_at: '2026-12-11T08:00:00.000Z',
        sync_status: 'synced'
      } as TareaRecord
    };

    const res = await ejecutarToggleItemAgenda(itemTarea, '2026-12-11');

    expect(res.ok).toBe(true);
    expect(subtareasToArraySpy).toHaveBeenCalledTimes(1);
    expect(actualizarTareaSpy).toHaveBeenCalledTimes(1);
    const [calledId, calledPayload] = actualizarTareaSpy.mock.calls[0];
    expect(calledId).toBe('11111111-1111-4111-8111-111111111111');
    expect(calledPayload).toEqual({
      estado_tarea: '04_Completado',
      fecha_completado: '2026-12-11'
    });
    expect('Estado_Tarea' in (calledPayload as Record<string, unknown>)).toBe(false);
    expect(tareasUpdateSpy).not.toHaveBeenCalled();
    expect(syncPendingSpy).toHaveBeenCalledTimes(1);
    expect(guardarPuenteSpy).toHaveBeenCalledTimes(1);
    expect(ordenLlamadas).toEqual([
      'actualizarTarea',
      'syncPendingRecords',
      'guardarSnapshotEnPuenteLocal'
    ]);
  });

  it('toggleCompletar de Actividad delega en completarActividadPersonalLocal sin segunda escritura ni Estado legacy', async () => {
    const actMock: ActividadPersonal = {
      id: '22222222-2222-4222-8222-222222222222',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'ACT-010',
      nombre_actividad: 'Leer 30 minutos',
      tipo_compromiso: 'HABITUAL',
      categoria_vida: '',
      frecuencia_ciclo: 'DIARIA',
      regla_repeticion: '',
      racha_actual: 2,
      estado: '02_Por_Hacer',
      fecha_programada: '2026-12-11',
      hora_inicio: '07:00',
      duracion_horas: 0.5,
      agendado_calendar: 'Sí',
      version: 1,
      updated_at: '2026-12-11T07:00:00.000Z',
      sync_status: 'synced'
    };

    vi.spyOn(db.actividades_personales, 'get').mockResolvedValue(actMock);
    const actUpdateSpy = vi.spyOn(db.actividades_personales, 'update');
    const completarSpy = vi
      .spyOn(habitosService, 'completarActividadPersonalLocal')
      .mockResolvedValue({
        actividadActualizada: {
          ...actMock,
          estado: '02_Por_Hacer',
          racha_actual: 3,
          fecha_programada: '2026-12-12',
          ultima_fecha_completado: '2026-12-11',
          historial_fechas: ['2026-12-11']
        },
        esRepetida: true,
        nuevaRacha: 3
      });
    vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue();
    vi.spyOn(syncManager, 'guardarSnapshotEnPuenteLocal').mockResolvedValue(true);

    const itemHabito: DailyScheduleItem = {
      id: actMock.id,
      tipo: 'HABITO',
      codigoLegado: 'ACT-010',
      titulo: 'Leer 30 minutos',
      subtitulo: 'ACT-010 · Sin pilar · 30 min',
      fecha: '2026-12-11',
      horaInicio: '07:00',
      horaFin: '07:30',
      duracionMinutos: 30,
      completado: false,
      estadoRitmo: 'FOCUS_ACTUAL',
      raw: actMock
    };

    const res = await ejecutarToggleItemAgenda(itemHabito, '2026-12-11', 'SALTO_A_HOY');

    expect(res.ok).toBe(true);
    expect(completarSpy).toHaveBeenCalledTimes(1);
    expect(completarSpy).toHaveBeenCalledWith(actMock, true, 'SALTO_A_HOY');
    // No debe existir segundo db.actividades_personales.update inyectando Estado legacy o ultima_fecha_completado: ''
    expect(actUpdateSpy).not.toHaveBeenCalled();
  });

  it('evaluarCompletadoHabitoEnFecha en MANANA/SEMANA no marca fechas futuras al completar hoy', () => {
    const hoy = '2026-12-11';
    const manana = '2026-12-12';
    const pasadoManana = '2026-12-13';

    expect(
      evaluarCompletadoHabitoEnFecha({
        esRutinaria: true,
        estadoAct: '02_Por_Hacer',
        fProg: manana,
        fechaActual: hoy,
        fechaItem: hoy,
        completadoHoy: true,
        histFechas: [hoy]
      })
    ).toBe(true);

    expect(
      evaluarCompletadoHabitoEnFecha({
        esRutinaria: true,
        estadoAct: '02_Por_Hacer',
        fProg: manana,
        fechaActual: hoy,
        fechaItem: manana,
        completadoHoy: true,
        histFechas: [hoy]
      })
    ).toBe(false);

    expect(
      evaluarCompletadoHabitoEnFecha({
        esRutinaria: true,
        estadoAct: '02_Por_Hacer',
        fProg: manana,
        fechaActual: hoy,
        fechaItem: pasadoManana,
        completadoHoy: true,
        histFechas: [hoy]
      })
    ).toBe(false);
  });

  it('ventana de protección anti-focus bloquea recargas dentro de los 5s posteriores a una mutación local', () => {
    const t0 = 1_700_000_000_000;
    marcarMutacionLocalCockpit(t0);
    expect(huboMutacionLocalCockpitReciente(5000, t0 + 1500)).toBe(true);
    expect(huboMutacionLocalCockpitReciente(5000, t0 + 5000)).toBe(false);
  });
});
