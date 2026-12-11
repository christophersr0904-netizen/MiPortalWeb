import { describe, it, expect } from 'vitest';
import {
  autoBalancearPesosTradeOff,
  calcularMatrizTradeOff,
  calcularSeveridadRiesgo,
  sugerirSaludProyecto
} from '../revisionSemanalHelpers';
import type { TradeOffCriterioItem, TradeOffOpcionItem } from '../../types';

describe('revisionSemanalHelpers (REQ-PORTAFOLIO-06)', () => {
  describe('sugerirSaludProyecto', () => {
    it('sugiere VERDE cuando SPI, CPI, hitos y riesgos están dentro de parámetros saludables', () => {
      const res = sugerirSaludProyecto({
        spi: 1.02,
        cpi: 1.05,
        hitosVencidos: 0,
        riesgosAltosActivos: 0,
        tareasVencidas: 0,
        burnPct: 55
      });
      expect(res.salud).toBe('VERDE');
      expect(res.motivos.length).toBeGreaterThan(0);
    });

    it('sugiere AMBAR cuando existe 1 hito vencido o 1 riesgo alto activo o SPI/CPI ajustado', () => {
      const resPorHito = sugerirSaludProyecto({
        spi: 0.96,
        cpi: 1.0,
        hitosVencidos: 1,
        riesgosAltosActivos: 0,
        burnPct: 60
      });
      expect(resPorHito.salud).toBe('AMBAR');

      const resPorRiesgo = sugerirSaludProyecto({
        spi: 1.0,
        cpi: 0.9,
        hitosVencidos: 0,
        riesgosAltosActivos: 1,
        burnPct: 70
      });
      expect(resPorRiesgo.salud).toBe('AMBAR');
    });

    it('sugiere ROJO ante SPI/CPI críticos, >=2 hitos vencidos o >=2 riesgos altos activos', () => {
      const resCritico = sugerirSaludProyecto({
        spi: 0.68,
        cpi: 0.74,
        hitosVencidos: 2,
        riesgosAltosActivos: 2,
        burnPct: 112
      });
      expect(resCritico.salud).toBe('ROJO');
      expect(resCritico.motivos.length).toBeGreaterThanOrEqual(4);
    });
  });

  describe('calcularMatrizTradeOff y autoBalancearPesosTradeOff', () => {
    const criteriosBase: TradeOffCriterioItem[] = [
      { id: 'c1', nombre: 'Costo', peso: 40 },
      { id: 'c2', nombre: 'Plazo', peso: 35 },
      { id: 'c3', nombre: 'Calidad', peso: 25 }
    ];

    const opcionesBase: TradeOffOpcionItem[] = [
      { id: 'o1', nombre: 'Opción A', puntajes: { c1: 4, c2: 3, c3: 5 } },
      { id: 'o2', nombre: 'Opción B', puntajes: { c1: 5, c2: 4, c3: 4 } }
    ];

    it('valida estrictamente pesoTotal === 100 y calcula el puntaje ponderado correcto', () => {
      const res = calcularMatrizTradeOff(criteriosBase, opcionesBase);
      expect(res.pesoTotal).toBe(100);
      expect(res.esValido).toBe(true);
      // Opción A = 0.4*4 + 0.35*3 + 0.25*5 = 1.6 + 1.05 + 1.25 = 3.90
      // Opción B = 0.4*5 + 0.35*4 + 0.25*4 = 2.0 + 1.40 + 1.00 = 4.40
      expect(res.resultadosPorOpcion[0].puntaje).toBe(3.9);
      expect(res.resultadosPorOpcion[1].puntaje).toBe(4.4);
      expect(res.ganadora?.opcionId).toBe('o2');
    });

    it('marca esValido = false cuando los pesos no suman exactamente 100%', () => {
      const desbalanceados: TradeOffCriterioItem[] = [
        { id: 'c1', nombre: 'Costo', peso: 50 },
        { id: 'c2', nombre: 'Plazo', peso: 40 }
      ];
      const res = calcularMatrizTradeOff(desbalanceados, opcionesBase);
      expect(res.pesoTotal).toBe(90);
      expect(res.esValido).toBe(false);
    });

    it('auto-balancea pesos a exactamente 100% de forma inmutable', () => {
      const originales: TradeOffCriterioItem[] = [
        { id: 'c1', nombre: 'A', peso: 30 },
        { id: 'c2', nombre: 'B', peso: 30 },
        { id: 'c3', nombre: 'C', peso: 30 }
      ];
      const balanceados = autoBalancearPesosTradeOff(originales);
      const suma = balanceados.reduce((acc, c) => acc + c.peso, 0);
      expect(suma).toBe(100);
      // Originales no fueron mutados
      expect(originales[0].peso).toBe(30);
      expect(originales[2].peso).toBe(30);
    });
  });

  describe('calcularSeveridadRiesgo', () => {
    it('clasifica correctamente combinaciones de probabilidad × impacto', () => {
      expect(calcularSeveridadRiesgo('ALTA', 'ALTO')).toEqual({ score: 9, nivel: 'CRITICA' });
      expect(calcularSeveridadRiesgo('MEDIA', 'MEDIO')).toEqual({ score: 4, nivel: 'ALTA' });
      expect(calcularSeveridadRiesgo('BAJA', 'MEDIO')).toEqual({ score: 2, nivel: 'MEDIA' });
      expect(calcularSeveridadRiesgo('BAJA', 'BAJO')).toEqual({ score: 1, nivel: 'BAJA' });
    });
  });
});
