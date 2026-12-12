import { describe, expect, it } from 'vitest';
import type { HitoPlanRecord, MetaPlanRecord } from '../../types';
import {
  calcularResumenPlanProgresivo,
  calcularRitmoMetaFinita,
  resolverEnfoqueMeta
} from '../metasService';

function crearMetaBase(overrides: Partial<MetaPlanRecord> = {}): MetaPlanRecord {
  return {
    id: 'meta-enfoque-1',
    user_id: 'user-1',
    codigo_legado: 'MET-010',
    nombre_meta: 'Meta de prueba',
    categoria_vida: 'DESARROLLO_ESTUDIO',
    tipo_meta: 'CUANTITATIVA',
    unidad_medida: 'págs',
    meta_objetivo_total: 100,
    valor_acumulado_actual: 25,
    nivel_rescate_minimo: 5,
    peso_hitos_pct: 50,
    peso_habitos_pct: 50,
    fecha_inicio: '2026-01-01',
    fecha_fin: '2026-01-31',
    estado: '02_En_Progreso',
    updated_at: '2026-01-01T00:00:00.000Z',
    version: 1,
    sync_status: 'synced',
    ...overrides
  };
}

function crearHitoBase(id: string, completado: boolean): HitoPlanRecord {
  return {
    id,
    user_id: 'user-1',
    codigo_legado: `HIT-PLN-00${id}`,
    meta_id: 'meta-enfoque-1',
    titulo_hito: `Hito ${id}`,
    orden_secuencia: Number(id) || 1,
    completado,
    peso_relativo: 1,
    updated_at: '2026-01-01T00:00:00.000Z',
    version: 1,
    sync_status: 'synced'
  };
}

describe('REQ-HABITOS-03 — Taxonomía Dual (META_FINITA vs PLAN_PROGRESIVO)', () => {
  it('resolverEnfoqueMeta retorna META_FINITA por defecto en registros legacy sin tipo_enfoque', () => {
    expect(resolverEnfoqueMeta({})).toBe('META_FINITA');
    expect(resolverEnfoqueMeta({ tipo_enfoque: undefined })).toBe('META_FINITA');
    expect(resolverEnfoqueMeta({ tipo_enfoque: 'META_FINITA' })).toBe('META_FINITA');
    expect(resolverEnfoqueMeta({ tipo_enfoque: 'PLAN_PROGRESIVO' })).toBe('PLAN_PROGRESIVO');
  });

  it('calcularRitmoMetaFinita calcula faltante, diasRestantes y ritmoDiarioRequerido exactos', () => {
    const meta = crearMetaBase({
      meta_objetivo_total: 100,
      valor_acumulado_actual: 25,
      unidad_medida: 'págs',
      fecha_fin: '2026-01-31'
    });

    const res = calcularRitmoMetaFinita(meta, '2026-01-01');
    expect(res.faltante).toBe(75);
    expect(res.diasRestantes).toBe(30);
    expect(res.ritmoDiarioRequerido).toBe(2.5);
    expect(res.etiquetaRitmo).toBe('Necesitas 2.5 págs/día');
    expect(/\p{Extended_Pictographic}/u.test(res.etiquetaRitmo)).toBe(false);
  });

  it('calcularRitmoMetaFinita maneja meta alcanzada, fecha vencida y sin fecha límite', () => {
    const alcanzada = calcularRitmoMetaFinita(
      crearMetaBase({ meta_objetivo_total: 50, valor_acumulado_actual: 60 }),
      '2026-01-15'
    );
    expect(alcanzada.faltante).toBe(0);
    expect(alcanzada.ritmoDiarioRequerido).toBe(0);
    expect(alcanzada.etiquetaRitmo).toBe('Meta alcanzada');

    const vencida = calcularRitmoMetaFinita(
      crearMetaBase({ fecha_fin: '2026-01-10', valor_acumulado_actual: 10 }),
      '2026-01-15'
    );
    expect(vencida.diasRestantes).toBe(-5);
    expect(vencida.ritmoDiarioRequerido).toBeNull();
    expect(vencida.etiquetaRitmo).toBe('Fecha vencida');

    const sinFecha = calcularRitmoMetaFinita(
      crearMetaBase({ fecha_fin: undefined, valor_acumulado_actual: 10 }),
      '2026-01-15'
    );
    expect(sinFecha.diasRestantes).toBeNull();
    expect(sinFecha.ritmoDiarioRequerido).toBeNull();
    expect(sinFecha.etiquetaRitmo).toBe('Sin fecha límite');
  });

  it('calcularResumenPlanProgresivo calcula hitosCompletados, nivelActual, acumuladoContinuo y habitosMotoresActivos', () => {
    const meta = crearMetaBase({
      tipo_enfoque: 'PLAN_PROGRESIVO',
      meta_objetivo_total: 0,
      valor_acumulado_actual: 42.5
    });
    const hitos: HitoPlanRecord[] = [
      crearHitoBase('1', true),
      crearHitoBase('2', true),
      crearHitoBase('3', false),
      crearHitoBase('4', false)
    ];

    const resumen = calcularResumenPlanProgresivo(meta, hitos, 3);
    expect(resumen.hitosCompletados).toBe(2);
    expect(resumen.hitosTotal).toBe(4);
    expect(resumen.nivelActual).toBe(3);
    expect(resumen.acumuladoContinuo).toBe(42.5);
    expect(resumen.habitosMotoresActivos).toBe(3);
  });
});
