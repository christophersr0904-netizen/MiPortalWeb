/**
 * ============================================================================
 * ARCHIVO: src/utils/haptics.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-UX-MOTION-IOS-F1
 * DESCRIPCIÓN: Utilidad sobria de micro-feedback háptico móvil tipo iOS
 *              basada en navigator.vibrate con guardas estrictas de dispositivo
 *              táctil (pointer: coarse) y accesibilidad (prefers-reduced-motion).
 * ============================================================================
 */

export type HapticPatternType = 'light' | 'selection' | 'medium' | 'success' | 'warning';

const HAPTIC_PATTERNS: Record<HapticPatternType, number | number[]> = {
  light: 8,
  selection: 6,
  medium: 14,
  success: [10, 30, 12],
  warning: [16, 40, 16]
};

/**
 * Emite un micro-pulso háptico sobrio exclusivamente en dispositivos táctiles
 * (`pointer: coarse`) cuando el navegador soporta `navigator.vibrate` y el
 * usuario no ha activado `prefers-reduced-motion: reduce`.
 * Silencioso y seguro en desktop, iOS Safari sin soporte, WebView y tests.
 */
export function triggerHaptic(tipo: HapticPatternType = 'light'): void {
  try {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
      return;
    }

    if (typeof navigator.vibrate !== 'function') {
      return;
    }

    const matchMediaFn = window.matchMedia;
    if (typeof matchMediaFn !== 'function') {
      return;
    }

    const esTactil = Boolean(matchMediaFn.call(window, '(pointer: coarse)')?.matches);
    if (!esTactil) {
      return;
    }

    const reduceMotion = Boolean(
      matchMediaFn.call(window, '(prefers-reduced-motion: reduce)')?.matches
    );
    if (reduceMotion) {
      return;
    }

    const patron = HAPTIC_PATTERNS[tipo] ?? HAPTIC_PATTERNS.light;
    navigator.vibrate(patron);
  } catch {
    // Silencioso en entornos sin permiso o soporte de vibración
  }
}
