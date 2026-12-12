import { describe, expect, it } from 'vitest';
import type { ActividadPersonal } from '../../../types';
import { clasificarHabitosMiDia } from '../VistaMiDiaHabitosMovil';

function crearActividad(overrides: Partial<ActividadPersonal> = {}): ActividadPersonal {
  return {
    id: 'act-1',
    user_id: 'user-1',
    codigo_legado: 'ACT-001',
    categoria_vida: 'SALUD_DEPORTE',
    tipo_compromiso: 'HABITUAL',
    nombre_actividad: 'Actividad de prueba',
    frecuencia_ciclo: 'DIARIA',
    fecha_programada: '2026-06-10',
    duracion_horas: 0.5,
    estado: '02_Por_Hacer',
    racha_actual: 0,
    agendado_calendar: 'No',
    updated_at: '2026-06-10T00:00:00.000Z',
    version: 1,
    sync_status: 'synced',
    ...overrides
  };
}

describe('REQ-HABITOS-04 — clasificarHabitosMiDia (Vista Mi Día móvil)', () => {
  const HOY = '2026-06-10';

  it('clasifica correctamente por franja horaria (Mañana, Tarde, Noche, Madrugada y Cualquier Hora)', () => {
    const acts: ActividadPersonal[] = [
      crearActividad({ id: 'a-manana', nombre_actividad: 'Correr', hora_inicio: '07:30' }),
      crearActividad({ id: 'a-tarde', nombre_actividad: 'Leer', hora_inicio: '14:00' }),
      crearActividad({ id: 'a-noche', nombre_actividad: 'Meditar', hora_inicio: '21:00' }),
      crearActividad({ id: 'a-madrugada', nombre_actividad: 'Respiración', hora_inicio: '01:30' }),
      crearActividad({ id: 'a-libre', nombre_actividad: 'Hidratación', hora_inicio: '' })
    ];

    const res = clasificarHabitosMiDia(acts, HOY);

    expect(res.manana.map((a) => a.id)).toEqual(['a-manana']);
    expect(res.tarde.map((a) => a.id)).toEqual(['a-tarde']);
    expect(res.noche.map((a) => a.id)).toEqual(['a-madrugada', 'a-noche']);
    expect(res.cualquierHora.map((a) => a.id)).toEqual(['a-libre']);
    expect(res.completadosHoy).toHaveLength(0);
    expect(res.total).toBe(5);
    expect(res.completados).toBe(0);
    expect(res.porcentaje).toBe(0);
  });

  it('separa actividades completadas hoy en completadosHoy sin duplicarlas en ninguna franja pendiente', () => {
    const acts: ActividadPersonal[] = [
      crearActividad({
        id: 'hecho-manana',
        hora_inicio: '07:00',
        estado: '04_Completado',
        ultima_fecha_completado: HOY
      }),
      crearActividad({
        id: 'hecho-optimista',
        hora_inicio: '15:00',
        estado: '02_Por_Hacer'
      }),
      crearActividad({
        id: 'pendiente-tarde',
        hora_inicio: '16:00',
        estado: '02_Por_Hacer'
      }),
      crearActividad({
        id: 'pendiente-noche',
        hora_inicio: '20:30',
        estado: '02_Por_Hacer'
      })
    ];

    const res = clasificarHabitosMiDia(acts, HOY, { 'hecho-optimista': true });

    expect(res.completadosHoy.map((a) => a.id)).toEqual(['hecho-manana', 'hecho-optimista']);
    expect(res.manana).toHaveLength(0);
    expect(res.tarde.map((a) => a.id)).toEqual(['pendiente-tarde']);
    expect(res.noche.map((a) => a.id)).toEqual(['pendiente-noche']);
    expect(res.total).toBe(4);
    expect(res.completados).toBe(2);
    expect(res.porcentaje).toBe(50);
  });
});
