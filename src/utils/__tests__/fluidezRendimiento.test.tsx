import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import {
  PomodoroGlobalProvider,
  usePomodoroGlobal,
  usePomodoroMeta
} from '../../context/PomodoroGlobalContext';
import {
  calcularIntervaloPollingLocalMs,
  debeAplicarMorphElectron,
  ELECTRON_COLLAPSE_MORPH_MS
} from '../../components/Cockpit/cockpitUiHelpers';

function ConsumidorMetaSolo() {
  const meta = usePomodoroMeta();
  const tieneSegundos = 'segundosRestantes' in meta;
  return (
    <div
      data-testid="meta-only"
      data-tarea={meta.tareaActivaId ?? 'none'}
      data-entidad={meta.entidadActiva}
      data-en-ejecucion={String(meta.enEjecucion)}
      data-duracion={String(meta.duracionMinutos)}
      data-tiene-segundos={String(tieneSegundos)}
      data-tiene-iniciar={String(typeof meta.iniciarPomodoroParaTarea === 'function')}
    />
  );
}

function ConsumidorCompleto() {
  const full = usePomodoroGlobal();
  return (
    <div
      data-testid="full-pomodoro"
      data-segundos={String(full.segundosRestantes)}
      data-en-ejecucion={String(full.enEjecucion)}
      data-duracion={String(full.duracionMinutos)}
    />
  );
}

describe('REQ-FLUIDEZ-04 — Rendimiento React 19 (Pomodoro Split + Backoff Polling)', () => {
  it('usePomodoroMeta expone metadatos y acciones sin segundosRestantes mientras usePomodoroGlobal mantiene compatibilidad total', () => {
    const html = renderToStaticMarkup(
      <PomodoroGlobalProvider>
        <ConsumidorMetaSolo />
        <ConsumidorCompleto />
      </PomodoroGlobalProvider>
    );

    expect(html).toContain('data-testid="meta-only"');
    expect(html).toContain('data-tarea="none"');
    expect(html).toContain('data-entidad="TAREA"');
    expect(html).toContain('data-en-ejecucion="false"');
    expect(html).toContain('data-duracion="25"');
    expect(html).toContain('data-tiene-segundos="false"');
    expect(html).toContain('data-tiene-iniciar="true"');

    expect(html).toContain('data-testid="full-pomodoro"');
    expect(html).toContain('data-segundos="1500"');
    expect(html).toContain('data-en-ejecucion="false"');
  });

  it('calcularIntervaloPollingLocalMs aplica backoff 3s -> 10s -> 30s y resetea a 3s en 0 fallos', () => {
    expect(calcularIntervaloPollingLocalMs(0)).toBe(3000);
    expect(calcularIntervaloPollingLocalMs(-2)).toBe(3000);
    expect(calcularIntervaloPollingLocalMs(1)).toBe(10000);
    expect(calcularIntervaloPollingLocalMs(2)).toBe(30000);
    expect(calcularIntervaloPollingLocalMs(5)).toBe(30000);
    expect(calcularIntervaloPollingLocalMs(Number.NaN)).toBe(3000);
  });

  it('debeAplicarMorphElectron habilita morph GPU solo en Electron nativo y respeta reducedMotion', () => {
    expect(ELECTRON_COLLAPSE_MORPH_MS).toBeGreaterThanOrEqual(100);
    expect(ELECTRON_COLLAPSE_MORPH_MS).toBeLessThanOrEqual(160);
    expect(debeAplicarMorphElectron(true, false)).toBe(true);
    expect(debeAplicarMorphElectron(true, null)).toBe(true);
    expect(debeAplicarMorphElectron(true, undefined)).toBe(true);
    expect(debeAplicarMorphElectron(true, true)).toBe(false);
    expect(debeAplicarMorphElectron(false, false)).toBe(false);
  });
});
