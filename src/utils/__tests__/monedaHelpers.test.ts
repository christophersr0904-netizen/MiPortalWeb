import { describe, it, expect } from 'vitest';
import {
  normalizarMonedaProyecto,
  obtenerSimboloMoneda,
  calcularTipoCambioMoneda,
  calcularMontoPenPorMoneda
} from '../monedaHelpers';
import { sanitizarProyectoPayload } from '../../services/syncPayloadSanitizer';
import type { ProyectoRecord } from '../../types';

describe('REQ-PORTAFOLIO-02: Preservación Multi-Divisa (PEN / USD / EUR)', () => {
  it('normaliza monedas y devuelve el símbolo correcto sin degradar EUR a PEN', () => {
    expect(normalizarMonedaProyecto('EUR')).toBe('EUR');
    expect(normalizarMonedaProyecto('usd')).toBe('USD');
    expect(normalizarMonedaProyecto('PEN')).toBe('PEN');
    expect(normalizarMonedaProyecto(undefined)).toBe('PEN');

    expect(obtenerSimboloMoneda('EUR')).toBe('€');
    expect(obtenerSimboloMoneda('USD')).toBe('$');
    expect(obtenerSimboloMoneda('PEN')).toBe('S/');
  });

  it('calcula tipo de cambio real y monto PEN para PEN, USD y EUR', () => {
    expect(calcularTipoCambioMoneda('PEN')).toBe(1);
    expect(calcularTipoCambioMoneda('USD')).toBe(3.75);
    expect(calcularTipoCambioMoneda('EUR')).toBe(4.1);

    expect(calcularMontoPenPorMoneda(100, 'EUR')).toEqual({
      monedaOriginal: 'EUR',
      tipoCambio: 4.1,
      montoPen: 410
    });
    expect(calcularMontoPenPorMoneda(200, 'USD')).toEqual({
      monedaOriginal: 'USD',
      tipoCambio: 3.75,
      montoPen: 750
    });
    expect(calcularMontoPenPorMoneda(150, 'PEN')).toEqual({
      monedaOriginal: 'PEN',
      tipoCambio: 1,
      montoPen: 150
    });
  });

  it('sanitizarProyectoPayload preserva moneda_base EUR y USD al sincronizar con Supabase', () => {
    const base: ProyectoRecord = {
      id: '11111111-1111-4111-8111-111111111111',
      user_id: '00000000-0000-0000-0000-000000000001',
      codigo_legado: 'PRO-099',
      nombre_proyecto: 'Expansión Europea',
      tipo_iniciativa: 'Negocio',
      estado_proyecto: '02_Planificado',
      avance_real_pct: 0,
      moneda_base: 'EUR',
      presupuesto_tope: 5000,
      costo_ejecutado_real_pen: 0,
      costo_ejecutado_real_usd: 0,
      updated_at: '2026-12-11T15:00:00.000Z',
      sync_status: 'pending'
    };

    const payloadEur = sanitizarProyectoPayload(base);
    expect(payloadEur.moneda_base).toBe('EUR');

    const payloadUsd = sanitizarProyectoPayload({ ...base, moneda_base: 'USD' });
    expect(payloadUsd.moneda_base).toBe('USD');
  });
});
