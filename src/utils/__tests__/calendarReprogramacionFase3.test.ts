import { describe, it, expect } from 'vitest';
import {
  calcularFechaManana,
  sumarUnaHoraBloque,
  encontrarProximoHuecoParaDuracion,
  seleccionarSugerenciaAligerarDia
} from '../calendarReprogramacionHelpers';
import type { HuecoLibreDia } from '../calendarHuecosHelpers';
import type { CalendarEventItem } from '../../hooks/useCalendarEngine';
import type { TareaRecord } from '../../types';

function crearEventoTarea(
  id: string,
  opts: {
    prioridad?: TareaRecord['prioridad_eisenhower'];
    esMav?: boolean;
    completado?: boolean;
    duracionMinutos?: number;
  } = {}
): CalendarEventItem {
  const rec: TareaRecord = {
    id,
    user_id: 'u1',
    codigo_legado: `TAR-${id}`,
    nombre_tarea_actividad: `Tarea ${id}`,
    estado_tarea: opts.completado ? '04_Completado' : '02_Por_Hacer',
    prioridad_eisenhower: opts.prioridad || '02_P2_Media',
    es_mav: Boolean(opts.esMav),
    fecha_programada: '2026-12-15',
    hora_inicio: '10:00',
    horas_estimadas: (opts.duracionMinutos ?? 60) / 60,
    updated_at: '2026-12-13T10:00:00Z',
    sync_status: 'synced'
  };

  return {
    id: `tarea:${id}`,
    sourceId: id,
    entidad: 'tarea',
    codigoLegado: rec.codigo_legado,
    titulo: rec.nombre_tarea_actividad,
    fecha: '2026-12-15',
    horaInicio: '10:00',
    horaFin: '11:00',
    duracionMinutos: opts.duracionMinutos ?? 60,
    allDay: false,
    completado: Boolean(opts.completado),
    prioridad: rec.prioridad_eisenhower,
    rawRef: { kind: 'tarea', record: rec }
  };
}

describe('REQ-CALENDARIO-03 (Fase 3): calendarReprogramacionHelpers', () => {
  it('1. calcularFechaManana suma 1 día exacto incluyendo fin de mes, fin de año y año bisiesto', () => {
    expect(calcularFechaManana('2026-12-13')).toBe('2026-12-14');
    expect(calcularFechaManana('2026-01-31')).toBe('2026-02-01');
    expect(calcularFechaManana('2026-12-31')).toBe('2027-01-01');
    expect(calcularFechaManana('2028-02-28')).toBe('2028-02-29'); // bisiesto
    expect(calcularFechaManana('2028-02-29')).toBe('2028-03-01');
    expect(calcularFechaManana('2026-02-28')).toBe('2026-03-01'); // no bisiesto
  });

  it('2. sumarUnaHoraBloque suma 60 min en caso normal y acota al final de jornada sin desbordar 24:00', () => {
    expect(sumarUnaHoraBloque('09:30', 60)).toEqual({ horaInicio: '10:30', acotado: false });
    expect(sumarUnaHoraBloque('22:30', 60)).toEqual({ horaInicio: '23:00', acotado: true });
    expect(sumarUnaHoraBloque('23:00', 30)).toEqual({ horaInicio: '23:30', acotado: true });
  });

  it('3. encontrarProximoHuecoParaDuracion selecciona el primer hueco apto y recorta por horaMinimaMin', () => {
    const huecos: HuecoLibreDia[] = [
      { inicioMin: 480, finMin: 525, horaInicio: '08:00', horaFin: '08:45', duracionMinutos: 45 },
      { inicioMin: 600, finMin: 720, horaInicio: '10:00', horaFin: '12:00', duracionMinutos: 120 },
      { inicioMin: 900, finMin: 1020, horaInicio: '15:00', horaFin: '17:00', duracionMinutos: 120 }
    ];

    // Para 60m, salta el hueco de 45m y elige 10:00–12:00
    const hueco60 = encontrarProximoHuecoParaDuracion(huecos, 60);
    expect(hueco60).toEqual({
      inicioMin: 600,
      finMin: 720,
      horaInicio: '10:00',
      horaFin: '12:00',
      duracionMinutos: 120
    });

    // Con horaMinimaMin = 630 (10:30), recorta el hueco a 10:30–12:00 (90m >= 60m)
    const huecoRecortado = encontrarProximoHuecoParaDuracion(huecos, 60, 630);
    expect(huecoRecortado).toEqual({
      inicioMin: 630,
      finMin: 720,
      horaInicio: '10:30',
      horaFin: '12:00',
      duracionMinutos: 90
    });

    // Con horaMinimaMin = 690 (11:30), en 10:00–12:00 solo quedan 30m (< 60m), así que salta a 15:00
    const huecoSiguiente = encontrarProximoHuecoParaDuracion(huecos, 60, 690);
    expect(huecoSiguiente?.horaInicio).toBe('15:00');
  });

  it('4. seleccionarSugerenciaAligerarDia ignora completadas y prioriza tareas no-MAV y P4 sobre P1/MAV', () => {
    const eventos: CalendarEventItem[] = [
      crearEventoTarea('1', { prioridad: 'P4_Eliminar', esMav: false, completado: true }), // ignorada por completada
      crearEventoTarea('2', { prioridad: 'P1_Hacer_Ya', esMav: true, completado: false }),
      crearEventoTarea('3', { prioridad: 'P2_Planificar', esMav: false, completado: false }),
      crearEventoTarea('4', { prioridad: 'P4_Eliminar', esMav: false, completado: false })
    ];

    const sugerida = seleccionarSugerenciaAligerarDia(eventos);
    expect(sugerida?.sourceId).toBe('4');

    // Si todas las no-MAV están completadas, elige entre MAV la de menor prioridad
    const soloMav: CalendarEventItem[] = [
      crearEventoTarea('A', { prioridad: 'P1_Hacer_Ya', esMav: true, completado: false }),
      crearEventoTarea('B', { prioridad: 'P3_Delegar', esMav: true, completado: false })
    ];
    expect(seleccionarSugerenciaAligerarDia(soloMav)?.sourceId).toBe('B');
  });
});
