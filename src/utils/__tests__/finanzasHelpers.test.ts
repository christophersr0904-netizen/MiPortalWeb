import { describe, it, expect } from 'vitest';
import {
  coincideFechaConPeriodo,
  convertirAPen,
  calcularDiasDelPeriodo
} from '../finanzasHelpers';

describe('finanzasHelpers (REQ-FINANZAS-01)', () => {
  it('ULTIMOS_3_MESES cruza correctamente el cambio de año (enero incluye nov y dic previos, excluye oct)', () => {
    // Referencia: 15 de enero de 2026 (mesHoy = 0, anioHoy = 2026, mesAnt = 11, anioAnt = 2025)
    const mesHoy = 0;
    const anioHoy = 2026;
    const mesAnt = 11;
    const anioAnt = 2025;

    expect(
      coincideFechaConPeriodo('2025-11-20', 'ULTIMOS_3_MESES', mesHoy, anioHoy, mesAnt, anioAnt)
    ).toBe(true);
    expect(
      coincideFechaConPeriodo('2025-12-10', 'ULTIMOS_3_MESES', mesHoy, anioHoy, mesAnt, anioAnt)
    ).toBe(true);
    expect(
      coincideFechaConPeriodo('2026-01-15', 'ULTIMOS_3_MESES', mesHoy, anioHoy, mesAnt, anioAnt)
    ).toBe(true);
    expect(
      coincideFechaConPeriodo('2025-10-01', 'ULTIMOS_3_MESES', mesHoy, anioHoy, mesAnt, anioAnt)
    ).toBe(false);
  });

  it('fechas vacías o inválidas devuelven false en periodos acotados (MES_ACTUAL) y true en TODOS', () => {
    expect(coincideFechaConPeriodo('', 'MES_ACTUAL', 3, 2026, 2, 2026)).toBe(false);
    expect(coincideFechaConPeriodo('fecha-invalida', 'MES_ACTUAL', 3, 2026, 2, 2026)).toBe(false);
    expect(coincideFechaConPeriodo(undefined, 'MES_ACTUAL', 3, 2026, 2, 2026)).toBe(false);

    expect(coincideFechaConPeriodo('', 'TODOS', 3, 2026, 2, 2026)).toBe(true);
    expect(coincideFechaConPeriodo('fecha-invalida', 'TODOS', 3, 2026, 2, 2026)).toBe(true);
    expect(coincideFechaConPeriodo(undefined, 'TODOS', 3, 2026, 2, 2026)).toBe(true);
  });

  it('convertirAPen convierte correctamente montos en PEN, USD y EUR', () => {
    expect(convertirAPen(100, 'PEN', 3.75, 4.10)).toBe(100);
    expect(convertirAPen(100, 'USD', 3.75, 4.10)).toBe(375);
    expect(convertirAPen(100, 'EUR', 3.75, 4.10)).toBe(410);
    expect(convertirAPen(Number.NaN, 'USD', 3.75, 4.10)).toBe(0);
  });

  it('calcularDiasDelPeriodo calcula días reales para MES_ACTUAL y ULTIMOS_3_MESES', () => {
    // Febrero 2026 (no bisiesto = 28 días)
    const refFeb2026 = new Date(2026, 1, 15);
    expect(calcularDiasDelPeriodo('MES_ACTUAL', refFeb2026)).toBe(28);
    // Dic 2025 (31) + Ene 2026 (31) + Feb 2026 (28) = 90 días
    expect(calcularDiasDelPeriodo('ULTIMOS_3_MESES', refFeb2026)).toBe(90);

    // Enero 2026 (31 días)
    const refEne2026 = new Date(2026, 0, 15);
    expect(calcularDiasDelPeriodo('MES_ACTUAL', refEne2026)).toBe(31);
    // Nov 2025 (30) + Dic 2025 (31) + Ene 2026 (31) = 92 días
    expect(calcularDiasDelPeriodo('ULTIMOS_3_MESES', refEne2026)).toBe(92);
  });
});
