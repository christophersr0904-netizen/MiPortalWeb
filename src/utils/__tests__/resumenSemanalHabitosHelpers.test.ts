import { describe, expect, it } from 'vitest';
import type { ActividadPersonal, HabitoLogRecord } from '../../types';
import { calcularResumenSemanalHabitos } from '../resumenSemanalHabitosHelpers';

function crearHabito(overrides: Partial<ActividadPersonal> = {}): ActividadPersonal {
  return {
    id: 'hab-1',
    user_id: 'user-1',
    codigo_legado: 'ACT-001',
    nombre_actividad: 'Leer 20 min',
    tipo_compromiso: 'HABITUAL',
    categoria_vida: 'DESARROLLO_ESTUDIO',
    estado: '02_Por_Hacer',
    racha_actual: 0,
    fecha_programada: '2026-06-10',
    duracion_horas: 0.5,
    agendado_calendar: 'No',
    frecuencia_ciclo: 'DIARIA',
    updated_at: '2026-06-10T00:00:00.000Z',
    version: 1,
    sync_status: 'synced',
    ...overrides
  };
}

function crearLog(habitoId: string, fechaRegistro: string, id: string): HabitoLogRecord {
  return {
    id,
    user_id: 'user-1',
    habito_id: habitoId,
    fecha_registro: fechaRegistro,
    completado: true,
    updated_at: `${fechaRegistro}T10:00:00.000Z`,
    sync_status: 'synced'
  };
}

describe('REQ-HABITOS-05 — calcularResumenSemanalHabitos', () => {
  const HOY = '2026-06-10';

  it('protege contra división por cero cuando no hay hábitos ni logs', () => {
    const res = calcularResumenSemanalHabitos([], [], HOY);
    expect(res.consistenciaSemanalPct).toBe(0);
    expect(res.totalCheckinsSemana).toBe(0);
    expect(res.habitosEnRiesgo).toEqual([]);
    expect(res.rachaMasFuerte).toBeNull();
    expect(res.tasaRecuperacionPct).toBe(0);
  });

  it('calcula consistenciaSemanalPct y totalCheckinsSemana acotados estrictamente a los últimos 7 días', () => {
    const habitos: ActividadPersonal[] = [
      crearHabito({ id: 'h1', nombre_actividad: 'Correr', racha_actual: 7 }),
      crearHabito({ id: 'h2', nombre_actividad: 'Meditar', racha_actual: 2 })
    ];

    const logs: HabitoLogRecord[] = [
      // Dentro de ventana (2026-06-04 .. 2026-06-10): 7 check-ins en 14 posibles = 50%
      crearLog('h1', '2026-06-04', 'l1'),
      crearLog('h1', '2026-06-05', 'l2'),
      crearLog('h1', '2026-06-06', 'l3'),
      crearLog('h1', '2026-06-07', 'l4'),
      crearLog('h1', '2026-06-08', 'l5'),
      crearLog('h2', '2026-06-09', 'l6'),
      crearLog('h2', '2026-06-10', 'l7'),
      // Fuera de ventana (8 días atrás): debe ser ignorado
      crearLog('h1', '2026-06-01', 'l-old')
    ];

    const res = calcularResumenSemanalHabitos(habitos, logs, HOY);
    expect(res.totalCheckinsSemana).toBe(7);
    expect(res.consistenciaSemanalPct).toBe(50);
    expect(res.rachaMasFuerte).toEqual({ nombre: 'Correr', racha: 7 });
  });

  it('detecta y ordena habitosEnRiesgo excluyendo hábitos cumplidos consistentemente', () => {
    const habitos: ActividadPersonal[] = [
      crearHabito({ id: 'constante', nombre_actividad: 'Inglés', racha_actual: 12 }),
      crearHabito({ id: 'riesgo-cero-alta', nombre_actividad: 'Gimnasio', racha_actual: 9 }),
      crearHabito({ id: 'riesgo-cero-baja', nombre_actividad: 'Diario', racha_actual: 0 }),
      crearHabito({ id: 'riesgo-uno', nombre_actividad: 'Estirar', racha_actual: 3 }),
      crearHabito({ id: 'riesgo-extra', nombre_actividad: 'Caminar', racha_actual: 1 })
    ];

    const logs: HabitoLogRecord[] = [
      // 'constante' tiene 3 check-ins -> NO está en riesgo
      crearLog('constante', '2026-06-08', 'c1'),
      crearLog('constante', '2026-06-09', 'c2'),
      crearLog('constante', '2026-06-10', 'c3'),
      // 'riesgo-uno' tiene 1 check-in -> sí en riesgo, pero detrás de los de 0 check-ins
      crearLog('riesgo-uno', '2026-06-09', 'r1')
    ];

    const res = calcularResumenSemanalHabitos(habitos, logs, HOY);

    expect(res.habitosEnRiesgo.map((h) => h.id)).toEqual([
      'riesgo-cero-alta',
      'riesgo-extra',
      'riesgo-cero-baja'
    ]);
    expect(res.habitosEnRiesgo.some((h) => h.id === 'constante')).toBe(false);
    expect(res.rachaMasFuerte).toEqual({ nombre: 'Inglés', racha: 12 });
  });
});
