/**
 * ============================================================================
 * ARCHIVO: src/utils/recurrenciaFinancieraHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-04 (Fase 4 — Motor Puro de Pagos Fijos y Suscripciones)
 * DESCRIPCIÓN: Cálculo puro de fechas de recurrencia (SEMANAL, QUINCENAL,
 *              MENSUAL, BIMESTRAL, ANUAL), horizonte de materialización,
 *              equivalente mensual PEN y clave idempotente de ocurrencia.
 * ============================================================================
 */

import type {
  FrecuenciaRecurrenciaFinanciera,
  ReglaRecurrenciaFinancieraRecord
} from '../types';
import { convertirAPen } from './finanzasHelpers';

export const ETIQUETAS_FRECUENCIA_FINANCIERA: Record<FrecuenciaRecurrenciaFinanciera, string> = {
  SEMANAL: 'Semanal',
  QUINCENAL: 'Quincenal',
  MENSUAL: 'Mensual',
  BIMESTRAL: 'Bimestral',
  ANUAL: 'Anual'
};

function parseFechaIso(fechaIso: string): { anio: number; mes0: number; dia: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec((fechaIso || '').trim());
  if (!m) return null;
  const anio = Number(m[1]);
  const mes0 = Number(m[2]) - 1;
  const dia = Number(m[3]);
  if (!Number.isFinite(anio) || !Number.isFinite(mes0) || !Number.isFinite(dia)) return null;
  return { anio, mes0, dia };
}

function formatearFechaIso(anio: number, mes0: number, dia: number): string {
  return `${anio}-${String(mes0 + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

function construirFechaMesSegura(anio: number, mes0: number, diaObjetivo: number): string {
  const totalMeses = anio * 12 + mes0;
  const anioReal = Math.floor(totalMeses / 12);
  const mesReal = ((totalMeses % 12) + 12) % 12;
  const ultimoDia = new Date(anioReal, mesReal + 1, 0).getDate();
  const diaFinal = Math.min(Math.max(1, Math.round(diaObjetivo)), ultimoDia);
  return formatearFechaIso(anioReal, mesReal, diaFinal);
}

function sumarDiasIso(fechaIso: string, dias: number): string {
  const p = parseFechaIso(fechaIso);
  if (!p) return fechaIso;
  const dt = new Date(p.anio, p.mes0, p.dia + dias);
  return formatearFechaIso(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

/**
 * Avanza una fecha ISO según la frecuencia financiera configurada.
 * Para MENSUAL/BIMESTRAL/ANUAL respeta `diaObjetivo` (29..31) ajustando al último
 * día real del mes en febrero o meses de 30 días, y recuperando el día original en meses de 31 días.
 */
export function avanzarFechaRecurrencia(
  fechaIso: string,
  frecuencia: FrecuenciaRecurrenciaFinanciera,
  diaObjetivo?: number | null
): string {
  const p = parseFechaIso(fechaIso);
  if (!p) return fechaIso;

  const diaRef = diaObjetivo && diaObjetivo >= 1 && diaObjetivo <= 31 ? diaObjetivo : p.dia;

  switch (frecuencia) {
    case 'SEMANAL':
      return sumarDiasIso(fechaIso, 7);
    case 'QUINCENAL':
      return sumarDiasIso(fechaIso, 15);
    case 'MENSUAL':
      return construirFechaMesSegura(p.anio, p.mes0 + 1, diaRef);
    case 'BIMESTRAL':
      return construirFechaMesSegura(p.anio, p.mes0 + 2, diaRef);
    case 'ANUAL':
      return construirFechaMesSegura(p.anio + 1, p.mes0, diaRef);
  }
}

/**
 * Calcula las fechas ISO pendientes de materializar para una regla activa
 * dentro de un horizonte de N meses desde `fechaHoyIso`, respetando `fecha_fin`.
 */
export function calcularFechasPendientesMaterializar(
  regla: Pick<
    ReglaRecurrenciaFinancieraRecord,
    'frecuencia' | 'dia_del_mes' | 'fecha_inicio' | 'fecha_fin' | 'proxima_fecha_generacion' | 'horizonte_meses' | 'activa'
  >,
  fechaHoyIso: string,
  mesesHorizonte?: number
): string[] {
  if (!regla.activa) return [];

  const hoy = parseFechaIso(fechaHoyIso);
  if (!hoy) return [];

  const horizonte = Math.min(12, Math.max(1, mesesHorizonte ?? regla.horizonte_meses ?? 3));
  const limiteHorizonte = construirFechaMesSegura(hoy.anio, hoy.mes0 + horizonte, hoy.dia);
  const fechaFinNorm = regla.fecha_fin ? regla.fecha_fin.split('T')[0] : null;
  const limiteEfectivo = fechaFinNorm && fechaFinNorm < limiteHorizonte ? fechaFinNorm : limiteHorizonte;

  const inicioNorm = (regla.proxima_fecha_generacion || regla.fecha_inicio || '').split('T')[0];
  if (!parseFechaIso(inicioNorm)) return [];

  const diaRef = regla.dia_del_mes ?? parseFechaIso(regla.fecha_inicio)?.dia ?? null;
  const fechas: string[] = [];
  let cursor = inicioNorm;
  const MAX_ITERACIONES = 64;

  for (let i = 0; i < MAX_ITERACIONES; i++) {
    if (cursor > limiteEfectivo) break;
    fechas.push(cursor);
    const siguiente = avanzarFechaRecurrencia(cursor, regla.frecuencia, diaRef);
    if (siguiente <= cursor) break;
    cursor = siguiente;
  }

  return fechas;
}

/**
 * Convierte una regla recurrente a su equivalente mensual en PEN para KPIs de compromiso fijo.
 */
export function calcularEquivalenteMensualPen(
  regla: Pick<ReglaRecurrenciaFinancieraRecord, 'monto_original' | 'moneda_original' | 'frecuencia'>,
  tcUsd: number = 3.75,
  tcEur: number = 4.10
): number {
  const montoPen = convertirAPen(Number(regla.monto_original || 0), regla.moneda_original, tcUsd, tcEur);
  let mensual = montoPen;
  switch (regla.frecuencia) {
    case 'SEMANAL':
      mensual = montoPen * 4.33;
      break;
    case 'QUINCENAL':
      mensual = montoPen * 2;
      break;
    case 'MENSUAL':
      mensual = montoPen;
      break;
    case 'BIMESTRAL':
      mensual = montoPen / 2;
      break;
    case 'ANUAL':
      mensual = montoPen / 12;
      break;
  }
  return Math.round(mensual * 100) / 100;
}

/**
 * Genera la clave compuesta única e idempotente para deduplicar ocurrencias materializadas.
 */
export function generarClaveOcurrencia(recurrenciaId: string, fechaIso: string): string {
  const recNorm = (recurrenciaId || '').trim();
  const fechaNorm = (fechaIso || '').trim().split('T')[0];
  return `${recNorm}::${fechaNorm}`;
}

/**
 * REQ-FINANZAS-12: Deriva un UUID v5 sintácticamente válido y 100% determinístico
 * a partir de `(recurrenciaId, fechaOcurrenciaIso)` sin depender de `crypto.subtle`
 * ni `crypto.randomUUID()` (compatible con HTTP móvil y entornos offline).
 */
export function generarUuidDeterministicoRecurrencia(
  recurrenciaId: string,
  fechaOcurrenciaIso: string
): string {
  const clave = generarClaveOcurrencia(recurrenciaId, fechaOcurrenciaIso);
  const seeds = [0x811c9dc5, 0x9e3779b1, 0x85ebca77, 0xc2b2ae3d];
  const bytes = new Uint8Array(16);

  for (let s = 0; s < 4; s++) {
    let h = seeds[s] >>> 0;
    for (let i = 0; i < clave.length; i++) {
      h ^= clave.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35) >>> 0;
    h ^= h >>> 16;

    bytes[s * 4 + 0] = (h >>> 24) & 0xff;
    bytes[s * 4 + 1] = (h >>> 16) & 0xff;
    bytes[s * 4 + 2] = (h >>> 8) & 0xff;
    bytes[s * 4 + 3] = h & 0xff;
  }

  // Versión 5 (0101xxxx) y variante RFC 4122 (10xxxxxx)
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
