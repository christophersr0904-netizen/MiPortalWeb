/**
 * ============================================================================
 * ARCHIVO: src/utils/suenoUiHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SUENO-02 (Helpers UI Puros y Bus Global de ModalControlSueno)
 * DESCRIPCIÓN: Estilos canónicos Cobalt Aerodynamic por estado de sueño,
 *              metadatos de etiquetas de contexto, bus de evento global
 *              'pmo:abrir-sueno' y cálculo de coordenadas de bandas en eje 18h.
 * ============================================================================
 */

import type { EstadoCalidadSueno, EtiquetaContextoSueno } from '../types';
import { horaAMinutos } from './suenoHelpers';

export type SuenoTabId = 'HOY' | 'SEMANA' | 'PLAN';

export interface AbrirSuenoEventDetail {
  fechaClave?: string;
  tabInicial?: SuenoTabId;
}

export const EVENTO_ABRIR_SUENO = 'pmo:abrir-sueno';

/**
 * Despacha el evento global para abrir la instancia única de ModalControlSueno.
 */
export function abrirModalControlSueno(detail?: AbrirSuenoEventDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<AbrirSuenoEventDetail>(EVENTO_ABRIR_SUENO, {
      detail: detail || {}
    })
  );
}

export interface SuenoEstadoStyle {
  label: string;
  badgeClass: string;
  barClass: string;
  dotClass: string;
  textClass: string;
}

export const SUENO_ESTADO_STYLES: Record<EstadoCalidadSueno, SuenoEstadoStyle> = {
  OPTIMO: {
    label: 'Optimo',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    barClass: 'bg-emerald-500/80 border-emerald-400/70',
    dotClass: 'bg-emerald-400',
    textClass: 'text-emerald-300'
  },
  NORMAL: {
    label: 'Normal',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    barClass: 'bg-sky-500/80 border-sky-400/70',
    dotClass: 'bg-sky-400',
    textClass: 'text-sky-300'
  },
  BAJO: {
    label: 'Bajo',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    barClass: 'bg-amber-500/80 border-amber-400/70',
    dotClass: 'bg-amber-400',
    textClass: 'text-amber-300'
  },
  MUY_POCO: {
    label: 'Muy poco',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    barClass: 'bg-rose-500/80 border-rose-400/70',
    dotClass: 'bg-rose-400',
    textClass: 'text-rose-300'
  },
  SIN_REGISTRO: {
    label: 'Sin registrar',
    badgeClass: 'bg-slate-800/70 text-slate-400 border-slate-700/60',
    barClass: 'bg-slate-700/50 border-slate-600/60',
    dotClass: 'bg-slate-500',
    textClass: 'text-slate-400'
  }
};

export const ETIQUETAS_CONTEXTO_SUENO_META: ReadonlyArray<{
  id: EtiquetaContextoSueno;
  label: string;
}> = [
  { id: 'CAFEINA_TARDE', label: 'Cafeina tarde' },
  { id: 'PANTALLAS', label: 'Pantallas' },
  { id: 'ESTRES', label: 'Estres' },
  { id: 'EJERCICIO', label: 'Entreno intenso' },
  { id: 'CENA_PESADA', label: 'Cena pesada' },
  { id: 'LECTURA', label: 'Lectura' },
  { id: 'MEDITACION', label: 'Meditacion' }
];

export interface CoordenadasBandaSueno {
  leftPct: number;
  widthPct: number;
  clampedInicio: boolean;
  clampedFin: boolean;
}

const VENTANA_EJE_MIN = 18 * 60; // 1080 min (18:00 -> 12:00 del día siguiente)
const ORIGEN_EJE_MIN = 18 * 60;  // 18:00 = 0%
const OFFSET_MEDIANOCHE_MIN = 6 * 60; // 00:00 = 360 min desde 18:00

/**
 * Normaliza una banda de sueño (horaDormir -> horaDespertar) sobre el eje
 * horizontal de 18h [18:00 = 0%, 00:00 = 33.33%, 06:00 = 66.67%, 12:00 = 100%].
 */
export function calcularCoordenadasBandaSueno(
  horaDormir: string,
  horaDespertar: string
): CoordenadasBandaSueno {
  const regexHora = /^([01]?\d|2[0-3]):[0-5]\d$/;
  if (!regexHora.test((horaDormir || '').trim()) || !regexHora.test((horaDespertar || '').trim())) {
    return { leftPct: 0, widthPct: 0, clampedInicio: false, clampedFin: false };
  }

  const iniMin = horaAMinutos(horaDormir);
  const finMin = horaAMinutos(horaDespertar);

  // Mapear inicio relativo a 18:00 (0..1080)
  let relIni: number;
  if (iniMin >= ORIGEN_EJE_MIN) {
    relIni = iniMin - ORIGEN_EJE_MIN; // 18:00..23:59 -> 0..359
  } else if (iniMin >= 15 * 60) {
    // 15:00..17:59 -> antes del origen 18:00 (negativo -> clamp a 0)
    relIni = iniMin - ORIGEN_EJE_MIN;
  } else {
    // 00:00..14:59 -> post medianoche
    relIni = iniMin + OFFSET_MEDIANOCHE_MIN;
  }

  // Mapear fin relativo a 18:00
  let relFin: number;
  if (finMin >= ORIGEN_EJE_MIN) {
    relFin = finMin - ORIGEN_EJE_MIN;
  } else {
    relFin = finMin + OFFSET_MEDIANOCHE_MIN;
  }

  // Si fin cayó numéricamente antes que inicio (ej. inicio 23:00, fin 22:00 -> día siguiente)
  if (relFin < relIni) {
    relFin += 1440;
  }

  const clampedInicio = relIni < 0 || relIni > VENTANA_EJE_MIN;
  const clampedFin = relFin < 0 || relFin > VENTANA_EJE_MIN;

  const iniAcotado = Math.min(VENTANA_EJE_MIN, Math.max(0, relIni));
  const finAcotado = Math.min(VENTANA_EJE_MIN, Math.max(iniAcotado, relFin));

  const leftPct = Number(((iniAcotado / VENTANA_EJE_MIN) * 100).toFixed(2));
  const widthPct = Number((((finAcotado - iniAcotado) / VENTANA_EJE_MIN) * 100).toFixed(2));

  return {
    leftPct: Number.isFinite(leftPct) ? leftPct : 0,
    widthPct: Number.isFinite(widthPct) ? Math.max(0, widthPct) : 0,
    clampedInicio,
    clampedFin
  };
}

/**
 * Suma o resta días calendario locales a una fecha YYYY-MM-DD.
 */
export function desplazarFechaIso(fechaIso: string, dias: number): string {
  const partes = String(fechaIso || '').split('-').map(Number);
  const base =
    partes.length === 3 && !partes.some((n) => !Number.isFinite(n))
      ? new Date(partes[0], partes[1] - 1, partes[2])
      : new Date();
  base.setDate(base.getDate() + dias);
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

const DIAS_CORTOS = ['Dom', 'Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab'] as const;
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'] as const;

export function formatearDiaCortoSueno(fechaIso: string): string {
  const partes = String(fechaIso || '').split('-').map(Number);
  if (partes.length !== 3 || partes.some((n) => !Number.isFinite(n))) return fechaIso;
  const d = new Date(partes[0], partes[1] - 1, partes[2]);
  return `${DIAS_CORTOS[d.getDay()]} ${String(partes[2]).padStart(2, '0')}`;
}

export function formatearRangoSemanaCorto(fechas: string[]): string {
  if (fechas.length < 7) return '';
  const ini = fechas[0].split('-').map(Number);
  const fin = fechas[6].split('-').map(Number);
  if (ini.length !== 3 || fin.length !== 3) return '';
  const mesIni = MESES_CORTOS[ini[1] - 1] || '';
  const mesFin = MESES_CORTOS[fin[1] - 1] || '';
  if (ini[1] === fin[1]) {
    return `${ini[2]}-${fin[2]} ${mesFin}`;
  }
  return `${ini[2]} ${mesIni} - ${fin[2]} ${mesFin}`;
}
