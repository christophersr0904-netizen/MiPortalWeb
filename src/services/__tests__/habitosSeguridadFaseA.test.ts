import { describe, it, expect } from 'vitest';
import {
  sanitizarActividadPayload,
  sanitizarMetaPlanPayload,
  sanitizarVinculoPayload
} from '../syncPayloadSanitizer';
import { calcularProgresoBimodal } from '../metasService';
import type {
  ActividadPersonal,
  MetaPlanRecord,
  HabitoMetaVinculo
} from '../../types';

const AUTH_UUID = '11111111-2222-3333-4444-555555555555';
const DEFAULT_UUID = '00000000-0000-0000-0000-000000000001';
const ACT_UUID = 'aaaaaaaa-1111-2222-3333-444444444444';
const META_UUID = 'bbbbbbbb-1111-2222-3333-444444444444';

describe('REQ-HABITOS-11 Fase A — Seguridad Crítica de Hábitos, Metas y Sueño', () => {
  it('sanitizarActividadPayload prioriza userId autenticado sobre DEFAULT_USER_ID y acota duracion_horas <= 99.99', () => {
    const raw: ActividadPersonal = {
      id: ACT_UUID,
      user_id: DEFAULT_UUID,
      codigo_legado: 'ACT-001',
      nombre_actividad: 'Entrenamiento Diario',
      tipo_compromiso: 'HABITUAL',
      categoria_vida: 'SALUD_DEPORTE',
      estado: '02_Por_Hacer',
      racha_actual: Number.POSITIVE_INFINITY,
      fecha_programada: '2026-12-24',
      hora_inicio: '07:00',
      duracion_horas: 250.5,
      agendado_calendar: 'No',
      meta_objetivo_total: Number.POSITIVE_INFINITY,
      valor_acumulado_actual: -45,
      meta_diaria_estandar: Number.NaN,
      nivel_rescate_minimo: -10,
      monto_gasto_asociado: Number.POSITIVE_INFINITY,
      version: Number.NaN,
      updated_at: '2026-12-24T12:00:00.000Z',
      sync_status: 'pending'
    };

    const payload = sanitizarActividadPayload(raw, AUTH_UUID);
    expect(payload.user_id).toBe(AUTH_UUID);
    expect(payload.duracion_horas).toBe(99.99);
    expect(payload.meta_objetivo_total).toBe(0);
    expect(payload.valor_acumulado_actual).toBe(0);
    expect(payload.meta_diaria_estandar).toBe(0);
    expect(payload.nivel_rescate_minimo).toBe(0);
    expect(payload.monto_gasto_asociado).toBe(0);
    expect(payload.racha_actual).toBe(0);
    expect(payload.version).toBe(1);

    const negDur = sanitizarActividadPayload(
      { ...raw, duracion_horas: -5 },
      AUTH_UUID
    );
    expect(negDur.duracion_horas).toBe(0);

    const infDur = sanitizarActividadPayload(
      { ...raw, duracion_horas: Number.POSITIVE_INFINITY },
      AUTH_UUID
    );
    expect(infDur.duracion_horas).toBe(1.0);
  });

  it('sanitizarMetaPlanPayload preserva peso_hitos_pct: 0 y peso_habitos_pct: 100 sin convertir 0 en 50', () => {
    const raw: MetaPlanRecord = {
      id: META_UUID,
      user_id: DEFAULT_UUID,
      codigo_legado: 'MET-001',
      nombre_meta: 'Leer 24 libros',
      categoria_vida: 'SALUD_DEPORTE',
      tipo_meta: 'CUANTITATIVA',
      tipo_enfoque: 'META_FINITA',
      unidad_medida: 'libros',
      meta_objetivo_total: 24,
      valor_acumulado_actual: 6,
      nivel_rescate_minimo: 1,
      peso_hitos_pct: 0,
      peso_habitos_pct: 100,
      fecha_inicio: '2026-01-01',
      fecha_fin: '2026-12-31',
      estado: '02_En_Curso',
      version: 1,
      updated_at: '2026-12-24T12:00:00.000Z',
      sync_status: 'pending'
    };

    const payload = sanitizarMetaPlanPayload(raw, AUTH_UUID);
    expect(payload.user_id).toBe(AUTH_UUID);
    expect(payload.peso_hitos_pct).toBe(0);
    expect(payload.peso_habitos_pct).toBe(100);
  });

  it('sanitizarVinculoPayload preserva peso_contribucion_pct: 0 y neutraliza factor_conversion negativo o Infinity', () => {
    const raw: HabitoMetaVinculo = {
      id: 'cccccccc-1111-2222-3333-444444444444',
      user_id: DEFAULT_UUID,
      habito_id: ACT_UUID,
      meta_id: META_UUID,
      modo_computo: 'VOLUMEN_DIRECTO',
      factor_conversion: -3.5,
      peso_contribucion_pct: 0,
      meta_volumen_esperada: Number.POSITIVE_INFINITY,
      updated_at: '2026-12-24T12:00:00.000Z',
      sync_status: 'pending'
    };

    const habMap = new Map<string, string>([[ACT_UUID, ACT_UUID]]);
    const metaMap = new Map<string, string>([[META_UUID, META_UUID]]);

    const payloadNeg = sanitizarVinculoPayload(raw, habMap, metaMap, AUTH_UUID);
    expect(payloadNeg.user_id).toBe(AUTH_UUID);
    expect(payloadNeg.peso_contribucion_pct).toBe(0);
    expect(payloadNeg.factor_conversion).toBe(0);
    expect(payloadNeg.meta_volumen_esperada).toBe(0);

    const payloadInf = sanitizarVinculoPayload(
      { ...raw, factor_conversion: Number.POSITIVE_INFINITY },
      habMap,
      metaMap,
      AUTH_UUID
    );
    expect(payloadInf.factor_conversion).toBe(1.0);
  });

  it('calcularProgresoBimodal maneja NaN, Infinity y negativos sin devolver NaN ni valores fuera de [0, 100]', () => {
    const meta: MetaPlanRecord = {
      id: META_UUID,
      user_id: AUTH_UUID,
      codigo_legado: 'MET-002',
      nombre_meta: 'Meta Robusta',
      categoria_vida: 'SALUD_DEPORTE',
      tipo_meta: 'CUANTITATIVA',
      unidad_medida: 'km',
      meta_objetivo_total: Number.POSITIVE_INFINITY,
      valor_acumulado_actual: -20,
      nivel_rescate_minimo: 0,
      peso_hitos_pct: Number.NaN,
      peso_habitos_pct: -50,
      fecha_inicio: '2026-01-01',
      estado: '02_En_Curso',
      version: 1,
      updated_at: '2026-12-24T12:00:00.000Z',
      sync_status: 'synced'
    };

    const res = calcularProgresoBimodal(meta, [], []);
    expect(Number.isFinite(res.avanceHitosPct)).toBe(true);
    expect(Number.isFinite(res.avanceHabitosPct)).toBe(true);
    expect(Number.isFinite(res.progresoGlobalPct)).toBe(true);
    expect(res.progresoGlobalPct).toBeGreaterThanOrEqual(0);
    expect(res.progresoGlobalPct).toBeLessThanOrEqual(100);
  });
});
