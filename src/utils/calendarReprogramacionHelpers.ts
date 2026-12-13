/**
 * ============================================================================
 * ARCHIVO: src/utils/calendarReprogramacionHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-CALENDARIO-03 (Fase 3 — Reprogramación Express y Aligeramiento)
 * DESCRIPCIÓN: Helpers puros (0 `any`) para reprogramación rápida (+1 día, +1h,
 *              encaje en próximo hueco libre) y sugerencias de aligeramiento
 *              ante sobrecarga diaria.
 * ============================================================================
 */

import type { CalendarEventItem } from '../hooks/useCalendarEngine';
import type { HuecoLibreDia } from './calendarHuecosHelpers';

function minutosAHoraIso(min: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseHoraMinutos(hora?: string): number | null {
  if (!hora) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(hora.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

/**
 * Suma exactamente 1 día calendario a una fecha `YYYY-MM-DD`, manejando
 * cambios de mes, año y años bisiestos sin deriva de zona horaria.
 */
export function calcularFechaManana(fechaIso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((fechaIso || '').trim());
  if (!match) return fechaIso;
  const anio = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const dt = new Date(Date.UTC(anio, mes - 1, dia + 1));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Suma 60 minutos a `horaInicio` (`HH:MM`), acotando para no exceder el final
 * del día (`23:30` o `24:00 - duracionMinutos`).
 */
export function sumarUnaHoraBloque(
  horaInicio: string,
  duracionMinutos: number
): { horaInicio: string; acotado: boolean } {
  const baseMin = parseHoraMinutos(horaInicio) ?? 9 * 60;
  const durSegura = Math.max(15, Math.min(480, Math.round(duracionMinutos || 60)));
  const topePorJornada = 23 * 60 + 30;
  const topePorDuracion = Math.max(0, 24 * 60 - durSegura);
  const topeMaximo = Math.min(topePorJornada, topePorDuracion);

  const propuesto = baseMin + 60;
  if (propuesto > topeMaximo) {
    return {
      horaInicio: minutosAHoraIso(topeMaximo),
      acotado: true
    };
  }
  return {
    horaInicio: minutosAHoraIso(propuesto),
    acotado: false
  };
}

/**
 * Busca el primer hueco libre cuya porción disponible a partir de
 * `Math.max(hueco.inicioMin, horaMinimaMin ?? 0)` tenga al menos
 * `Math.max(15, duracionMinutos)` minutos.
 */
export function encontrarProximoHuecoParaDuracion(
  huecos: readonly HuecoLibreDia[],
  duracionMinutos: number,
  horaMinimaMin?: number
): HuecoLibreDia | null {
  const durRequerida = Math.max(15, Math.round(duracionMinutos || 30));
  const pisoMin =
    typeof horaMinimaMin === 'number' && Number.isFinite(horaMinimaMin)
      ? Math.max(0, Math.round(horaMinimaMin))
      : 0;

  for (const hueco of huecos) {
    const inicioAjustado = Math.max(hueco.inicioMin, pisoMin);
    const disponible = hueco.finMin - inicioAjustado;
    if (disponible >= durRequerida) {
      return {
        inicioMin: inicioAjustado,
        finMin: hueco.finMin,
        horaInicio: minutosAHoraIso(inicioAjustado),
        horaFin: hueco.horaFin,
        duracionMinutos: disponible
      };
    }
  }

  return null;
}

function obtenerOrdenMenorImpactoPrioridad(prioridad?: string): number {
  const norm = String(prioridad || '').trim().toUpperCase();
  if (norm.includes('P4') || norm.includes('Q4') || norm.includes('ELIMINAR') || norm.includes('BAJA')) {
    return 0;
  }
  if (norm.includes('P3') || norm.includes('Q3') || norm.includes('DELEGAR')) {
    return 1;
  }
  if (norm.includes('P2') || norm.includes('Q2') || norm.includes('PLANIFICAR') || norm.includes('MEDIA')) {
    return 2;
  }
  if (norm.includes('P1') || norm.includes('Q1') || norm.includes('HACER') || norm.includes('URGENTE') || norm.includes('ALTA')) {
    return 3;
  }
  return 1;
}

/**
 * Selecciona la mejor tarea candidata para sugerir mover a mañana ante sobrecarga:
 * solo tareas no completadas, priorizando no-MAV sobre MAV y P4 → P3 → P2 → P1.
 */
export function seleccionarSugerenciaAligerarDia(
  eventosDelDia: readonly CalendarEventItem[]
): CalendarEventItem | null {
  const candidatas = eventosDelDia.filter(
    (ev) => ev.entidad === 'tarea' && !ev.completado
  );
  if (candidatas.length === 0) return null;

  const ordenadas = [...candidatas].sort((a, b) => {
    const mavA = a.rawRef.kind === 'tarea' && Boolean(a.rawRef.record.es_mav) ? 1 : 0;
    const mavB = b.rawRef.kind === 'tarea' && Boolean(b.rawRef.record.es_mav) ? 1 : 0;
    if (mavA !== mavB) return mavA - mavB;

    const prioA = obtenerOrdenMenorImpactoPrioridad(
      a.prioridad || (a.rawRef.kind === 'tarea' ? a.rawRef.record.prioridad_eisenhower : undefined)
    );
    const prioB = obtenerOrdenMenorImpactoPrioridad(
      b.prioridad || (b.rawRef.kind === 'tarea' ? b.rawRef.record.prioridad_eisenhower : undefined)
    );
    if (prioA !== prioB) return prioA - prioB;

    return (b.duracionMinutos ?? 0) - (a.duracionMinutos ?? 0);
  });

  return ordenadas[0] ?? null;
}
