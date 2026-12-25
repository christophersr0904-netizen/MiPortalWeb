import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { obtenerEtiquetaPeriodoPresupuesto } from '../TabPresupuestos';
import type { PeriodoFinanzas } from '../../../utils/finanzasHelpers';

const ROOT = resolve(__dirname, '../../../..');

function leerArchivo(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

describe('Finanzas Fase D — UI/UX Mobile-First, ModalMotionShell, LIFO y A11y', () => {
  it('obtenerEtiquetaPeriodoPresupuesto devuelve la etiqueta correcta para los 5 periodos', () => {
    const casos: Array<[PeriodoFinanzas, string]> = [
      ['MES_ACTUAL', 'Mes Actual'],
      ['MES_ANTERIOR', 'Mes Anterior'],
      ['ULTIMOS_3_MESES', 'Últimos 3 Meses'],
      ['ANIO_ACTUAL', 'Año Actual'],
      ['TODOS', 'Todos los Periodos']
    ];
    for (const [periodo, esperado] of casos) {
      expect(obtenerEtiquetaPeriodoPresupuesto(periodo)).toBe(esperado);
    }
  });

  it('los 7 modales migrados usan ModalMotionShell sin return null temprano ni shadow-2xl', () => {
    const modalesMigrados = [
      'src/components/Finanzas/ModalGestorRecurrencias.tsx',
      'src/components/Finanzas/ModalCuentaFinanciera.tsx',
      'src/components/Finanzas/ModalEstadoCuentaCiclo.tsx',
      'src/components/Modals/ModalNuevoPlanCuotas.tsx',
      'src/components/Finanzas/ModalPagoRapidoPlantilla.tsx',
      'src/components/Finanzas/ModalTransferenciaFinanciera.tsx',
      'src/components/Finanzas/ModalGestionPlantillas.tsx'
    ];

    for (const ruta of modalesMigrados) {
      const src = leerArchivo(ruta);
      expect(src, `${ruta} debe usar ModalMotionShell`).toContain('ModalMotionShell');
      expect(src, `${ruta} no debe tener early return null en el render`).not.toMatch(
        /\n  if\s*\(\s*!(?:isOpen|cuenta|plantilla)\s*\)\s*return\s+null;/
      );
      expect(src, `${ruta} no debe usar shadow-2xl`).not.toContain('shadow-2xl');
      expect(src, `${ruta} debe respetar LIFO Escape (defaultPrevented)`).toContain('e.defaultPrevented');
    }
  });

  it('useGastoForm.ts no tiene listener Escape duplicado y ViewFinanzas protege Bottom Sheet móvil', () => {
    const gastoFormSrc = leerArchivo('src/hooks/useGastoForm.ts');
    expect(gastoFormSrc).not.toMatch(/e\.key\s*===\s*['"]Escape['"]/);

    const viewFinanzasSrc = leerArchivo('src/components/Views/ViewFinanzas.tsx');
    expect(viewFinanzasSrc).toContain('if (esPantallaMovil) return;');
    expect(viewFinanzasSrc).not.toContain('backdrop-blur-xl');
    expect(viewFinanzasSrc).not.toContain('shadow-2xl');
  });

  it('cero clases CSS inválidas (pl-4.5, transition-[transform,colors]) y sliding pill en PanelFlujoCaja', () => {
    const archivosRevisados = [
      'src/components/Finanzas/TabControlCuotas.tsx',
      'src/components/Finanzas/TabPresupuestos.tsx',
      'src/components/UI/ToastDeshacer.tsx',
      'src/components/Finanzas/PanelFlujoCaja.tsx'
    ];
    for (const ruta of archivosRevisados) {
      const src = leerArchivo(ruta);
      expect(src, `${ruta} no debe contener pl-4.5`).not.toContain('pl-4.5');
      expect(src, `${ruta} no debe contener transition-[transform,colors]`).not.toContain('transition-[transform,colors]');
    }

    const panelFlujoSrc = leerArchivo('src/components/Finanzas/PanelFlujoCaja.tsx');
    expect(panelFlujoSrc).toContain('layoutId="flujo-caja-granularidad-pill"');
    expect(panelFlujoSrc).toContain('min-w-[540px]');
  });
});
