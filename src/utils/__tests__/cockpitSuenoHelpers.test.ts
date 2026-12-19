import { describe, it, expect } from 'vitest';
import {
  evaluarEstadoWindDown,
  obtenerFinJornadaConWindDownDecimal
} from '../cockpitSuenoHelpers';
import { evaluarCargaDiariaCockpit } from '../../components/Cockpit/cockpitUiHelpers';
import { PLAN_SUENO_DEFAULT } from '../suenoConfigHelpers';
import type { RegistroSuenoRecord } from '../../types';
import type { DailyScheduleItem } from '../../hooks/useDailySchedule';

describe('Helpers de Sueño y Wind-Down en Cockpit (REQ-SUENO-04)', () => {
  it('evalúa las 4 fases canónicas: EN_DESCANSO, DIA (con/sin registro), WIND_DOWN y HORA_DORMIR', () => {
    const fecha = '2026-12-14'; // Lunes -> plan L-V 23:00 -> 07:00, wind_down 30m

    // 1. Antes de despertar (05:30 = 330 min)
    const descanso = evaluarEstadoWindDown(330, fecha, PLAN_SUENO_DEFAULT);
    expect(descanso.fase).toBe('EN_DESCANSO');
    expect(descanso.etiquetaCompacta).toBe('Descanso');
    expect(descanso.fechaClaveDestino).toBe(fecha);

    // 2. Durante el día sin registro previo (14:00 = 840 min)
    const diaSinReg = evaluarEstadoWindDown(840, fecha, PLAN_SUENO_DEFAULT);
    expect(diaSinReg.fase).toBe('DIA');
    expect(diaSinReg.etiquetaCompacta).toBe('Dormir 23:00');
    expect(diaSinReg.fechaClaveDestino).toBe(fecha);

    // 2b. Durante el día con registro de anoche (450 min = 7h 30m)
    const regHoy: RegistroSuenoRecord = {
      id: '77777777-7777-4777-8777-777777777777',
      user_id: '00000000-0000-0000-0000-000000000001',
      fecha_clave: fecha,
      hora_dormir: '23:30',
      hora_despertar: '07:00',
      duracion_real_min: 450,
      updated_at: '2026-12-14T07:05:00.000Z'
    };
    const diaConReg = evaluarEstadoWindDown(840, fecha, PLAN_SUENO_DEFAULT, regHoy);
    expect(diaConReg.fase).toBe('DIA');
    expect(diaConReg.etiquetaCompacta).toBe('7h 30m');

    // 3. En ventana Wind-Down (22:40 = 1360 min -> faltan 20m para 23:00)
    const windDown = evaluarEstadoWindDown(1360, fecha, PLAN_SUENO_DEFAULT);
    expect(windDown.fase).toBe('WIND_DOWN');
    expect(windDown.minutosHastaDormir).toBe(20);
    expect(windDown.etiquetaCompacta).toBe('Wind-down 20m');
    expect(windDown.fechaClaveDestino).toBe('2026-12-15');

    // 4. Hora de dormir alcanzada (23:10 = 1390 min)
    const horaDormir = evaluarEstadoWindDown(1390, fecha, PLAN_SUENO_DEFAULT);
    expect(horaDormir.fase).toBe('HORA_DORMIR');
    expect(horaDormir.minutosHastaDormir).toBe(0);
    expect(horaDormir.etiquetaCompacta).toBe('Dormir ya');
    expect(horaDormir.fechaClaveDestino).toBe('2026-12-15');
  });

  it('maneja cruce de medianoche (00:30 / 00:20) sin minutos negativos', () => {
    const fechaViernes = '2026-12-18'; // Mañana es sábado (S-D)
    const cfgCruce = {
      ...PLAN_SUENO_DEFAULT,
      sd_hora_dormir: '00:30',
      wind_down_min: 30
    };
    // 23:55 = 1435 min -> faltan 35m para 00:30 (1470 min) -> aún DIA
    const a2355 = evaluarEstadoWindDown(23 * 60 + 55, fechaViernes, cfgCruce);
    expect(a2355.fase).toBe('DIA');
    expect(a2355.minutosHastaDormir).toBe(35);

    // 23:59 = 1439 min con horaDormir = 00:20 (1460 min) -> faltan 21m -> WIND_DOWN
    const a2359 = evaluarEstadoWindDown(23 * 60 + 59, fechaViernes, {
      ...PLAN_SUENO_DEFAULT,
      sd_hora_dormir: '00:20',
      wind_down_min: 30
    });
    expect(a2359.fase).toBe('WIND_DOWN');
    expect(a2359.minutosHastaDormir).toBe(21);
    expect(a2359.etiquetaCompacta).toBe('Wind-down 21m');
  });

  it('integra obtenerFinJornadaConWindDownDecimal con evaluarCargaDiariaCockpit', () => {
    const itemsMock: DailyScheduleItem[] = [
      {
        id: 't-1',
        codigoLegado: 'TAR-001',
        tipo: 'TAREA',
        titulo: 'Revision sprint',
        subtitulo: 'PMO',
        fecha: '2026-12-14',
        horaInicio: '19:00',
        horaFin: '21:00',
        duracionMinutos: 120,
        completado: false,
        estadoRitmo: 'PROXIMO',
        prioridad: 'Q1',
        raw: {}
      } as unknown as DailyScheduleItem
    ];

    // 22:30 - 30m wind_down = 22.0h
    const fin2230 = obtenerFinJornadaConWindDownDecimal('2026-12-14', {
      ...PLAN_SUENO_DEFAULT,
      lv_hora_dormir: '22:30',
      wind_down_min: 30
    });
    expect(fin2230).toBe(22);

    const carga1 = evaluarCargaDiariaCockpit(itemsMock, 19 * 60, fin2230);
    expect(carga1.horasRestantesUtiles).toBe(3);
    expect(carga1.horasPendientes).toBe(2);
    expect(Number.isFinite(carga1.horasRestantesUtiles)).toBe(true);

    // 00:30 - 30m wind_down = 24.0h
    const fin0030 = obtenerFinJornadaConWindDownDecimal('2026-12-18', {
      ...PLAN_SUENO_DEFAULT,
      sd_hora_dormir: '00:30',
      wind_down_min: 30
    });
    expect(fin0030).toBe(24);

    const carga2 = evaluarCargaDiariaCockpit(itemsMock, 19 * 60, fin0030);
    expect(carga2.horasRestantesUtiles).toBe(5);
    expect(carga2.nivel).toBe('HOLGADO');
  });
});
