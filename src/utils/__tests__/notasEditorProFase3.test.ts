import { describe, it, expect } from 'vitest';
import type { CuentaFinancieraRecord } from '../../types';
import {
  PLANTILLAS_NOTAS_BASE,
  normalizarPlantillasCustom,
  insertarDictadoEnPosicionCursor
} from '../notasPlantillasHelpers';
import {
  calcularReferenciaLiquidezWishlist,
  obtenerFechaLocalIsoHoy
} from '../wishlistFinanzasHelpers';

const crearCuentaMock = (overrides: Partial<CuentaFinancieraRecord>): CuentaFinancieraRecord => ({
  id: 'cta-1',
  user_id: '00000000-0000-0000-0000-000000000001',
  codigo_legado: 'CTA-001',
  nombre: 'BCP Ahorros',
  tipo_cuenta: 'BANCO_AHORRO',
  moneda: 'PEN',
  saldo_inicial: 2000,
  activa: true,
  version: 1,
  created_at: '2026-12-01T00:00:00.000Z',
  updated_at: '2026-12-01T00:00:00.000Z',
  sync_status: 'synced',
  ...overrides
});

describe('REQ-NOTAS-03: Editor Móvil Pro (Fase 3)', () => {
  it('PLANTILLAS_NOTAS_BASE expone exactamente 5 plantillas base y normalizarPlantillasCustom filtra registros inválidos', () => {
    expect(PLANTILLAS_NOTAS_BASE).toHaveLength(5);
    expect(PLANTILLAS_NOTAS_BASE.map((p) => p.nombre)).toEqual([
      'Checklist / Compras',
      'Minuta de Reunión',
      'Idea / Brainstorm',
      'Diario / Reflexión',
      'Resumen de Lectura'
    ]);

    const normalizadas = normalizarPlantillasCustom([
      {
        id: 'tpl-1',
        nombre: '  Revisión Semanal  ',
        tituloSugerido: 'Revisión W50',
        contenidoMarkdown: '## Logros',
        checklistItems: ['  Revisar KPIs ', '', 123]
      },
      { nombre: '   ' },
      null,
      'invalido'
    ]);

    expect(normalizadas).toHaveLength(1);
    expect(normalizadas[0]).toEqual({
      id: 'tpl-1',
      nombre: 'Revisión Semanal',
      tituloSugerido: 'Revisión W50',
      contenidoMarkdown: '## Logros',
      checklistItems: ['Revisar KPIs'],
      esCustom: true
    });
  });

  it('calcularReferenciaLiquidezWishlist clasifica HOLGADO, AJUSTADO, EXCEDE y SIN_CUENTAS excluyendo tarjetas de crédito y usando TC configurado', () => {
    // 1. SIN_CUENTAS cuando solo existe tarjeta de crédito
    const sinCuentas = calcularReferenciaLiquidezWishlist({
      montoEstimado: 500,
      moneda: 'PEN',
      cuentas: [crearCuentaMock({ id: 'tc-1', tipo_cuenta: 'TARJETA_CREDITO', saldo_inicial: 5000 })],
      gastos: [],
      ingresos: [],
      transferencias: [],
      cuotas: []
    });
    expect(sinCuentas.estado).toBe('SIN_CUENTAS');
    expect(sinCuentas.liquidezDisponiblePen).toBe(0);

    const cuentaLiquida = crearCuentaMock({ id: 'cta-pen', saldo_inicial: 2000 });

    // 2. HOLGADO (< 30%) usando TC USD personalizado (4.00, no 3.75)
    const holgado = calcularReferenciaLiquidezWishlist({
      montoEstimado: 100,
      moneda: 'USD',
      cuentas: [cuentaLiquida],
      gastos: [],
      ingresos: [],
      transferencias: [],
      cuotas: [],
      tcUsd: 4.0
    });
    expect(holgado.montoPen).toBe(400);
    expect(holgado.liquidezDisponiblePen).toBe(2000);
    expect(holgado.porcentajeImpacto).toBe(20);
    expect(holgado.estado).toBe('HOLGADO');

    // 3. AJUSTADO (30% - 100%)
    const ajustado = calcularReferenciaLiquidezWishlist({
      montoEstimado: 800,
      moneda: 'PEN',
      cuentas: [cuentaLiquida],
      gastos: [],
      ingresos: [],
      transferencias: [],
      cuotas: []
    });
    expect(ajustado.porcentajeImpacto).toBe(40);
    expect(ajustado.estado).toBe('AJUSTADO');

    // 4. EXCEDE (> 100%)
    const excede = calcularReferenciaLiquidezWishlist({
      montoEstimado: 2500,
      moneda: 'PEN',
      cuentas: [cuentaLiquida],
      gastos: [],
      ingresos: [],
      transferencias: [],
      cuotas: []
    });
    expect(excede.porcentajeImpacto).toBe(125);
    expect(excede.estado).toBe('EXCEDE');
  });

  it('insertarDictadoEnPosicionCursor inserta en la posición del cursor preservando prefijo y sufijo sin sobrescribir', () => {
    const textoOriginal = 'Inicio de nota. Final de nota.';
    const resultado = insertarDictadoEnPosicionCursor(textoOriginal, 15, 15, 'Texto dictado');
    expect(resultado).toBe('Inicio de nota. Texto dictado Final de nota.');

    // Al final del texto
    const alFinal = insertarDictadoEnPosicionCursor('Primera línea', 13, 13, 'dictado adicional');
    expect(alFinal).toBe('Primera línea dictado adicional');

    // Reemplazando una selección específica
    const reemplazo = insertarDictadoEnPosicionCursor('Hola mundo cruel', 5, 10, 'equipo');
    expect(reemplazo).toBe('Hola equipo cruel');
  });

  it('obtenerFechaLocalIsoHoy devuelve YYYY-MM-DD local exacto', () => {
    expect(obtenerFechaLocalIsoHoy(new Date(2026, 11, 13, 23, 55, 0))).toBe('2026-12-13');
  });
});
