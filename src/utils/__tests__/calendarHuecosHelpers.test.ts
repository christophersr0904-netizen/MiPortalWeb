import { describe, it, expect } from 'vitest';
import {
  calcularHuecosLibresDia,
  formatearDuracionHueco
} from '../calendarHuecosHelpers';
import type { CalendarEventItem } from '../../hooks/useCalendarEngine';

function crearEv(
  id: string,
  horaInicio: string,
  horaFin: string,
  duracionMinutos: number,
  allDay = false
): CalendarEventItem {
  return {
    id,
    sourceId: id,
    entidad: 'tarea',
    codigoLegado: `TAR-${id}`,
    titulo: `Bloque ${id}`,
    fecha: '2026-12-15',
    horaInicio,
    horaFin,
    duracionMinutos,
    allDay,
    completado: false,
    rawRef: {
      kind: 'externo_gcal',
      record: {
        id,
        summary: `Bloque ${id}`,
        fecha: '2026-12-15',
        allDay
      }
    }
  };
}

describe('REQ-CALENDARIO-02 (Fase 2): calendarHuecosHelpers', () => {
  it('1. Día sin eventos retorna un único hueco libre completo de la jornada (07:00–22:00)', () => {
    const huecos = calcularHuecosLibresDia([]);
    expect(huecos).toEqual([
      {
        inicioMin: 420,
        finMin: 1320,
        horaInicio: '07:00',
        horaFin: '22:00',
        duracionMinutos: 900
      }
    ]);
  });

  it('2. Eventos secuenciales y solapados se fusionan sin huecos negativos ni duplicados', () => {
    const eventos: CalendarEventItem[] = [
      crearEv('1', '08:00', '09:30', 90),
      crearEv('2', '09:00', '10:30', 90), // solapado con 1 -> bloque fusionado 08:00–10:30
      crearEv('3', '12:00', '13:00', 60),
      crearEv('4', '13:00', '14:00', 60) // contiguo con 3 -> bloque fusionado 12:00–14:00
    ];

    const huecos = calcularHuecosLibresDia(eventos);
    expect(huecos).toEqual([
      { inicioMin: 420, finMin: 480, horaInicio: '07:00', horaFin: '08:00', duracionMinutos: 60 },
      { inicioMin: 630, finMin: 720, horaInicio: '10:30', horaFin: '12:00', duracionMinutos: 90 },
      { inicioMin: 840, finMin: 1320, horaInicio: '14:00', horaFin: '22:00', duracionMinutos: 480 }
    ]);
  });

  it('3. Filtra huecos menores a duracionMinimaMin (ej. 15m ignorado con mínimo 30m)', () => {
    const eventos: CalendarEventItem[] = [
      crearEv('A', '07:00', '09:00', 120),
      crearEv('B', '09:15', '11:00', 105), // brecha de 15m -> ignorada
      crearEv('C', '11:30', '22:00', 630) // brecha de 30m -> incluida
    ];

    const huecos = calcularHuecosLibresDia(eventos, { duracionMinimaMin: 30 });
    expect(huecos).toEqual([
      { inicioMin: 660, finMin: 690, horaInicio: '11:00', horaFin: '11:30', duracionMinutos: 30 }
    ]);
  });

  it('4. Ignora eventos allDay y formatea duraciones correctamente en formatearDuracionHueco', () => {
    const eventos: CalendarEventItem[] = [
      crearEv('all1', '09:00', '11:00', 120, true),
      crearEv('timed1', '10:00', '11:00', 60, false)
    ];

    const huecos = calcularHuecosLibresDia(eventos);
    expect(huecos).toHaveLength(2);
    expect(huecos[0]).toMatchObject({ horaInicio: '07:00', horaFin: '10:00', duracionMinutos: 180 });
    expect(huecos[1]).toMatchObject({ horaInicio: '11:00', horaFin: '22:00', duracionMinutos: 660 });

    expect(formatearDuracionHueco(90)).toBe('1h 30m');
    expect(formatearDuracionHueco(45)).toBe('45m');
    expect(formatearDuracionHueco(120)).toBe('2h');
    expect(formatearDuracionHueco(0)).toBe('0m');
  });
});
