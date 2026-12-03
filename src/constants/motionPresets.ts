/**
 * CONSTANTES DE MOVIMIENTO Y FÍSICAS DE RESORTES (MOTION PRESETS)
 * PMO Personal & Life OS - Cobalt Aerodynamic A.2.2
 * Calibradas para 60/120 FPS (Estilo iOS / Linear - Sensación Táctil Sobria)
 * REQ-UX-MOTION-IOS-F1: 100% GPU (transform/opacity), cero rebote juguetón.
 */

/**
 * Curva cúbica bezier de desaceleración suave estilo iOS / Apple Human Interface
 */
export const EASE_IOS = [0.22, 1, 0.36, 1] as const;

/**
 * Curva cúbica bezier de salida rápida y nítida (110–140ms) para popovers, toasts y modales
 */
export const EASE_IOS_EXIT = [0.32, 0, 0.67, 0] as const;

/**
 * Duraciones canónicas calibradas (segundos) — 0ms de bloqueo percibido
 */
export const DURATION_MICRO = 0.14;
export const DURATION_MODAL = 0.2;
export const DURATION_VIEW = 0.16;

/**
 * Resorte iOS ultranítido sin overshoot perceptible: pestañas deslizantes (layoutId),
 * switches, pills de filtro y micro-controles atómicos
 */
export const SPRING_IOS_TIGHT = {
  type: 'spring',
  stiffness: 520,
  damping: 38,
  mass: 0.65
} as const;

/**
 * Resorte iOS sobrio de elevación: modales Bento, bottom sheets móviles y drawers
 */
export const SPRING_IOS_SHEET = {
  type: 'spring',
  stiffness: 420,
  damping: 36,
  mass: 0.8
} as const;

/**
 * Resorte reactivo y ágil: Ideal para pestañas activas, pills deslizantes (layoutId), micro-botones y selectores
 * (Retrocompatible con vistas existentes)
 */
export const SPRING_SNAPPY = {
  type: 'spring',
  stiffness: 460,
  damping: 34,
  mass: 0.7
} as const;

/**
 * Resorte amortiguado de elevación: Ideal para modales Bento, sheets inferiores y drawers deslizantes
 */
export const SPRING_MODAL = {
  type: 'spring',
  stiffness: 380,
  damping: 32,
  mass: 0.85
} as const;

/**
 * Transición estándar de entrada/salida de vistas completas con opacidad y micro-desplazamiento
 */
export const TRANSITION_VIEW = {
  duration: DURATION_VIEW,
  ease: EASE_IOS
} as const;

/**
 * Resorte suave para gráficos interactivos, medidores radiales y tarjetas WBS
 */
export const SPRING_SMOOTH = {
  type: 'spring',
  stiffness: 300,
  damping: 28,
  mass: 0.8
} as const;
