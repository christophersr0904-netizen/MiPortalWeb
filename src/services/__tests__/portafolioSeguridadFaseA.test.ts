import { describe, it, expect } from 'vitest';
import {
  sanitizarProyectoPayload,
  sanitizarHitoPayload,
  sanitizarDecisionTradeOffPayload,
  sanitizarRiesgoProyectoPayload,
  sanitizarProyectoRelacionPayload,
  sanitizarTareaProyectoVinculoPayload
} from '../syncPayloadSanitizer';
import {
  autoBalancearPesosTradeOff,
  sugerirSaludProyecto
} from '../../utils/revisionSemanalHelpers';
import type {
  ProyectoRecord,
  HitoWbsRecord,
  DecisionTradeOffRecord,
  RiesgoProyectoRecord,
  ProyectoRelacionRecord,
  TareaProyectoVinculoRecord
} from '../../types';

const AUTH_UUID = '11111111-2222-3333-4444-555555555555';
const DEFAULT_UUID = '00000000-0000-0000-0000-000000000001';
const PROY_UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const PROY_DEST_UUID = 'ffffffff-1111-2222-3333-444444444444';
const TAREA_UUID = '12345678-1111-2222-3333-444444444444';

describe('REQ-PORTAFOLIO-13 Fase A — Seguridad, RLS y Blindaje Numérico', () => {
  it('sanitizarProyectoPayload prioriza userId autenticado sobre DEFAULT_USER_ID y neutraliza NaN/Infinity/negativos', () => {
    const raw: ProyectoRecord = {
      id: PROY_UUID,
      user_id: DEFAULT_UUID,
      codigo_legado: 'PRY-001',
      nombre_proyecto: 'Proyecto Seguridad',
      tipo_iniciativa: 'Proyecto',
      estado_proyecto: '02_En_Curso',
      moneda_base: 'PEN',
      presupuesto_tope: Number.NaN,
      costo_ejecutado_real_pen: Number.POSITIVE_INFINITY,
      costo_ejecutado_real_usd: -500,
      avance_real_pct: 180,
      fecha_inicio_plan: '2026-12-01',
      fecha_fin_plan: '2026-12-31',
      sync_status: 'pending',
      updated_at: '2026-12-24T12:00:00.000Z'
    };

    const payload = sanitizarProyectoPayload(raw, AUTH_UUID);
    expect(payload.user_id).toBe(AUTH_UUID);
    expect(payload.presupuesto_tope).toBe(0);
    expect(payload.costo_ejecutado_real_pen).toBe(0);
    expect(payload.costo_ejecutado_real_usd).toBe(0);
    expect(payload.avance_real_pct).toBe(100);
  });

  it('sanitizarHitoPayload prioriza userId autenticado y acota campos numéricos finitos', () => {
    const raw: HitoWbsRecord = {
      id: 'bbbbbbbb-cccc-dddd-eeee-ffffffffffff',
      user_id: DEFAULT_UUID,
      codigo_legado: 'HIT-001',
      proyecto_id: PROY_UUID,
      tipo_elemento_wbs: 'PAQUETE_TRABAJO',
      wbs_code: '1.1',
      fase_asociada: 'Ejecucion',
      nombre_elemento: 'Entregable Crítico',
      estado: '01_Pendiente',
      peso_pct: Number.POSITIVE_INFINITY,
      presupuesto_asignado: Number.NaN,
      fecha_limite: '2026-12-31',
      version: 1,
      sync_status: 'pending',
      updated_at: '2026-12-24T12:00:00.000Z'
    };

    const proyectoUuidMap = new Map<string, string>([[PROY_UUID, PROY_UUID]]);
    const payload = sanitizarHitoPayload(raw, proyectoUuidMap, AUTH_UUID);
    expect(payload.user_id).toBe(AUTH_UUID);
    expect(payload.peso_ponderado_pct).toBe(0);
    expect(payload.presupuesto_asignado).toBe(0);
  });

  it('sanitizarDecisionTradeOffPayload acota score_ganador a [0, 99.99] y normaliza user_id', () => {
    const base: DecisionTradeOffRecord = {
      id: 'cccccccc-dddd-eeee-ffff-111111111111',
      user_id: DEFAULT_UUID,
      codigo_legado: 'DTO-001',
      proyecto_id: PROY_UUID,
      titulo_decision: 'Elección de Arquitectura',
      arquetipo_activo: 'ESTRATEGIA',
      criterios_json: [],
      alternativas_json: [],
      matriz_evaluacion_json: {},
      alternativa_recomendada: 'Opción A',
      score_ganador: 150.75,
      estado_decision: 'Aprobada',
      fecha_registro: '2026-12-24T12:00:00.000Z',
      fecha_decision: '2026-12-24',
      created_at: '2026-12-24T12:00:00.000Z',
      updated_at: '2026-12-24T12:00:00.000Z'
    };

    const overflow = sanitizarDecisionTradeOffPayload(base, PROY_UUID, AUTH_UUID);
    expect(overflow.user_id).toBe(AUTH_UUID);
    expect(overflow.score_ganador).toBe(99.99);

    const nanScore = sanitizarDecisionTradeOffPayload(
      { ...base, score_ganador: Number.NaN, puntaje_ganador: Number.POSITIVE_INFINITY },
      PROY_UUID,
      AUTH_UUID
    );
    expect(nanScore.score_ganador).toBeNull();

    const negativeScore = sanitizarDecisionTradeOffPayload(
      { ...base, score_ganador: -12.5 },
      PROY_UUID
    );
    expect(negativeScore.user_id).toBe(DEFAULT_UUID);
    expect(negativeScore.score_ganador).toBe(0);
  });

  it('sanitizers de tablas hijas de Portafolio normalizan user_id autenticado correctamente', () => {
    const riesgo: RiesgoProyectoRecord = {
      id: 'dddddddd-eeee-ffff-1111-222222222222',
      user_id: DEFAULT_UUID,
      codigo_legado: 'RSG-001',
      proyecto_id: PROY_UUID,
      titulo: 'Retraso proveedor',
      probabilidad: 'ALTA',
      impacto: 'ALTO',
      estado: 'ACTIVO',
      created_at: '2026-12-24T12:00:00.000Z',
      updated_at: '2026-12-24T12:00:00.000Z'
    };
    expect(sanitizarRiesgoProyectoPayload(riesgo, PROY_UUID, AUTH_UUID).user_id).toBe(AUTH_UUID);

    const relacion: ProyectoRelacionRecord = {
      id: 'eeeeeeee-ffff-1111-2222-333333333333',
      user_id: DEFAULT_UUID,
      proyecto_origen_id: PROY_UUID,
      proyecto_destino_id: PROY_DEST_UUID,
      tipo_relacion: 'DEPENDE_DE',
      created_at: '2026-12-24T12:00:00.000Z',
      updated_at: '2026-12-24T12:00:00.000Z'
    };
    expect(
      sanitizarProyectoRelacionPayload(relacion, PROY_UUID, PROY_DEST_UUID, AUTH_UUID).user_id
    ).toBe(AUTH_UUID);

    const vinculo: TareaProyectoVinculoRecord = {
      id: 'ffffffff-1111-2222-3333-444444444444',
      user_id: DEFAULT_UUID,
      tarea_id: TAREA_UUID,
      proyecto_id: PROY_UUID,
      proyecto_codigo: 'PRY-001',
      created_at: '2026-12-24T12:00:00.000Z',
      updated_at: '2026-12-24T12:00:00.000Z'
    };
    expect(
      sanitizarTareaProyectoVinculoPayload(vinculo, TAREA_UUID, PROY_UUID, AUTH_UUID).user_id
    ).toBe(AUTH_UUID);
  });

  it('autoBalancearPesosTradeOff maneja Infinity y NaN sin producir NaN y sumando exactamente 100', () => {
    const balanceados = autoBalancearPesosTradeOff([
      { id: 'c1', nombre: 'Costo', peso: Number.POSITIVE_INFINITY },
      { id: 'c2', nombre: 'Tiempo', peso: Number.NaN },
      { id: 'c3', nombre: 'Calidad', peso: -10 }
    ]);

    expect(balanceados).toHaveLength(3);
    for (const item of balanceados) {
      expect(Number.isFinite(item.peso)).toBe(true);
      expect(item.peso).toBeGreaterThanOrEqual(0);
    }
    const suma = balanceados.reduce((acc, item) => acc + item.peso, 0);
    expect(suma).toBe(100);
  });

  it('sugerirSaludProyecto maneja cpi NaN, spi Infinity y valores <= 0 de forma segura', () => {
    const res = sugerirSaludProyecto({
      spi: Number.POSITIVE_INFINITY,
      cpi: Number.NaN,
      hitosVencidos: 0,
      riesgosAltosActivos: 0,
      burnPct: Number.NaN
    });

    expect(res.salud).toBe('VERDE');
    expect(res.motivos.join(' ')).not.toContain('NaN');
    expect(res.motivos.join(' ')).not.toContain('Infinity');

    const resCero = sugerirSaludProyecto({
      spi: 0,
      cpi: -1,
      hitosVencidos: 0,
      riesgosAltosActivos: 0,
      burnPct: 50
    });
    expect(resCero.salud).toBe('VERDE');
  });
});
