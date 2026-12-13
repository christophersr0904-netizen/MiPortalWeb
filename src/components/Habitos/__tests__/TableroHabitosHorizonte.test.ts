import { describe, it, expect } from 'vitest';
import {
  HORIZONTE_HABITOS_DEFAULT,
  coincideActividadConHorizonte
} from '../TableroHabitos';
import type { ActividadPersonal } from '../../../types';

const HOY_ISO = '2026-12-13'; // Domingo
const SEMANA_ACTUAL = [
  '2026-12-07',
  '2026-12-08',
  '2026-12-09',
  '2026-12-10',
  '2026-12-11',
  '2026-12-12',
  '2026-12-13'
];

function crearActividad(overrides: Partial<ActividadPersonal>): ActividadPersonal {
  return {
    id: 'act-1',
    user_id: '00000000-0000-0000-0000-000000000001',
    codigo_legado: 'ACT-001',
    nombre_actividad: 'Actividad prueba',
    categoria_vida: 'SALUD_DEPORTE',
    tipo_compromiso: 'PUNTUAL',
    frecuencia_ciclo: 'NINGUNA',
    fecha_programada: HOY_ISO,
    hora_inicio: '08:00',
    duracion_horas: 1,
    racha_actual: 0,
    estado: '01_Backlog',
    agendado_calendar: 'No',
    updated_at: '2026-12-13T08:00:00.000Z',
    sync_status: 'synced',
    version: 1,
    ...overrides
  };
}

describe('TableroHabitos horizonte por defecto HOY (REQ-HABITOS-10)', () => {
  it('inicializa el horizonte por defecto en HOY', () => {
    expect(HORIZONTE_HABITOS_DEFAULT).toBe('HOY');
  });

  it('en HOY incluye actividades de hoy, recurrentes que aplican hoy y vencidas reales con fecha válida', () => {
    const puntualHoy = crearActividad({
      id: 'act-hoy',
      tipo_compromiso: 'PUNTUAL',
      fecha_programada: HOY_ISO
    });

    const recurrenteHoy = crearActividad({
      id: 'act-rec',
      tipo_compromiso: 'HABITUAL',
      frecuencia_ciclo: 'DIARIA',
      regla_repeticion: 'FREQ=DAILY;INTERVAL=1',
      fecha_programada: '2026-12-01'
    });

    const vencidaReal = crearActividad({
      id: 'act-mora',
      tipo_compromiso: 'PUNTUAL',
      fecha_programada: '2026-12-10'
    });

    expect(coincideActividadConHorizonte(puntualHoy, 'HOY', HOY_ISO, SEMANA_ACTUAL)).toBe(true);
    expect(coincideActividadConHorizonte(recurrenteHoy, 'HOY', HOY_ISO, SEMANA_ACTUAL)).toBe(true);
    expect(coincideActividadConHorizonte(vencidaReal, 'HOY', HOY_ISO, SEMANA_ACTUAL)).toBe(true);
  });

  it('en HOY excluye puntuales sin fecha y futuras, pero las incluye en SEMANA o TODOS', () => {
    const puntualSinFecha = crearActividad({
      id: 'act-sin-fecha',
      tipo_compromiso: 'PUNTUAL',
      fecha_programada: ''
    });

    const puntualFuturaEstaSemana = crearActividad({
      id: 'act-futura-semana',
      tipo_compromiso: 'PUNTUAL',
      fecha_programada: '2026-12-12' // dentro de SEMANA_ACTUAL pero no futura; probemos con lunes 2026-12-07 y futura 2026-12-11 usando ref lunes
    });

    const puntualFutura = crearActividad({
      id: 'act-futura',
      tipo_compromiso: 'PUNTUAL',
      fecha_programada: '2026-12-20'
    });

    // Sin fecha: excluida en HOY y SEMANA, incluida en TODOS
    expect(coincideActividadConHorizonte(puntualSinFecha, 'HOY', HOY_ISO, SEMANA_ACTUAL)).toBe(false);
    expect(coincideActividadConHorizonte(puntualSinFecha, 'SEMANA', HOY_ISO, SEMANA_ACTUAL)).toBe(false);
    expect(coincideActividadConHorizonte(puntualSinFecha, 'TODOS', HOY_ISO, SEMANA_ACTUAL)).toBe(true);

    // Futura lejana: excluida en HOY y SEMANA, incluida en TODOS
    expect(coincideActividadConHorizonte(puntualFutura, 'HOY', HOY_ISO, SEMANA_ACTUAL)).toBe(false);
    expect(coincideActividadConHorizonte(puntualFutura, 'SEMANA', HOY_ISO, SEMANA_ACTUAL)).toBe(false);
    expect(coincideActividadConHorizonte(puntualFutura, 'TODOS', HOY_ISO, SEMANA_ACTUAL)).toBe(true);

    // Futura dentro de la misma semana (ref lunes 2026-12-07, actividad el sábado 2026-12-12)
    expect(coincideActividadConHorizonte(puntualFuturaEstaSemana, 'HOY', '2026-12-07', SEMANA_ACTUAL)).toBe(false);
    expect(coincideActividadConHorizonte(puntualFuturaEstaSemana, 'SEMANA', '2026-12-07', SEMANA_ACTUAL)).toBe(true);
    expect(coincideActividadConHorizonte(puntualFuturaEstaSemana, 'TODOS', '2026-12-07', SEMANA_ACTUAL)).toBe(true);
  });
});
