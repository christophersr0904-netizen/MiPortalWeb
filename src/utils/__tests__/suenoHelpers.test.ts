import { describe, it, expect } from 'vitest';
import {
  horaAMinutos,
  minutosAHora,
  calcularDuracionEntreHorasMin,
  calcularDesfaseHorarioMin,
  formatearDuracionHorasMin,
  obtenerRangoSemanaLunesADomingo,
  resolverRegistroEfectivoPorFecha,
  evaluarEstadoSueno,
  detectarAlertaSiestaTardia,
  calcularResumenSemanalSueno,
  calcularFranjasSuenoVisiblesEnDia
} from '../suenoHelpers';
import {
  PLAN_SUENO_DEFAULT,
  normalizarPlanSuenoConfig,
  obtenerPlanParaFecha,
  obtenerFinJornadaDecimal
} from '../suenoConfigHelpers';
import { sanitizarRegistroSuenoPayload } from '../../services/syncPayloadSanitizer';
import type { RegistroSuenoRecord, SiestaRecord } from '../../types';

describe('Motor puro de Sueño y Siestas (REQ-SUENO-01)', () => {
  it('calcula duración nocturna con cruce de medianoche y descuento de despertares', () => {
    expect(calcularDuracionEntreHorasMin('23:30', '07:00')).toBe(450);
    expect(calcularDuracionEntreHorasMin('00:30', '07:30')).toBe(420);
    expect(calcularDuracionEntreHorasMin('23:30', '07:00', 20)).toBe(430);
    expect(horaAMinutos('07:30')).toBe(450);
    expect(minutosAHora(450)).toBe('07:30');
    expect(formatearDuracionHorasMin(450)).toBe('7h 30m');
    expect(formatearDuracionHorasMin(-30, true)).toBe('-30m');
  });

  it('calcula desfases horarios circulares correctamente alrededor de medianoche', () => {
    expect(calcularDesfaseHorarioMin('23:30', '23:00')).toBe(30);
    expect(calcularDesfaseHorarioMin('00:30', '23:30')).toBe(60);
    expect(calcularDesfaseHorarioMin('22:45', '23:00')).toBe(-15);
    expect(calcularDesfaseHorarioMin('23:50', '00:10')).toBe(-20);
  });

  it('evalúa los 5 estados canónicos de evaluarEstadoSueno', () => {
    expect(evaluarEstadoSueno(480, 480).estado).toBe('OPTIMO');
    expect(evaluarEstadoSueno(465, 480).estado).toBe('OPTIMO');
    expect(evaluarEstadoSueno(435, 480).estado).toBe('NORMAL');
    expect(evaluarEstadoSueno(390, 480).estado).toBe('BAJO');
    expect(evaluarEstadoSueno(300, 480).estado).toBe('MUY_POCO');
    expect(evaluarEstadoSueno(0, 480).estado).toBe('SIN_REGISTRO');
    expect(evaluarEstadoSueno(null, 480).estado).toBe('SIN_REGISTRO');
  });

  it('detecta alerta de siesta tardía según umbral configurado', () => {
    const siestaTemprana: SiestaRecord[] = [
      { id: 's1', hora_inicio: '14:00', hora_fin: '14:25', duracion_min: 25, tipo: 'POWER_NAP' }
    ];
    const resTemprana = detectarAlertaSiestaTardia(siestaTemprana, '23:00', 360);
    expect(resTemprana.alerta).toBe(false);

    const siestaTardia: SiestaRecord[] = [
      { id: 's2', hora_inicio: '18:00', hora_fin: '18:45', duracion_min: 45, tipo: 'MANUAL' }
    ];
    const resTardia = detectarAlertaSiestaTardia(siestaTardia, '23:00', 360);
    expect(resTardia.alerta).toBe(true);
    expect(resTardia.siestaConflictiva?.id).toBe('s2');
    expect(resTardia.minutosAntesDeDormir).toBe(255);
  });

  it('calcula resumen semanal L-D con balance, toggle de siestas, regularidad y jetlag social', () => {
    // Semana del lunes 2026-12-14 al domingo 2026-12-20
    const rango = obtenerRangoSemanaLunesADomingo('2026-12-17');
    expect(rango).toHaveLength(7);
    expect(rango[0]).toBe('2026-12-14');
    expect(rango[6]).toBe('2026-12-20');

    const registros: RegistroSuenoRecord[] = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        user_id: '00000000-0000-0000-0000-000000000001',
        fecha_clave: '2026-12-14', // Lunes (meta 480)
        hora_dormir: '23:00',
        hora_despertar: '06:30',
        duracion_real_min: 450,
        calidad_1_5: 4,
        energia_despertar_1_5: 4,
        siestas_json: [
          { id: 'n1', hora_inicio: '14:00', hora_fin: '14:30', duracion_min: 30, tipo: 'POWER_NAP' }
        ],
        updated_at: '2026-12-14T08:00:00.000Z'
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        user_id: '00000000-0000-0000-0000-000000000001',
        fecha_clave: '2026-12-19', // Sábado (meta 480: 23:30 -> 07:30)
        hora_dormir: '01:00',
        hora_despertar: '09:00',
        duracion_real_min: 480,
        calidad_1_5: 5,
        energia_despertar_1_5: 5,
        siestas_json: [],
        updated_at: '2026-12-19T09:30:00.000Z'
      }
    ];

    const conSiestas = calcularResumenSemanalSueno(registros, '2026-12-17', {
      ...PLAN_SUENO_DEFAULT,
      incluir_siestas_en_balance: true
    });
    expect(conSiestas.diasRegistrados).toBe(2);
    expect(conSiestas.totalSiestasMin).toBe(30);
    expect(conSiestas.balanceSemanalMin).toBe(0); // 450+30-480 + 480-480
    expect(conSiestas.deudaSemanalMin).toBe(0);
    expect(conSiestas.regularidadPct).toBeGreaterThanOrEqual(0);
    expect(conSiestas.regularidadPct).toBeLessThanOrEqual(100);
    expect(conSiestas.jetlagSocialMin).toBeGreaterThan(0);

    const sinSiestas = calcularResumenSemanalSueno(registros, '2026-12-17', {
      ...PLAN_SUENO_DEFAULT,
      incluir_siestas_en_balance: false
    });
    expect(sinSiestas.balanceSemanalMin).toBe(-30);
    expect(sinSiestas.deudaSemanalMin).toBe(30);

    // LWW deduplicación por fecha_clave
    const duplicado: RegistroSuenoRecord = {
      ...registros[0],
      id: '33333333-3333-4333-8333-333333333333',
      duracion_real_min: 470,
      updated_at: '2026-12-14T10:00:00.000Z'
    };
    const mapa = resolverRegistroEfectivoPorFecha([registros[0], duplicado]);
    expect(mapa.get('2026-12-14')?.duracion_real_min).toBe(470);
  });

  it('resuelve plan L-V vs S-D y fin de jornada decimal incluyendo cruce de medianoche', () => {
    const cfg = normalizarPlanSuenoConfig({
      lv_hora_dormir: '23:00',
      lv_hora_despertar: '07:00',
      sd_hora_dormir: '00:30',
      sd_hora_despertar: '08:30'
    });
    const planLunes = obtenerPlanParaFecha('2026-12-14', cfg);
    expect(planLunes.esFinDeSemana).toBe(false);
    expect(planLunes.duracionMetaMin).toBe(480);
    expect(obtenerFinJornadaDecimal('2026-12-14', cfg)).toBe(23);

    const planSabado = obtenerPlanParaFecha('2026-12-19', cfg);
    expect(planSabado.esFinDeSemana).toBe(true);
    expect(obtenerFinJornadaDecimal('2026-12-19', cfg)).toBe(24.5);
  });

  it('calcula franjas visuales AMANECER y NOCHE dentro de [05:00, 23:59]', () => {
    const regHoy: RegistroSuenoRecord = {
      id: '44444444-4444-4444-8444-444444444444',
      user_id: '00000000-0000-0000-0000-000000000001',
      fecha_clave: '2026-12-14',
      hora_dormir: '23:15',
      hora_despertar: '06:45',
      duracion_real_min: 450,
      updated_at: '2026-12-14T07:00:00.000Z'
    };
    const franjas = calcularFranjasSuenoVisiblesEnDia('2026-12-14', regHoy, null, PLAN_SUENO_DEFAULT);
    expect(franjas).toHaveLength(2);
    expect(franjas[0]).toMatchObject({
      tipo: 'AMANECER',
      horaInicio: '05:00',
      horaFin: '06:45',
      esReal: true
    });
    expect(franjas[1]).toMatchObject({
      tipo: 'NOCHE',
      horaInicio: '23:00',
      horaFin: '23:59',
      esReal: false
    });
  });

  it('sanitiza payload de registros_sueno priorizando userIdActivo y excluyendo sync_status', () => {
    const userReal = '99999999-9999-4999-8999-999999999999';
    const raw: RegistroSuenoRecord = {
      id: '55555555-5555-4555-8555-555555555555',
      user_id: '00000000-0000-0000-0000-000000000001',
      fecha_clave: '2026-12-19',
      hora_dormir: '23:20',
      hora_despertar: '07:00',
      duracion_real_min: 460,
      despertares_min: 10,
      calidad_1_5: 4,
      energia_despertar_1_5: 5,
      etiquetas_contexto: ['CAFEINA_TARDE', 'LECTURA'],
      siestas_json: [
        { id: 's-1', hora_inicio: '15:00', hora_fin: '15:20', duracion_min: 20, tipo: 'POWER_NAP' }
      ],
      nota: 'Buen descanso',
      sync_status: 'pending',
      updated_at: '2026-12-19T07:10:00.000Z'
    };

    const payload = sanitizarRegistroSuenoPayload(raw, userReal);
    expect(payload.user_id).toBe(userReal);
    expect('sync_status' in payload).toBe(false);
    expect(payload.fecha_clave).toBe('2026-12-19');
    expect(payload.duracion_real_min).toBe(460);
    expect(payload.etiquetas_contexto).toEqual(['CAFEINA_TARDE', 'LECTURA']);
    expect(payload.siestas_json).toHaveLength(1);
  });
});
