import { describe, it, expect, vi } from 'vitest';
import {
  abrirModalControlSueno,
  calcularCoordenadasBandaSueno,
  EVENTO_ABRIR_SUENO,
  SUENO_ESTADO_STYLES,
  type AbrirSuenoEventDetail
} from '../suenoUiHelpers';
import type { EstadoCalidadSueno } from '../../types';

describe('Helpers UI de Control de Sueno (REQ-SUENO-02)', () => {
  it('calcula coordenadas de banda con cruce de medianoche (23:30 -> 07:00)', () => {
    const res = calcularCoordenadasBandaSueno('23:30', '07:00');
    expect(res.leftPct).toBeCloseTo(30.56, 1);
    expect(res.widthPct).toBeCloseTo(41.67, 1);
    expect(res.clampedInicio).toBe(false);
    expect(res.clampedFin).toBe(false);
  });

  it('calcula coordenadas de banda post-medianoche (00:30 -> 07:30)', () => {
    const res = calcularCoordenadasBandaSueno('00:30', '07:30');
    expect(res.leftPct).toBeGreaterThan(33);
    expect(res.widthPct).toBeCloseTo(38.89, 1);
    expect(res.clampedInicio).toBe(false);
    expect(res.clampedFin).toBe(false);
  });

  it('acota horarios fuera de [18:00, 12:00] sin NaN ni anchos negativos', () => {
    const res = calcularCoordenadasBandaSueno('17:00', '13:00');
    expect(Number.isFinite(res.leftPct)).toBe(true);
    expect(Number.isFinite(res.widthPct)).toBe(true);
    expect(res.leftPct).toBe(0);
    expect(res.widthPct).toBe(100);
    expect(res.clampedInicio).toBe(true);
    expect(res.clampedFin).toBe(true);

    const invalido = calcularCoordenadasBandaSueno('', '07:00');
    expect(invalido.leftPct).toBe(0);
    expect(invalido.widthPct).toBe(0);
  });

  it('cubre exhaustivamente los 5 estados en SUENO_ESTADO_STYLES sin emojis', () => {
    const estados: EstadoCalidadSueno[] = [
      'OPTIMO',
      'NORMAL',
      'BAJO',
      'MUY_POCO',
      'SIN_REGISTRO'
    ];
    const emojiRegex = /\p{Extended_Pictographic}/u;
    for (const estado of estados) {
      const style = SUENO_ESTADO_STYLES[estado];
      expect(style).toBeDefined();
      expect(style.label.length).toBeGreaterThan(0);
      expect(emojiRegex.test(style.label)).toBe(false);
      expect(style.badgeClass).toContain('border-');
      expect(style.barClass).toContain('bg-');
      expect(style.dotClass).toContain('bg-');
      expect(style.textClass).toContain('text-');
    }
  });

  it('despacha el evento global pmo:abrir-sueno con su detail', () => {
    const listener = vi.fn();
    const originalWindow = globalThis.window;

    if (typeof window === 'undefined') {
      const dispatchEvent = vi.fn((ev: Event) => {
        listener(ev);
        return true;
      });
      Object.defineProperty(globalThis, 'window', {
        value: { dispatchEvent },
        configurable: true,
        writable: true
      });
      try {
        abrirModalControlSueno({ fechaClave: '2026-12-19', tabInicial: 'SEMANA' });
        expect(dispatchEvent).toHaveBeenCalledTimes(1);
        const ev = dispatchEvent.mock.calls[0][0] as CustomEvent<AbrirSuenoEventDetail>;
        expect(ev.type).toBe(EVENTO_ABRIR_SUENO);
        expect(ev.detail).toEqual({ fechaClave: '2026-12-19', tabInicial: 'SEMANA' });
      } finally {
        Object.defineProperty(globalThis, 'window', {
          value: originalWindow,
          configurable: true,
          writable: true
        });
      }
      return;
    }

    window.addEventListener(EVENTO_ABRIR_SUENO, listener);
    try {
      abrirModalControlSueno({ fechaClave: '2026-12-19', tabInicial: 'SEMANA' });
      expect(listener).toHaveBeenCalledTimes(1);
      const ev = listener.mock.calls[0][0] as CustomEvent<AbrirSuenoEventDetail>;
      expect(ev.detail).toEqual({ fechaClave: '2026-12-19', tabInicial: 'SEMANA' });
    } finally {
      window.removeEventListener(EVENTO_ABRIR_SUENO, listener);
    }
  });
});
