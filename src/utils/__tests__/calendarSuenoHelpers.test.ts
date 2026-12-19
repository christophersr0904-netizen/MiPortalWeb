import { describe, it, expect } from 'vitest';
import {
  construirEventosSiestaCalendario,
  construirFranjasSuenoCalendario,
  detectarSolapamientoConSueno,
  obtenerLimitesJornadaDesdeSueno,
  siestasAIntervalosBloqueados
} from '../calendarSuenoHelpers';
import { calcularHuecosLibresDia } from '../calendarHuecosHelpers';
import { calcularCargaDiariaPorFecha } from '../../hooks/useCalendarEngine';
import { PLAN_SUENO_DEFAULT } from '../suenoConfigHelpers';
import type { RegistroSuenoRecord, SiestaRecord } from '../../types';

describe('Integración de Descanso y Sueño en Calendario (REQ-SUENO-03)', () => {
  it('asigna AMANECER a D y NOCHE a D+1 incluyendo cambio de año local sin desfase UTC', () => {
    const mapa = new Map<string, RegistroSuenoRecord>();
    const franjas = construirFranjasSuenoCalendario(
      ['2026-12-31'],
      mapa,
      PLAN_SUENO_DEFAULT
    );
    const dia = franjas['2026-12-31'];
    expect(dia).toHaveLength(2);
    expect(dia[0]).toMatchObject({
      tramo: 'AMANECER',
      fechaDia: '2026-12-31',
      fechaClaveDestino: '2026-12-31',
      esPlan: true
    });
    expect(dia[1]).toMatchObject({
      tramo: 'NOCHE',
      fechaDia: '2026-12-31',
      fechaClaveDestino: '2027-01-01',
      esPlan: true
    });
  });

  it('calcula obtenerLimitesJornadaDesdeSueno en horario normal y con cruce de medianoche', () => {
    const normal = obtenerLimitesJornadaDesdeSueno('2026-12-14', null, null, {
      ...PLAN_SUENO_DEFAULT,
      lv_hora_despertar: '07:00',
      lv_hora_dormir: '23:00'
    });
    expect(normal.horaInicioJornada).toBe(420);
    expect(normal.horaFinJornada).toBe(1380);

    const cruce = obtenerLimitesJornadaDesdeSueno('2026-12-19', null, null, {
      ...PLAN_SUENO_DEFAULT,
      sd_hora_despertar: '07:30',
      sd_hora_dormir: '00:30'
    });
    expect(cruce.horaInicioJornada).toBe(450);
    expect(cruce.horaFinJornada).toBe(1440);
  });

  it('divide un hueco libre cuando existe una siesta en intervalosBloqueados', () => {
    const siestas: SiestaRecord[] = [
      { id: 's1', hora_inicio: '14:00', hora_fin: '15:30', duracion_min: 90, tipo: 'CICLO' }
    ];
    const huecos = calcularHuecosLibresDia([], {
      horaInicioJornada: 13 * 60,
      horaFinJornada: 17 * 60,
      duracionMinimaMin: 30,
      intervalosBloqueados: siestasAIntervalosBloqueados(siestas)
    });
    expect(huecos).toHaveLength(2);
    expect(huecos[0]).toMatchObject({ horaInicio: '13:00', horaFin: '14:00', duracionMinutos: 60 });
    expect(huecos[1]).toMatchObject({ horaInicio: '15:30', horaFin: '17:00', duracionMinutos: 90 });
  });

  it('detecta solapamientos con AMANECER, NOCHE y SIESTA, y retorna null cuando esta libre', () => {
    const franjas = construirFranjasSuenoCalendario(
      ['2026-12-14'],
      new Map(),
      PLAN_SUENO_DEFAULT
    )['2026-12-14'];
    const siestas: SiestaRecord[] = [
      { id: 's1', hora_inicio: '14:00', hora_fin: '14:20', duracion_min: 20, tipo: 'POWER_NAP' }
    ];

    expect(detectarSolapamientoConSueno('06:30', '07:30', franjas, siestas)?.tipo).toBe('AMANECER');
    expect(detectarSolapamientoConSueno('22:30', '23:30', franjas, siestas)?.tipo).toBe('NOCHE');
    expect(detectarSolapamientoConSueno('14:10', '15:00', franjas, siestas)?.tipo).toBe('SIESTA');
    expect(detectarSolapamientoConSueno('10:00', '11:30', franjas, siestas)).toBeNull();
  });

  it('ignora eventos sueno (siestas) en calcularCargaDiariaPorFecha', () => {
    const reg: RegistroSuenoRecord = {
      id: '66666666-6666-4666-8666-666666666666',
      user_id: '00000000-0000-0000-0000-000000000001',
      fecha_clave: '2026-12-14',
      hora_dormir: '23:00',
      hora_despertar: '07:00',
      duracion_real_min: 480,
      siestas_json: [
        { id: 's1', hora_inicio: '14:00', hora_fin: '15:30', duracion_min: 90, tipo: 'CICLO' }
      ],
      updated_at: '2026-12-14T16:00:00.000Z'
    };
    const eventosSiesta = construirEventosSiestaCalendario([reg], new Set(['2026-12-14']));
    expect(eventosSiesta).toHaveLength(1);
    expect(eventosSiesta[0].entidad).toBe('sueno');
    expect(eventosSiesta[0].allDay).toBe(false);

    const carga = calcularCargaDiariaPorFecha(['2026-12-14'], eventosSiesta, 8);
    expect(carga['2026-12-14'].horasComprometidas).toBe(0);
    expect(carga['2026-12-14'].porcentaje).toBe(0);
  });
});
