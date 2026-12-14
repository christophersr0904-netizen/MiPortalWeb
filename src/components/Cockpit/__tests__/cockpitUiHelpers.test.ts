import { describe, it, expect } from 'vitest';
import {
  obtenerIdentificadoresWbs,
  resolverSiguienteTareaFoco,
  formatearTiempoInvertido,
  seleccionarTop3FocoDiario,
  calcularRangoHoraFinanciera,
  obtenerDiasRielSemana,
  calcularReprogramacionRapida,
  parsearGastoRapidoCockpit,
  calcularSiguienteFasePomodoro,
  fusionarHistorialPomodoroDiario,
  evaluarCargaDiariaCockpit,
  detectarProximoEventoCritico15m,
  construirUrlDeepLinkPortal
} from '../cockpitUiHelpers';
import type { DailyScheduleItem } from '../../../hooks/useDailySchedule';

function crearItemMock(overrides: Partial<DailyScheduleItem> = {}): DailyScheduleItem {
  return {
    id: 'tar-1',
    tipo: 'TAREA',
    codigoLegado: 'TAR-014',
    titulo: 'Implementar tablero',
    subtitulo: 'TAR-014 · PRO-002',
    fecha: '2026-11-11',
    horaInicio: '09:00',
    horaFin: '10:00',
    duracionMinutos: 60,
    completado: false,
    proyectoCodigo: 'PRO-002',
    estadoRitmo: 'PROXIMO_EN_ESPERA',
    raw: {
      id: 'tar-1',
      user_id: 'u1',
      codigo_legado: 'TAR-014',
      proyecto_codigo: 'PRO-002',
      hito_codigo: 'HIT-003',
      nombre_tarea_actividad: 'Implementar tablero',
      estado_tarea: '02_Por_Hacer',
      updated_at: '2026-11-11T00:00:00Z',
      sync_status: 'synced'
    },
    ...overrides
  };
}

describe('REQ-UI-33: Helpers ergonómicos y WBS del Daily Cockpit', () => {
  it('extrae jerarquía WBS completa TAR-XXX · HIT-XXX · PRO-XXX omitiendo UUIDs crudos', () => {
    const itemCompleto = crearItemMock();
    expect(obtenerIdentificadoresWbs(itemCompleto)).toEqual({
      codigo: 'TAR-014',
      hito: 'HIT-003',
      proyecto: 'PRO-002',
      textoLinea: 'TAR-014 · HIT-003 · PRO-002'
    });

    const itemSinHito = crearItemMock({
      raw: {
        id: 'tar-2',
        user_id: 'u1',
        codigo_legado: 'TAR-015',
        proyecto_codigo: 'PRO-005',
        hito_codigo: '123e4567-e89b-12d3-a456-426614174000',
        nombre_tarea_actividad: 'Revisar métricas',
        estado_tarea: '02_Por_Hacer',
        updated_at: '2026-11-11T00:00:00Z',
        sync_status: 'synced'
      },
      codigoLegado: 'TAR-015',
      proyectoCodigo: 'PRO-005'
    });
    expect(obtenerIdentificadoresWbs(itemSinHito).textoLinea).toBe('TAR-015 · PRO-005');
  });

  it('alterna cíclicamente entre tareas pendientes en modo foco', () => {
    const p1 = crearItemMock({ id: 't1', codigoLegado: 'TAR-001' });
    const p2 = crearItemMock({ id: 't2', codigoLegado: 'TAR-002' });
    const p3 = crearItemMock({ id: 't3', codigoLegado: 'TAR-003' });

    expect(resolverSiguienteTareaFoco([p1, p2, p3], null)?.id).toBe('t1');
    expect(resolverSiguienteTareaFoco([p1, p2, p3], 't1')?.id).toBe('t2');
    expect(resolverSiguienteTareaFoco([p1, p2, p3], 't3')?.id).toBe('t1');
    expect(resolverSiguienteTareaFoco([], 't1')).toBeNull();
  });

  it('formatea tiempo invertido en minutos y horas legibles para métricas tabulares', () => {
    expect(formatearTiempoInvertido(0)).toBe('0m');
    expect(formatearTiempoInvertido(45)).toBe('45m');
    expect(formatearTiempoInvertido(60)).toBe('1h');
    expect(formatearTiempoInvertido(135)).toBe('2h 15m');
  });

  it('REQ-COCKPIT-01: seleccionarTop3FocoDiario excluye completadas y prioriza 03_En_Proceso -> VENCIDO_PASADO -> es_mav -> P1..P4 -> horaInicio', () => {
    const completada = crearItemMock({ id: 'done', completado: true, estadoEntidad: '03_En_Proceso' });
    const p3Temprana = crearItemMock({ id: 'p3', prioridad: 'P3 Delegar', horaInicio: '08:00' });
    const p1Tarde = crearItemMock({ id: 'p1', prioridad: 'P1 Alta', horaInicio: '14:00' });
    const mavP2 = crearItemMock({
      id: 'mav',
      prioridad: 'P2 Media',
      horaInicio: '11:00',
      raw: {
        id: 'mav',
        user_id: 'u1',
        codigo_legado: 'TAR-MAV',
        nombre_tarea_actividad: 'Tarea MAV',
        estado_tarea: '02_Por_Hacer',
        es_mav: true,
        updated_at: '2026-12-14T00:00:00Z',
        sync_status: 'synced'
      }
    });
    const vencida = crearItemMock({ id: 'vencida', estadoRitmo: 'VENCIDO_PASADO', prioridad: 'P3 Delegar' });
    const enProceso = crearItemMock({ id: 'proc', estadoEntidad: '03_En_Proceso', prioridad: 'P4 Baja' });

    const top3 = seleccionarTop3FocoDiario([completada, p3Temprana, p1Tarde, mavP2, vencida, enProceso]);
    expect(top3.map((t) => t.id)).toEqual(['proc', 'vencida', 'mav']);

    // Sin enProceso/vencida/mav, desempata por P1..P4 y horaInicio
    const topPrio = seleccionarTop3FocoDiario([
      p3Temprana,
      crearItemMock({ id: 'p1-b', prioridad: 'P1 Alta', horaInicio: '15:00' }),
      crearItemMock({ id: 'p1-a', prioridad: 'P1 Alta', horaInicio: '09:30' }),
      crearItemMock({ id: 'p2', prioridad: 'P2 Media', horaInicio: '07:00' })
    ]);
    expect(topPrio.map((t) => t.id)).toEqual(['p1-a', 'p1-b', 'p2']);
  });

  it('REQ-COCKPIT-01: calcularRangoHoraFinanciera respeta hora_inicio válida, acota a 23:59 y aplica fallback', () => {
    expect(calcularRangoHoraFinanciera('14:15', '08:00', 30)).toEqual({
      horaInicio: '14:15',
      horaFin: '14:45'
    });
    expect(calcularRangoHoraFinanciera('23:45', '08:00', 30)).toEqual({
      horaInicio: '23:45',
      horaFin: '23:59'
    });
    expect(calcularRangoHoraFinanciera('', '10:00', 30)).toEqual({
      horaInicio: '10:00',
      horaFin: '10:30'
    });
    expect(calcularRangoHoraFinanciera('invalida', '08:00', 30)).toEqual({
      horaInicio: '08:00',
      horaFin: '08:30'
    });
  });

  it('REQ-COCKPIT-01: obtenerDiasRielSemana separa y contabiliza bloques por fecha en 7 días', () => {
    const items = [
      crearItemMock({ id: 'a', fecha: '2026-12-14' }),
      crearItemMock({ id: 'b', fecha: '2026-12-14' }),
      crearItemMock({ id: 'c', fecha: '2026-12-16' })
    ];
    const dias = obtenerDiasRielSemana(items, '2026-12-14');
    expect(dias).toHaveLength(7);
    expect(dias[0].fecha).toBe('2026-12-14');
    expect(dias[0].cantidad).toBe(2);
    expect(dias[1].fecha).toBe('2026-12-15');
    expect(dias[1].cantidad).toBe(0);
    expect(dias[2].fecha).toBe('2026-12-16');
    expect(dias[2].cantidad).toBe(1);
  });

  it('REQ-COCKPIT-02: calcularReprogramacionRapida maneja MANANA con cambio de año y MAS_1H con cruce de medianoche', () => {
    // MANANA conservando hora y cruzando fin de año sin deriva UTC
    expect(calcularReprogramacionRapida('2026-12-31', '14:30', 'MANANA')).toEqual({
      fecha: '2027-01-01',
      horaInicio: '14:30'
    });
    // MANANA sin hora válida aplica fallback 09:00
    expect(calcularReprogramacionRapida('2026-02-28', '', 'MANANA')).toEqual({
      fecha: '2026-03-01',
      horaInicio: '09:00'
    });
    // MAS_1H normal en el mismo día
    expect(calcularReprogramacionRapida('2026-12-14', '10:30', 'MAS_1H')).toEqual({
      fecha: '2026-12-14',
      horaInicio: '11:30'
    });
    // MAS_1H cruzando medianoche avanza 1 día calendario
    expect(calcularReprogramacionRapida('2026-12-31', '23:30', 'MAS_1H')).toEqual({
      fecha: '2027-01-01',
      horaInicio: '00:30'
    });
    // MAS_1H sin hora válida redondea a la siguiente hora entera local
    const ref1420 = new Date(2026, 11, 14, 14, 20, 0);
    expect(calcularReprogramacionRapida('2026-12-14', null, 'MAS_1H', ref1420)).toEqual({
      fecha: '2026-12-14',
      horaInicio: '15:00'
    });
  });

  it('REQ-COCKPIT-03: parsearGastoRapidoCockpit extrae descripción limpia y monto decimal válido', () => {
    expect(parsearGastoRapidoCockpit('Taxi 18.50')).toEqual({
      descripcion: 'Taxi',
      monto: 18.5
    });
    expect(parsearGastoRapidoCockpit('Almuerzo S/ 25,5')).toEqual({
      descripcion: 'Almuerzo',
      monto: 25.5
    });
    expect(parsearGastoRapidoCockpit('Café PEN 12')).toEqual({
      descripcion: 'Café',
      monto: 12
    });
    expect(parsearGastoRapidoCockpit('Solo texto sin monto')).toEqual({
      descripcion: 'Solo texto sin monto',
      monto: null
    });
    expect(parsearGastoRapidoCockpit('S/ 0')).toEqual({
      descripcion: 'S/ 0',
      monto: null
    });
  });

  it('REQ-COCKPIT-04: calcularSiguienteFasePomodoro alterna ciclos 1-3 a DESCANSO_CORTO, ciclo 4 a DESCANSO_LARGO y retorna a TRABAJO', () => {
    expect(calcularSiguienteFasePomodoro('TRABAJO', 0)).toEqual({
      siguienteFase: 'DESCANSO_CORTO',
      minutos: 5,
      nuevosCiclosCompletados: 1
    });
    expect(calcularSiguienteFasePomodoro('DESCANSO_CORTO', 1)).toEqual({
      siguienteFase: 'TRABAJO',
      minutos: 25,
      nuevosCiclosCompletados: 1
    });
    expect(calcularSiguienteFasePomodoro('TRABAJO', 2)).toEqual({
      siguienteFase: 'DESCANSO_CORTO',
      minutos: 5,
      nuevosCiclosCompletados: 3
    });
    expect(calcularSiguienteFasePomodoro('TRABAJO', 3)).toEqual({
      siguienteFase: 'DESCANSO_LARGO',
      minutos: 15,
      nuevosCiclosCompletados: 4
    });
    expect(calcularSiguienteFasePomodoro('DESCANSO_LARGO', 4)).toEqual({
      siguienteFase: 'TRABAJO',
      minutos: 25,
      nuevosCiclosCompletados: 4
    });
  });

  it('REQ-COCKPIT-04: fusionarHistorialPomodoroDiario toma el máximo local/remoto por fecha y recorta a maxDias', () => {
    const local = {
      '2026-12-14': { bloques: 3, minutos: 75, updatedAt: '2026-12-14T10:00:00Z' },
      '2026-12-12': { bloques: 2, minutos: 50, updatedAt: '2026-12-12T18:00:00Z' },
      '2026-12-10': { bloques: 1, minutos: 25, updatedAt: '2026-12-10T09:00:00Z' }
    };
    const remoto = {
      '2026-12-14': { bloques: 2, minutos: 90, updatedAt: '2026-12-14T11:00:00Z' },
      '2026-12-13': { bloques: 4, minutos: 100, updatedAt: '2026-12-13T15:00:00Z' }
    };

    const fusionado = fusionarHistorialPomodoroDiario(local, remoto, 3);
    expect(Object.keys(fusionado)).toEqual(['2026-12-14', '2026-12-13', '2026-12-12']);
    expect(fusionado['2026-12-14']).toEqual({
      bloques: 3,
      minutos: 90,
      updatedAt: '2026-12-14T11:00:00Z'
    });
    expect(fusionado['2026-12-13']).toEqual({
      bloques: 4,
      minutos: 100,
      updatedAt: '2026-12-13T15:00:00Z'
    });
  });

  it('REQ-COCKPIT-05: evaluarCargaDiariaCockpit detecta SOBRECARGA y sugiere diferir ítems de menor prioridad excluyendo En Proceso y MAV', () => {
    const enProc = crearItemMock({
      id: 'en-proc',
      estadoEntidad: '03_En_Proceso',
      prioridad: 'P4 Baja',
      duracionMinutos: 60
    });
    const mav = crearItemMock({
      id: 'mav',
      prioridad: 'P4 Baja',
      duracionMinutos: 60,
      raw: {
        id: 'mav',
        user_id: 'u1',
        codigo_legado: 'TAR-MAV',
        nombre_tarea_actividad: 'MAV',
        estado_tarea: '02_Por_Hacer',
        es_mav: true,
        updated_at: '2026-12-14T00:00:00Z',
        sync_status: 'synced'
      }
    });
    const p1 = crearItemMock({ id: 'p1', prioridad: 'P1 Alta', duracionMinutos: 60 });
    const p3 = crearItemMock({ id: 'p3', prioridad: 'P3 Delegar', duracionMinutos: 60 });
    const p4 = crearItemMock({ id: 'p4', prioridad: 'P4 Baja', duracionMinutos: 60 });

    // 20:00 (1200 min) -> 2h útiles hasta 22:00 vs 5h pendientes -> SOBRECARGA
    const evalCarga = evaluarCargaDiariaCockpit([enProc, mav, p1, p3, p4], 20 * 60, 22);
    expect(evalCarga.nivel).toBe('SOBRECARGA');
    expect(evalCarga.horasPendientes).toBe(5);
    expect(evalCarga.horasRestantesUtiles).toBe(2);
    expect(evalCarga.sugerenciasDiferir.map((i) => i.id)).toEqual(['p4', 'p3']);
  });

  it('REQ-COCKPIT-05: detectarProximoEventoCritico15m detecta el evento más cercano en 0..15m e ignora completados o fuera de ventana', () => {
    const completado = crearItemMock({ id: 'done', completado: true, horaInicio: '10:05' });
    const lejano = crearItemMock({ id: 'far', horaInicio: '10:30' });
    const pasado = crearItemMock({ id: 'past', horaInicio: '09:50' });
    const cercano = crearItemMock({ id: 'soon', horaInicio: '10:08' });
    const medio = crearItemMock({ id: 'mid', horaInicio: '10:15' });

    const alerta = detectarProximoEventoCritico15m(
      [completado, lejano, pasado, medio, cercano],
      10 * 60
    );
    expect(alerta?.item.id).toBe('soon');
    expect(alerta?.minutosFaltantes).toBe(8);

    expect(detectarProximoEventoCritico15m([completado, lejano, pasado], 10 * 60)).toBeNull();
  });

  it('REQ-COCKPIT-05: construirUrlDeepLinkPortal genera URLs deterministas para entidad y calendario', () => {
    expect(
      construirUrlDeepLinkPortal('https://miportalweb-aft.pages.dev/', {
        tipo: 'TAREA',
        codigo: 'TAR-042'
      })
    ).toBe('https://miportalweb-aft.pages.dev?openTipo=TAREA&openCodigo=TAR-042');

    expect(
      construirUrlDeepLinkPortal('https://miportalweb-aft.pages.dev', {
        tipo: 'CALENDARIO',
        fecha: '2026-12-15'
      })
    ).toBe('https://miportalweb-aft.pages.dev?openTipo=CALENDARIO&openFecha=2026-12-15');
  });
});

