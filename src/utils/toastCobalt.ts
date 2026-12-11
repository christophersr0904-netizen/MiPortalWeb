/**
 * ============================================================================
 * ARCHIVO: src/utils/toastCobalt.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYS-001-F8 (Erradicación Total de SweetAlert2 y Toasts Declarativos)
 * DESCRIPCIÓN: Despachador omnicanal de notificaciones y micro-toasts nativos
 *              Cobalt Aerodynamic basados en CustomEvent (cero dependencias).
 * ============================================================================
 */

export interface ToastCobaltAccion {
  etiqueta: string;
  onClick: () => void;
}

export interface ToastCobaltPayload {
  id: string;
  mensaje: string;
  tipo: 'success' | 'info' | 'warning' | 'error';
  duracionMs: number;
  accion?: ToastCobaltAccion;
}

export const mostrarToastCobalt = (
  mensaje: string,
  tipo: 'success' | 'info' | 'warning' | 'error' = 'success',
  duracionMs: number = 2500,
  accion?: ToastCobaltAccion
) => {
  if (typeof window !== 'undefined') {
    const detail: ToastCobaltPayload = {
      id: `toast-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      mensaje,
      tipo,
      duracionMs,
      accion
    };
    window.dispatchEvent(new CustomEvent('pmo:toast', { detail }));
  }
};

export const toastCobalt = {
  exito: (mensaje: string, duracionMs?: number, accion?: ToastCobaltAccion) =>
    mostrarToastCobalt(mensaje, 'success', duracionMs, accion),
  error: (mensaje: string, duracionMs?: number, accion?: ToastCobaltAccion) =>
    mostrarToastCobalt(mensaje, 'error', duracionMs, accion),
  info: (mensaje: string, duracionMs?: number, accion?: ToastCobaltAccion) =>
    mostrarToastCobalt(mensaje, 'info', duracionMs, accion),
  advertencia: (mensaje: string, duracionMs?: number, accion?: ToastCobaltAccion) =>
    mostrarToastCobalt(mensaje, 'warning', duracionMs, accion)
};
