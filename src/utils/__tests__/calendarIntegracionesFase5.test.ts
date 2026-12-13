import { describe, it, expect } from 'vitest';
import { construirParamsPomodoroDesdeEvento } from '../calendarPomodoroHelpers';
import { normalizeNota } from '../entityNormalizer';
import type { CalendarEventItem } from '../../hooks/useCalendarEngine';

function crearEventoMock(
  entidad: CalendarEventItem['entidad'],
  duracionMinutos?: number
): CalendarEventItem {
  return {
    id: `${entidad}:id-1`,
    sourceId: 'id-1',
    entidad,
    codigoLegado: 'COD-001',
    titulo: `Evento ${entidad}`,
    fecha: '2026-12-15',
    horaInicio: '10:00',
    horaFin: '11:00',
    duracionMinutos,
    allDay: false,
    completado: false,
    rawRef: {
      kind: 'externo_gcal',
      record: {
        id: 'id-1',
        summary: `Evento ${entidad}`,
        fecha: '2026-12-15',
        allDay: false
      }
    }
  };
}

describe('REQ-CALENDARIO-05 (Fase 5): Integraciones Life OS del Calendario', () => {
  it('1. construirParamsPomodoroDesdeEvento mapea tarea->TAREA, habito/actividad->HABITO, acota 5..180m y retorna null para no soportadas', () => {
    expect(construirParamsPomodoroDesdeEvento(crearEventoMock('tarea', 45))).toEqual({
      tareaId: 'id-1',
      titulo: 'Evento tarea',
      duracionMinutos: 45,
      entidad: 'TAREA'
    });

    expect(construirParamsPomodoroDesdeEvento(crearEventoMock('habito', 2))).toEqual({
      tareaId: 'id-1',
      titulo: 'Evento habito',
      duracionMinutos: 5,
      entidad: 'HABITO'
    });

    expect(construirParamsPomodoroDesdeEvento(crearEventoMock('actividad', 300))).toEqual({
      tareaId: 'id-1',
      titulo: 'Evento actividad',
      duracionMinutos: 180,
      entidad: 'HABITO'
    });

    // Sin duración -> default 25m
    expect(construirParamsPomodoroDesdeEvento(crearEventoMock('tarea', undefined))).toEqual({
      tareaId: 'id-1',
      titulo: 'Evento tarea',
      duracionMinutos: 25,
      entidad: 'TAREA'
    });

    // Gastos y eventos externos GCal -> null
    expect(construirParamsPomodoroDesdeEvento(crearEventoMock('gasto', 30))).toBeNull();
    expect(construirParamsPomodoroDesdeEvento(crearEventoMock('externo_gcal', 60))).toBeNull();
  });

  it('2. normalizeNota preserva vínculos con tipo EVENTO_GCAL (GCAL:...) y tipo CUOTA', () => {
    const nota = normalizeNota({
      id: 'not-uuid-1',
      codigo_legado: 'NOT-00010',
      titulo: 'Reunión: Comité Q4',
      contenido_markdown: 'Acuerdos clave',
      enlaces_entidades_json: [
        { tipo: 'EVENTO_GCAL', codigo: 'GCAL:evt-123', titulo: 'Comité Q4' },
        { tipo: 'CUOTA', codigo: 'CUO-002', titulo: 'Cuota 2/12 Visa' }
      ],
      updated_at: '2026-12-13T12:00:00Z'
    });

    expect(nota.enlaces_entidades_json).toEqual([
      { tipo: 'EVENTO_GCAL', codigo: 'GCAL:evt-123', titulo: 'Comité Q4', id_entidad: undefined },
      { tipo: 'CUOTA', codigo: 'CUO-002', titulo: 'Cuota 2/12 Visa', id_entidad: undefined }
    ]);
  });
});
