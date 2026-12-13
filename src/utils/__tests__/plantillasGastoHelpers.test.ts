import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PLANTILLAS_GASTO,
  normalizarPlantillasGasto,
  agregarIdPorDetallar,
  quitarIdPorDetallar,
  agruparTransaccionesPorDia
} from '../plantillasGastoHelpers';

describe('plantillasGastoHelpers (REQ-FINANZAS-02)', () => {
  it('normalizarPlantillasGasto hace fallback a DEFAULT_PLANTILLAS_GASTO ante entrada inválida o vacía', () => {
    expect(normalizarPlantillasGasto(null)).toEqual(DEFAULT_PLANTILLAS_GASTO);
    expect(normalizarPlantillasGasto([])).toEqual(DEFAULT_PLANTILLAS_GASTO);
    expect(normalizarPlantillasGasto([{ nombre: '   ' }])).toEqual(DEFAULT_PLANTILLAS_GASTO);

    const custom = normalizarPlantillasGasto([
      {
        id: 'tpl-cochera',
        nombre: 'Cochera',
        categoria_gasto: 'Transporte & Movilidad',
        metodo_pago: 'Efectivo',
        moneda_original: 'PEN',
        monto_sugerido: 10,
        icono: 'Car',
        orden: 2
      },
      {
        id: 'tpl-menu',
        nombre: 'Menú',
        categoria_gasto: 'Alimentación & Supermercado',
        metodo_pago: 'Yape / Plin',
        moneda_original: 'INVALIDA',
        monto_sugerido: -5,
        icono: 'Utensils',
        orden: 1
      }
    ]);

    expect(custom).toHaveLength(2);
    expect(custom[0].id).toBe('tpl-menu');
    expect(custom[0].moneda_original).toBe('PEN');
    expect(custom[0].monto_sugerido).toBeNull();
    expect(custom[1].id).toBe('tpl-cochera');
    expect(custom[1].monto_sugerido).toBe(10);
  });

  it('agregarIdPorDetallar y quitarIdPorDetallar operan de forma inmutable e idempotente', () => {
    const inicial = ['gasto-1'];
    const agregada1 = agregarIdPorDetallar(inicial, 'gasto-2');
    expect(inicial).toEqual(['gasto-1']);
    expect(agregada1).toEqual(['gasto-1', 'gasto-2']);

    // Idempotente si ya existe
    const agregada2 = agregarIdPorDetallar(agregada1, 'gasto-2');
    expect(agregada2).toEqual(['gasto-1', 'gasto-2']);
    expect(agregada2).not.toBe(agregada1);

    // Quitar de forma inmutable
    const quitada1 = quitarIdPorDetallar(agregada2, 'gasto-1');
    expect(agregada2).toEqual(['gasto-1', 'gasto-2']);
    expect(quitada1).toEqual(['gasto-2']);

    // Idempotente si no existe
    const quitada2 = quitarIdPorDetallar(quitada1, 'no-existe');
    expect(quitada2).toEqual(['gasto-2']);
  });

  it('agruparTransaccionesPorDia separa Programados Próximos, Hoy, Ayer y Anteriores con subtotales netos', () => {
    const hoyIso = '2026-12-12';
    const items = [
      { id: '1', fecha: '2026-12-15', esConciliado: false, montoPen: 200, tipo: 'GASTO' as const },
      { id: '2', fecha: '2026-12-12', esConciliado: true, montoPen: 500, tipo: 'INGRESO' as const },
      { id: '3', fecha: '2026-12-12', esConciliado: true, montoPen: 45, tipo: 'GASTO' as const },
      { id: '4', fecha: '2026-12-11', esConciliado: true, montoPen: 30, tipo: 'GASTO' as const },
      { id: '5', fecha: '2026-12-01', esConciliado: true, montoPen: 100, tipo: 'GASTO' as const }
    ];

    const grupos = agruparTransaccionesPorDia(items, hoyIso);
    expect(grupos.map((g) => g.clave)).toEqual(['PROGRAMADOS', 'HOY', 'AYER', 'ANTERIORES']);
    expect(grupos.map((g) => g.titulo)).toEqual(['Programados Próximos', 'Hoy', 'Ayer', 'Anteriores']);

    expect(grupos[0].conteo).toBe(1);
    expect(grupos[0].subtotalNetoPen).toBe(-200);

    expect(grupos[1].conteo).toBe(2);
    expect(grupos[1].subtotalNetoPen).toBe(455);

    expect(grupos[2].conteo).toBe(1);
    expect(grupos[2].subtotalNetoPen).toBe(-30);

    expect(grupos[3].conteo).toBe(1);
    expect(grupos[3].subtotalNetoPen).toBe(-100);
  });
});
