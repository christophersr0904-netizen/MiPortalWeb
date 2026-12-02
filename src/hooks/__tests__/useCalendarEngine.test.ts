import { describe, it, expect, vi } from 'vitest';
import {
  obtenerRangoVisible,
  calcularLayoutSolapados,
  horaAMinutos,
  snapMinutos15,
  minutosAHoraStr,
  normalizarRangoSeleccionCalendario,
  evaluarProyeccionActividadEnCalendario,
  calcularRangoReprogramado,
  pesoPrioridadTarea,
  calcularCargaDiariaPorFecha,
  clasificarTareasBacklog,
  devolverTareaABacklogLocal,
  aplicarUndoEntryLocal,
  propagarCambioAGoogleCalendar,
  proyectarFinanzaEnCalendario,
  reprogramarFinanzaLocal,
  crearEventoRapidoLocal,
  calcularDuracionActividadMinutos,
  type CalendarEventItem,
  type CalendarUndoEntry
} from '../useCalendarEngine';
import { sumarMinutosAHora } from '../useDailySchedule';
import * as calendarSyncService from '../../services/calendarSyncService';
import {
  normalizarEventosExternosGoogleCalendar,
  type GoogleCalendarApiEventItem
} from '../../services/calendarSyncService';
import { db } from '../../db/db';
import { syncManager } from '../../services/syncManager';
import type { GastoRecord, IngresoRecord, TareaRecord } from '../../types';

function crearEventoTimed(
  id: string,
  horaInicio: string,
  duracionMinutos: number,
  entidad: CalendarEventItem['entidad'] = 'tarea',
  fecha: string = '2026-11-25',
  allDay: boolean = false
): CalendarEventItem {
  return {
    id,
    sourceId: id,
    entidad,
    codigoLegado: 'TAR-001',
    titulo: `Evento ${id}`,
    fecha,
    horaInicio,
    horaFin: '12:00',
    duracionMinutos,
    allDay,
    completado: false,
    rawRef: {
      kind: 'externo_gcal',
      record: {
        id,
        summary: `Evento ${id}`,
        fecha,
        allDay
      }
    }
  };
}

describe('REQ-FEAT-CAL-01: Motor Unificado useCalendarEngine', () => {
  it('calcula rango visible exacto para vistas Día, Semana (Lun-Dom) y Mes', () => {
    // 2026-11-25 es Miércoles
    const ancla = new Date(2026, 10, 25, 12, 0, 0);

    const dia = obtenerRangoVisible(ancla, 'dia');
    expect(dia.fechas).toEqual(['2026-11-25']);
    expect(dia.inicioIso).toBe('2026-11-25');
    expect(dia.finIso).toBe('2026-11-25');

    const semana = obtenerRangoVisible(ancla, 'semana');
    expect(semana.fechas).toHaveLength(7);
    expect(semana.inicioIso).toBe('2026-11-23'); // Lunes
    expect(semana.finIso).toBe('2026-11-29'); // Domingo

    const mes = obtenerRangoVisible(ancla, 'mes');
    expect(mes.fechas.length % 7).toBe(0);
    expect(mes.fechas).toContain('2026-11-01');
    expect(mes.fechas).toContain('2026-11-30');
  });

  it('convierte horas HH:mm a minutos correctamente', () => {
    expect(horaAMinutos('05:00')).toBe(300);
    expect(horaAMinutos('09:30')).toBe(570);
    expect(horaAMinutos('23:45')).toBe(1425);
  });

  it('resuelve columnas de eventos solapados por cluster sin pisar bloques independientes', () => {
    const eventos: CalendarEventItem[] = [
      crearEventoTimed('A', '09:00', 90), // 09:00-10:30
      crearEventoTimed('B', '09:30', 60), // 09:30-10:30 (solapa con A)
      crearEventoTimed('C', '10:00', 60), // 10:00-11:00 (solapa con A y B)
      crearEventoTimed('D', '14:00', 60)  // 14:00-15:00 (cluster independiente)
    ];

    const layout = calcularLayoutSolapados(eventos);
    const map = new Map(layout.map((e) => [e.id, e]));

    expect(map.get('A')?.totalColumns).toBe(3);
    expect(map.get('B')?.totalColumns).toBe(3);
    expect(map.get('C')?.totalColumns).toBe(3);
    expect(new Set([map.get('A')?.columnIndex, map.get('B')?.columnIndex, map.get('C')?.columnIndex]).size).toBe(3);

    expect(map.get('D')?.totalColumns).toBe(1);
    expect(map.get('D')?.columnIndex).toBe(0);
  });

  it('aplica snap de 15 minutos y calcula rango reprogramado respetando mínimo de 15 min y tope 24h (REQ-FEAT-CAL-02)', () => {
    expect(snapMinutos15(547)).toBe(540); // 09:07 -> 09:00
    expect(snapMinutos15(548)).toBe(555); // 09:08 -> 09:15
    expect(minutosAHoraStr(555)).toBe('09:15');

    const rangoNormal = calcularRangoReprogramado(548, 43); // 09:15, 45m
    expect(rangoNormal.horaInicio).toBe('09:15');
    expect(rangoNormal.horaFin).toBe('10:00');
    expect(rangoNormal.duracionMinutos).toBe(45);
    expect(rangoNormal.horasDecimal).toBe(0.75);

    const rangoMinimo = calcularRangoReprogramado(600, 5); // mínimo 15m
    expect(rangoMinimo.horaInicio).toBe('10:00');
    expect(rangoMinimo.horaFin).toBe('10:15');
    expect(rangoMinimo.duracionMinutos).toBe(15);
    expect(rangoMinimo.horasDecimal).toBe(0.25);

    // Orden de prioridad en panel Por Agendar
    expect(pesoPrioridadTarea('Q1_Urgente')).toBeLessThan(pesoPrioridadTarea('Q2_Alta'));
    expect(pesoPrioridadTarea('Q2_Alta')).toBeLessThan(pesoPrioridadTarea('03_P3_Media'));
  });

  it('deduplica eventos de Google Calendar con pmoId y cancelados, normalizando timed y allDay (REQ-FEAT-CAL-03)', () => {
    const rawItems: GoogleCalendarApiEventItem[] = [
      {
        id: 'ev-propio-pmo',
        status: 'confirmed',
        summary: 'Tarea propia ya en Dexie',
        start: { dateTime: '2026-11-25T10:00:00-05:00' },
        end: { dateTime: '2026-11-25T11:00:00-05:00' },
        extendedProperties: { private: { pmoId: 'tar-uuid-123' } }
      },
      {
        id: 'ev-cancelado',
        status: 'cancelled',
        summary: 'Reunión cancelada',
        start: { dateTime: '2026-11-25T12:00:00-05:00' },
        end: { dateTime: '2026-11-25T13:00:00-05:00' }
      },
      {
        id: 'ev-externo-meet',
        status: 'confirmed',
        summary: 'Comité Directorio',
        location: 'Sala Zoom',
        htmlLink: 'https://calendar.google.com/event?eid=1',
        hangoutLink: 'https://meet.google.com/abc-defg-hij',
        start: { dateTime: '2026-11-25T14:00:00-05:00' },
        end: { dateTime: '2026-11-25T15:30:00-05:00' }
      },
      {
        id: 'ev-feriado',
        status: 'confirmed',
        summary: 'Feriado Nacional',
        start: { date: '2026-11-26' },
        end: { date: '2026-11-27' }
      }
    ];

    const normalizados = normalizarEventosExternosGoogleCalendar(rawItems);
    expect(normalizados).toHaveLength(2);

    const meet = normalizados.find((e) => e.id === 'ev-externo-meet');
    expect(meet).toBeDefined();
    expect(meet?.allDay).toBe(false);
    expect(meet?.duracionMinutos).toBe(90);
    expect(meet?.location).toBe('Sala Zoom');
    expect(meet?.hangoutLink).toBe('https://meet.google.com/abc-defg-hij');
    expect(meet?.htmlLink).toBe('https://calendar.google.com/event?eid=1');

    const feriado = normalizados.find((e) => e.id === 'ev-feriado');
    expect(feriado).toBeDefined();
    expect(feriado?.allDay).toBe(true);
    expect(feriado?.fecha).toBe('2026-11-26');
  });

  it('calcula cargaDiariaPorFecha clasificando normal (<=75%), alta (76-100%) y sobrecarga (>100%) (REQ-FEAT-CAL-03)', () => {
    const fechas = ['2026-11-25', '2026-11-26', '2026-11-27'];
    const eventos: CalendarEventItem[] = [
      // Día 1: 4h (50% -> normal) + allDay ignorado
      crearEventoTimed('t1', '09:00', 180, 'tarea', '2026-11-25', false),
      crearEventoTimed('g1', '14:00', 60, 'externo_gcal', '2026-11-25', false),
      crearEventoTimed('h1', '00:00', 480, 'hito', '2026-11-25', true),
      // Día 2: 7h (88% -> alta)
      crearEventoTimed('t2', '08:00', 240, 'tarea', '2026-11-26', false),
      crearEventoTimed('a2', '13:00', 180, 'actividad', '2026-11-26', false),
      // Día 3: 9.5h (119% -> sobrecarga)
      crearEventoTimed('t3', '08:00', 300, 'tarea', '2026-11-27', false),
      crearEventoTimed('g3', '14:00', 270, 'externo_gcal', '2026-11-27', false)
    ];

    const carga = calcularCargaDiariaPorFecha(fechas, eventos, 8);

    expect(carga['2026-11-25']).toEqual({
      horasComprometidas: 4,
      capacidadHoras: 8,
      porcentaje: 50,
      nivel: 'normal'
    });
    expect(carga['2026-11-26']).toEqual({
      horasComprometidas: 7,
      capacidadHoras: 8,
      porcentaje: 88,
      nivel: 'alta'
    });
    expect(carga['2026-11-27']).toEqual({
      horasComprometidas: 9.5,
      capacidadHoras: 8,
      porcentaje: 119,
      nivel: 'sobrecarga'
    });
  });

  it('separa tareasVencidasReprogramar vs tareasSinHora sin duplicados y excluye completadas/agendadas (REQ-UX-CAL-05)', () => {
    const base = {
      user_id: 'u1',
      updated_at: '2026-11-25T00:00:00Z',
      sync_status: 'synced' as const
    };

    const tareas: TareaRecord[] = [
      {
        ...base,
        id: 't-vencida-con-hora',
        codigo_legado: 'TAR-001',
        nombre_tarea_actividad: 'Vencida con hora',
        estado_tarea: '02_Por_Hacer',
        prioridad_eisenhower: 'Q2_Alta',
        fecha_programada: '2026-11-20',
        hora_inicio: '09:00'
      },
      {
        ...base,
        id: 't-vencida-sin-hora',
        codigo_legado: 'TAR-002',
        nombre_tarea_actividad: 'Vencida sin hora (debe ir solo en vencidas)',
        estado_tarea: '03_En_Proceso',
        prioridad_eisenhower: 'Q1_Urgente',
        fecha_programada: '2026-11-22',
        hora_inicio: ''
      },
      {
        ...base,
        id: 't-hoy-sin-hora',
        codigo_legado: 'TAR-003',
        nombre_tarea_actividad: 'Pendiente de hoy sin hora',
        estado_tarea: '02_Por_Hacer',
        prioridad_eisenhower: 'Q2_Alta',
        fecha_programada: '2026-11-25',
        hora_inicio: ''
      },
      {
        ...base,
        id: 't-hoy-agendada',
        codigo_legado: 'TAR-004',
        nombre_tarea_actividad: 'Agendada hoy a las 10:00',
        estado_tarea: '02_Por_Hacer',
        fecha_programada: '2026-11-25',
        hora_inicio: '10:00'
      },
      {
        ...base,
        id: 't-completada',
        codigo_legado: 'TAR-005',
        nombre_tarea_actividad: 'Completada antigua',
        estado_tarea: '04_Completado',
        fecha_programada: '2026-11-10',
        hora_inicio: ''
      }
    ];

    const { tareasVencidasReprogramar, tareasSinHora } = clasificarTareasBacklog(
      tareas,
      '2026-11-25'
    );

    // Vencidas ordenadas por prioridad (Q1 primero, luego Q2)
    expect(tareasVencidasReprogramar.map((t) => t.id)).toEqual([
      't-vencida-sin-hora',
      't-vencida-con-hora'
    ]);

    // Sin hora excluye la que ya está en vencidas, las agendadas y las completadas
    expect(tareasSinHora.map((t) => t.id)).toEqual(['t-hoy-sin-hora']);
  });

  it('devolverTareaABacklog limpia hora_inicio con sync_status pending y dispara sincronización (REQ-UX-CAL-05)', async () => {
    const updateSpy = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);
    const syncSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);

    const ok = await devolverTareaABacklogLocal('tar-123');
    expect(ok).toBe(true);
    expect(updateSpy).toHaveBeenCalledWith(
      'tar-123',
      expect.objectContaining({
        hora_inicio: '',
        sync_status: 'pending'
      })
    );
    expect(syncSpy).toHaveBeenCalledTimes(1);

    updateSpy.mockRestore();
    syncSpy.mockRestore();
  });

  it('ciclo Undo (aplicarUndoEntryLocal): restaura snapshot previo, marca sync_status pending, dispara sync y propaga a GCal (REQ-FEAT-CAL-07)', async () => {
    const tareaRestaurada: TareaRecord = {
      id: 'tar-undo-1',
      user_id: 'u1',
      codigo_legado: 'TAR-060',
      nombre_tarea_actividad: 'Revisar arquitectura',
      estado_tarea: '02_Por_Hacer',
      fecha_programada: '2026-11-25',
      hora_inicio: '09:00',
      horas_estimadas: 1.5,
      agendado_calendar: 'Sí',
      id_evento_calendar: 'gcal-evt-060',
      updated_at: '2026-11-25T10:00:00Z',
      sync_status: 'pending'
    };

    const updateSpy = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);
    const getSpy = vi.spyOn(db.tareas, 'get').mockResolvedValue(tareaRestaurada);
    const syncSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    const tokenSpy = vi
      .spyOn(calendarSyncService, 'obtenerTokenGoogleCalendar')
      .mockResolvedValue('mock-access-token');
    const gcalSpy = vi
      .spyOn(calendarSyncService, 'sincronizarTareaCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-evt-060' });

    const entry: CalendarUndoEntry = {
      entidad: 'tarea',
      id: 'tar-undo-1',
      etiqueta: 'Reprogramación de TAR-060',
      snapshot: {
        fecha_programada: '2026-11-25',
        hora_inicio: '09:00',
        horas_estimadas: 1.5,
        estado_tarea: '02_Por_Hacer',
        fecha_completado: undefined
      }
    };

    const ok = await aplicarUndoEntryLocal(entry);
    expect(ok).toBe(true);
    expect(updateSpy).toHaveBeenCalledWith(
      'tar-undo-1',
      expect.objectContaining({
        fecha_programada: '2026-11-25',
        hora_inicio: '09:00',
        horas_estimadas: 1.5,
        estado_tarea: '02_Por_Hacer',
        sync_status: 'pending'
      })
    );
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Esperar microtarea de propagación no bloqueante a Google Calendar
    await Promise.resolve();
    await Promise.resolve();
    expect(gcalSpy).toHaveBeenCalledWith(tareaRestaurada, 'UPSERT');

    // Verificar que si una tarea NO está vinculada a GCal, propagarCambioAGoogleCalendar no llama a la API
    gcalSpy.mockClear();
    await propagarCambioAGoogleCalendar('tarea', {
      ...tareaRestaurada,
      agendado_calendar: 'No',
      id_evento_calendar: undefined
    });
    expect(gcalSpy).not.toHaveBeenCalled();

    updateSpy.mockRestore();
    getSpy.mockRestore();
    syncSpy.mockRestore();
    tokenSpy.mockRestore();
    gcalSpy.mockRestore();
  });

  it('normaliza arrastre descendente, ascendente, 15m, clic simple y tope medianoche (REQ-UX-CALENDARIO-06)', () => {
    // 1. Arrastre descendente 09:00 -> 10:30 (90 min = 1.5 h)
    const bajada = normalizarRangoSeleccionCalendario(9 * 60, 10 * 60 + 30, true);
    expect(bajada).toEqual({
      startMin: 540,
      endMin: 630,
      horaInicio: '09:00',
      horaFin: '10:30',
      duracionMinutos: 90,
      duracionHoras: 1.5
    });

    // 2. Arrastre ascendente (abajo hacia arriba) 11:00 -> 09:30 => 09:30-11:00
    const subida = normalizarRangoSeleccionCalendario(11 * 60, 9 * 60 + 30, true);
    expect(subida).toEqual({
      startMin: 570,
      endMin: 660,
      horaInicio: '09:30',
      horaFin: '11:00',
      duracionMinutos: 90,
      duracionHoras: 1.5
    });

    // 3. Arrastre corto exacto de 15 min (0.25 h)
    const corto15 = normalizarRangoSeleccionCalendario(14 * 60, 14 * 60 + 15, true);
    expect(corto15).toEqual({
      startMin: 840,
      endMin: 855,
      horaInicio: '14:00',
      horaFin: '14:15',
      duracionMinutos: 15,
      duracionHoras: 0.25
    });

    // 4. Clic simple sin arrastre => bloque mínimo válido de 30 min (0.5 h)
    const clicSimple = normalizarRangoSeleccionCalendario(15 * 60 + 30, 16 * 60, false);
    expect(clicSimple).toEqual({
      startMin: 930,
      endMin: 960,
      horaInicio: '15:30',
      horaFin: '16:00',
      duracionMinutos: 30,
      duracionHoras: 0.5
    });

    // 5. Tope cercano a medianoche 23:45 => 23:45-23:59 (15 min = 0.25 h)
    const medianoche = normalizarRangoSeleccionCalendario(23 * 60 + 45, 24 * 60, false);
    expect(medianoche).toEqual({
      startMin: 1425,
      endMin: 1440,
      horaInicio: '23:45',
      horaFin: '23:59',
      duracionMinutos: 15,
      duracionHoras: 0.25
    });
  });

  it('mantiene visible y marcado como completado hoy un hábito recurrente cuya fecha_programada ya avanzó a mañana (REQ-FIX-CALENDARIO-GCAL-02)', () => {
    const habitoCompletadoHoy = {
      id: 'hab-diario-1',
      user_id: 'u1',
      codigo_legado: 'ACT-101',
      nombre_actividad: 'Leer 20 páginas',
      tipo_compromiso: 'HABITUAL' as const,
      categoria_vida: 'DESARROLLO_ESTUDIO' as const,
      estado: '02_Por_Hacer' as const,
      racha_actual: 5,
      // Tras completarse el 2026-11-25, habitosService avanzó fecha_programada al día siguiente
      fecha_programada: '2026-11-26',
      hora_inicio: '08:00',
      duracion_horas: 0.5,
      agendado_calendar: 'Sí' as const,
      frecuencia_ciclo: 'DIARIA' as const,
      regla_repeticion: 'DIAS:LU,MA,MI,JU,VI,SA,DO',
      ultima_fecha_completado: '2026-11-25',
      historial_fechas: ['2026-11-24', '2026-11-25'],
      updated_at: '2026-11-25T08:30:00Z',
      version: 2,
      sync_status: 'pending' as const
    };

    const mapaLogs = new Set<string>(['hab-diario-1::2026-11-25']);
    const historialSet = new Set<string>(['2026-11-24', '2026-11-25']);

    // Hoy (2026-11-25): debe seguir visible y marcado como completado
    const hoy = evaluarProyeccionActividadEnCalendario(
      habitoCompletadoHoy,
      '2026-11-25',
      mapaLogs,
      historialSet,
      '2026-11-25'
    );
    expect(hoy).toEqual({ visible: true, completadoEnFecha: true });

    // Ayer (2026-11-24, presente en historial_fechas): también visible como completado
    const ayer = evaluarProyeccionActividadEnCalendario(
      habitoCompletadoHoy,
      '2026-11-24',
      mapaLogs,
      historialSet,
      '2026-11-25'
    );
    expect(ayer).toEqual({ visible: true, completadoEnFecha: true });

    // Mañana (2026-11-26, siguiente ocurrencia): visible como pendiente
    const manana = evaluarProyeccionActividadEnCalendario(
      habitoCompletadoHoy,
      '2026-11-26',
      mapaLogs,
      historialSet,
      '2026-11-25'
    );
    expect(manana).toEqual({ visible: true, completadoEnFecha: false });

    // Día pasado sin log (2026-11-20): no se muestra
    const sinLog = evaluarProyeccionActividadEnCalendario(
      habitoCompletadoHoy,
      '2026-11-20',
      mapaLogs,
      historialSet,
      '2026-11-25'
    );
    expect(sinLog).toEqual({ visible: false, completadoEnFecha: false });
  });

  it('proyecta Gasto/Ingreso en su bloque horario de 30 min (o allDay si no tiene hora_inicio) y reprograma en 3 vías (REQ-FIX-SYNC-3WAY-01)', async () => {
    expect(proyectarFinanzaEnCalendario({ hora_inicio: '15:30' })).toEqual({
      allDay: false,
      horaInicio: '15:30',
      horaFin: '16:00',
      duracionMinutos: 30
    });
    expect(proyectarFinanzaEnCalendario({ hora_inicio: '' })).toEqual({
      allDay: true,
      horaInicio: undefined,
      horaFin: undefined,
      duracionMinutos: undefined
    });

    const gastoBase: GastoRecord = {
      id: 'gas-3way-1',
      user_id: 'u1',
      codigo_legado: 'GAS-101',
      tipo_origen: 'Personal',
      categoria_gasto: 'Servicios',
      fecha_gasto: '2026-11-25',
      hora_inicio: '09:00',
      descripcion_gasto: 'Pago Internet',
      moneda_original: 'PEN',
      monto_original: 120,
      tipo_cambio: 1,
      monto_pen: 120,
      modalidad: 'CONTADO',
      metodo_pago: 'Transferencia',
      estado_pago: 'PENDIENTE',
      agendado_calendar: 'Sí',
      id_evento_calendar: 'gcal-gas-101',
      updated_at: '2026-11-25T08:00:00Z',
      sync_status: 'synced'
    };

    const ingresoBase: IngresoRecord = {
      id: 'ing-3way-1',
      user_id: 'u1',
      codigo_legado: 'ING-201',
      tipo_origen: 'Honorario',
      categoria_ingreso: 'Consultoría',
      fecha_ingreso: '2026-11-25',
      hora_inicio: '10:00',
      descripcion_ingreso: 'Cobro sprint',
      moneda_original: 'PEN',
      monto_original: 1500,
      tipo_cambio: 1,
      monto_pen: 1500,
      metodo_cobro: 'Transferencia',
      cuenta_destino: 'BCP',
      estado_cobro: 'PENDIENTE',
      agendado_calendar: 'Sí',
      id_evento_calendar: 'gcal-ing-201',
      updated_at: '2026-11-25T08:00:00Z',
      sync_status: 'synced'
    };

    const gastoGetSpy = vi.spyOn(db.gastos, 'get').mockResolvedValue(gastoBase);
    const gastoUpdateSpy = vi.spyOn(db.gastos, 'update').mockResolvedValue(1);
    const ingresoGetSpy = vi.spyOn(db.ingresos, 'get').mockResolvedValue(ingresoBase);
    const ingresoUpdateSpy = vi.spyOn(db.ingresos, 'update').mockResolvedValue(1);
    const syncSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    const tokenSpy = vi
      .spyOn(calendarSyncService, 'obtenerTokenGoogleCalendar')
      .mockResolvedValue('mock-access-token');
    const gastoGcalSpy = vi
      .spyOn(calendarSyncService, 'sincronizarGastoCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-gas-101' });
    const ingresoGcalSpy = vi
      .spyOn(calendarSyncService, 'sincronizarIngresoCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-ing-201' });

    const okGasto = await reprogramarFinanzaLocal('gasto', 'gas-3way-1', '2026-11-27', '16:15');
    expect(okGasto).toBe(true);
    expect(gastoUpdateSpy).toHaveBeenCalledWith(
      'gas-3way-1',
      expect.objectContaining({
        fecha_gasto: '2026-11-27',
        hora_inicio: '16:15',
        sync_status: 'pending'
      })
    );

    const okIngreso = await reprogramarFinanzaLocal('ingreso', 'ing-3way-1', '2026-11-28', '11:30');
    expect(okIngreso).toBe(true);
    expect(ingresoUpdateSpy).toHaveBeenCalledWith(
      'ing-3way-1',
      expect.objectContaining({
        fecha_ingreso: '2026-11-28',
        hora_inicio: '11:30',
        sync_status: 'pending'
      })
    );

    await Promise.resolve();
    await Promise.resolve();

    expect(gastoGcalSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'gas-3way-1',
        fecha_gasto: '2026-11-27',
        hora_inicio: '16:15'
      }),
      'UPSERT'
    );
    expect(ingresoGcalSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'ing-3way-1',
        fecha_ingreso: '2026-11-28',
        hora_inicio: '11:30'
      }),
      'UPSERT'
    );
    expect(syncSpy).toHaveBeenCalledTimes(2);

    gastoGetSpy.mockRestore();
    gastoUpdateSpy.mockRestore();
    ingresoGetSpy.mockRestore();
    ingresoUpdateSpy.mockRestore();
    syncSpy.mockRestore();
    tokenSpy.mockRestore();
    gastoGcalSpy.mockRestore();
    ingresoGcalSpy.mockRestore();
  });

  it('devolverTareaABacklogLocal elimina el evento en Google Calendar cuando la tarea tenía vínculo GCal (REQ-FIX-SYNC-3WAY-01)', async () => {
    const tareaVinculada: TareaRecord = {
      id: 'tar-unschedule-1',
      user_id: 'u1',
      codigo_legado: 'TAR-301',
      nombre_tarea_actividad: 'Revisar entregable',
      estado_tarea: '02_Por_Hacer',
      fecha_programada: '2026-11-26',
      hora_inicio: '11:00',
      horas_estimadas: 1,
      agendado_calendar: 'Sí',
      id_evento_calendar: 'gcal-evt-tar-301',
      updated_at: '2026-11-25T10:00:00Z',
      sync_status: 'synced'
    };

    const getSpy = vi.spyOn(db.tareas, 'get').mockResolvedValue(tareaVinculada);
    const updateSpy = vi.spyOn(db.tareas, 'update').mockResolvedValue(1);
    const syncSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    const delGcalSpy = vi
      .spyOn(calendarSyncService, 'sincronizarEliminacionCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3' });

    const ok = await devolverTareaABacklogLocal('tar-unschedule-1');
    expect(ok).toBe(true);
    expect(updateSpy).toHaveBeenCalledWith(
      'tar-unschedule-1',
      expect.objectContaining({
        hora_inicio: '',
        id_evento_calendar: undefined,
        sync_status: 'pending'
      })
    );
    expect(delGcalSpy).toHaveBeenCalledWith(tareaVinculada, 'ALL');
    expect(syncSpy).toHaveBeenCalledTimes(1);

    // Si la tarea NO tiene vínculo GCal, NO debe invocar DELETE en Google Calendar
    delGcalSpy.mockClear();
    getSpy.mockResolvedValue({
      ...tareaVinculada,
      id: 'tar-unschedule-2',
      codigo_legado: 'TAR-302',
      agendado_calendar: 'No',
      id_evento_calendar: undefined
    });
    const okSinVinculo = await devolverTareaABacklogLocal('tar-unschedule-2');
    expect(okSinVinculo).toBe(true);
    expect(delGcalSpy).not.toHaveBeenCalled();

    getSpy.mockRestore();
    updateSpy.mockRestore();
    syncSpy.mockRestore();
    delGcalSpy.mockRestore();
  });

  it('crearEventoRapidoLocal sincroniza las 4 entidades (actividad, tarea, gasto, ingreso) hacia Google Calendar con payload válido y retorna calendarResult (REQ-FIX-CAL-INTERNO-GCAL-01)', async () => {
    const tareasAddSpy = vi.spyOn(db.tareas, 'add').mockResolvedValue('tar-quick-1');
    const tareasToArrSpy = vi.spyOn(db.tareas, 'toArray').mockResolvedValue([]);
    const actPutSpy = vi.spyOn(db.actividades_personales, 'put').mockResolvedValue('act-quick-1');
    const actToArrSpy = vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([]);
    const gastoPutSpy = vi.spyOn(db.gastos, 'put').mockResolvedValue('gas-quick-1');
    const gastoToArrSpy = vi.spyOn(db.gastos, 'toArray').mockResolvedValue([]);
    const ingPutSpy = vi.spyOn(db.ingresos, 'put').mockResolvedValue('ing-quick-1');
    const ingToArrSpy = vi.spyOn(db.ingresos, 'toArray').mockResolvedValue([]);
    const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    const syncPendingSpy = vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);

    const gcalActSpy = vi
      .spyOn(calendarSyncService, 'sincronizarCreacionCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-act-1' });
    const gcalTareaSpy = vi
      .spyOn(calendarSyncService, 'sincronizarTareaCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-tar-1' });
    const gcalGastoSpy = vi
      .spyOn(calendarSyncService, 'sincronizarGastoCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-gas-1' });
    const gcalIngresoSpy = vi
      .spyOn(calendarSyncService, 'sincronizarIngresoCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-ing-1' });

    // 1. Actividad puntual rápida
    const resAct = await crearEventoRapidoLocal({
      tipo: 'actividad',
      titulo: 'Entrenamiento Zona 2',
      fecha: '2026-11-30',
      horaInicio: '07:00',
      duracionMinutos: 45
    });
    expect(resAct.ok).toBe(true);
    expect(resAct.calendarResult?.eventId).toBe('gcal-act-1');
    expect(gcalActSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre_actividad: 'Entrenamiento Zona 2',
        fecha_programada: '2026-11-30',
        hora_inicio: '07:00',
        duracion_horas: 0.75,
        agendado_calendar: 'Sí',
        frecuencia_ciclo: 'NINGUNA',
        tipo_compromiso: 'PUNTUAL'
      })
    );

    // 2. Tarea rápida
    const resTarea = await crearEventoRapidoLocal({
      tipo: 'tarea',
      titulo: 'Preparar comité',
      fecha: '2026-11-30',
      horaInicio: '10:30',
      duracionMinutos: 60
    });
    expect(resTarea.ok).toBe(true);
    expect(resTarea.calendarResult?.eventId).toBe('gcal-tar-1');
    expect(gcalTareaSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre_tarea_actividad: 'Preparar comité',
        fecha_programada: '2026-11-30',
        hora_inicio: '10:30',
        horas_estimadas: 1,
        agendado_calendar: 'Sí'
      }),
      'UPSERT'
    );

    // 3. Gasto rápido
    const resGasto = await crearEventoRapidoLocal({
      tipo: 'gasto',
      titulo: 'Pago luz',
      fecha: '2026-11-30',
      horaInicio: '14:00',
      monto: 185,
      moneda: 'PEN'
    });
    expect(resGasto.ok).toBe(true);
    expect(resGasto.calendarResult?.eventId).toBe('gcal-gas-1');
    expect(gcalGastoSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        descripcion_gasto: 'Pago luz',
        fecha_gasto: '2026-11-30',
        hora_inicio: '14:00',
        agendado_calendar: 'Sí',
        agendar_calendar: true
      }),
      'UPSERT'
    );

    // 4. Ingreso rápido
    const resIngreso = await crearEventoRapidoLocal({
      tipo: 'ingreso',
      titulo: 'Cobro asesoría',
      fecha: '2026-11-30',
      horaInicio: '16:30',
      monto: 950,
      moneda: 'PEN'
    });
    expect(resIngreso.ok).toBe(true);
    expect(resIngreso.calendarResult?.eventId).toBe('gcal-ing-1');
    expect(gcalIngresoSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        descripcion_ingreso: 'Cobro asesoría',
        fecha_ingreso: '2026-11-30',
        hora_inicio: '16:30',
        agendado_calendar: 'Sí',
        agendar_calendar: true
      }),
      'UPSERT'
    );

    // 5. Propagación explícita de AUTH_REQUIRED cuando falta sesión GCal (no silencioso)
    gcalActSpy.mockResolvedValueOnce({
      success: false,
      mode: 'AUTH_REQUIRED',
      requiereAuth: true,
      message: 'Conecta tu cuenta Google Calendar'
    });
    const resAuth = await crearEventoRapidoLocal({
      tipo: 'actividad',
      titulo: 'Llamada sin token',
      fecha: '2026-11-30',
      horaInicio: '18:00',
      duracionMinutos: 30
    });
    expect(resAuth.ok).toBe(true);
    expect(resAuth.calendarResult?.requiereAuth).toBe(true);
    expect(resAuth.calendarResult?.mode).toBe('AUTH_REQUIRED');

    tareasAddSpy.mockRestore();
    tareasToArrSpy.mockRestore();
    actPutSpy.mockRestore();
    actToArrSpy.mockRestore();
    gastoPutSpy.mockRestore();
    gastoToArrSpy.mockRestore();
    ingPutSpy.mockRestore();
    ingToArrSpy.mockRestore();
    syncTodoSpy.mockRestore();
    syncPendingSpy.mockRestore();
    gcalActSpy.mockRestore();
    gcalTareaSpy.mockRestore();
    gcalGastoSpy.mockRestore();
    gcalIngresoSpy.mockRestore();
  });

  it('proyecta actividades sin duración (duracion_horas <= 0 / undefined) con 1 min representativo (08:00–08:01) y preserva duraciones explícitas (REQ-FIX-CALENDARIO-DURACION-1MIN)', async () => {
    // 1. Duración 0 / undefined / negativa -> 1 minuto representativo
    expect(calcularDuracionActividadMinutos(0)).toBe(1);
    expect(calcularDuracionActividadMinutos(undefined)).toBe(1);
    expect(calcularDuracionActividadMinutos(null)).toBe(1);
    expect(sumarMinutosAHora('08:00', calcularDuracionActividadMinutos(0))).toBe('08:01');

    // 2. Duraciones explícitas (> 0) se respetan con exactitud
    expect(calcularDuracionActividadMinutos(0.25)).toBe(15);
    expect(calcularDuracionActividadMinutos(0.5)).toBe(30);
    expect(calcularDuracionActividadMinutos(1.5)).toBe(90);

    // 3. crearEventoRapidoLocal con duracionMinutos: 0 conserva duracion_horas: 0 (Micro)
    const actPutSpy = vi.spyOn(db.actividades_personales, 'put').mockResolvedValue('act-micro-1');
    const actToArrSpy = vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([]);
    const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    const gcalActSpy = vi
      .spyOn(calendarSyncService, 'sincronizarCreacionCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-micro-1' });

    const resMicro = await crearEventoRapidoLocal({
      tipo: 'actividad',
      titulo: 'Tomar suplemento',
      fecha: '2026-11-30',
      horaInicio: '08:00',
      duracionMinutos: 0
    });
    expect(resMicro.ok).toBe(true);
    expect(gcalActSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre_actividad: 'Tomar suplemento',
        hora_inicio: '08:00',
        duracion_horas: 0
      })
    );

    actPutSpy.mockRestore();
    actToArrSpy.mockRestore();
    syncTodoSpy.mockRestore();
    gcalActSpy.mockRestore();
  });

  it('crearEventoRapidoLocal inicializa actividades con categoria_vida vacía ("") y tareas con proyecto_codigo vacío ("") sin crear metas (REQ-FIX-HABITOS-META-CAL-DEFAULTS)', async () => {
    const actPutSpy = vi.spyOn(db.actividades_personales, 'put').mockResolvedValue('act-empty-pilar');
    const actToArrSpy = vi.spyOn(db.actividades_personales, 'toArray').mockResolvedValue([]);
    const tareaAddSpy = vi.spyOn(db.tareas, 'add').mockResolvedValue('tar-empty-proy');
    const tareaToArrSpy = vi.spyOn(db.tareas, 'toArray').mockResolvedValue([]);
    const metasPutSpy = vi.spyOn(db.metas_planes, 'put').mockResolvedValue('meta-none');
    const metasAddSpy = vi.spyOn(db.metas_planes, 'add').mockResolvedValue('meta-none');
    const syncTodoSpy = vi.spyOn(syncManager, 'sincronizarTodo').mockResolvedValue(undefined);
    const syncPendSpy = vi.spyOn(syncManager, 'syncPendingRecords').mockResolvedValue(undefined);
    const gcalActSpy = vi
      .spyOn(calendarSyncService, 'sincronizarCreacionCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-act-empty' });
    const gcalTarSpy = vi
      .spyOn(calendarSyncService, 'sincronizarTareaCalendar')
      .mockResolvedValue({ success: true, mode: 'API_V3', eventId: 'gcal-tar-empty' });

    const resAct = await crearEventoRapidoLocal({
      tipo: 'actividad',
      titulo: 'Lectura nocturna',
      fecha: '2026-12-01',
      horaInicio: '21:00',
      duracionMinutos: 30
    });
    expect(resAct.ok).toBe(true);
    expect(actPutSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre_actividad: 'Lectura nocturna',
        categoria_vida: ''
      })
    );

    const resTar = await crearEventoRapidoLocal({
      tipo: 'tarea',
      titulo: 'Revisar borrador',
      fecha: '2026-12-01',
      horaInicio: '10:00',
      duracionMinutos: 60
    });
    expect(resTar.ok).toBe(true);
    expect(tareaAddSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre_tarea_actividad: 'Revisar borrador',
        proyecto_codigo: '',
        hito_codigo: undefined
      })
    );
    expect(metasPutSpy).not.toHaveBeenCalled();
    expect(metasAddSpy).not.toHaveBeenCalled();

    actPutSpy.mockRestore();
    actToArrSpy.mockRestore();
    tareaAddSpy.mockRestore();
    tareaToArrSpy.mockRestore();
    metasPutSpy.mockRestore();
    metasAddSpy.mockRestore();
    syncTodoSpy.mockRestore();
    syncPendSpy.mockRestore();
    gcalActSpy.mockRestore();
    gcalTarSpy.mockRestore();
  });
});
