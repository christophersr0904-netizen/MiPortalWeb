/**
 * ============================================================================
 * ARCHIVO: src/utils/calendarSuenoHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SUENO-03 (Integración Pura de Sueño y Siestas en Calendario)
 * DESCRIPCIÓN: Helpers puros (0 `any`, 0 emojis) para proyectar franjas
 *              AMANECER/NOCHE en el Calendario Interno, límites dinámicos de
 *              jornada para huecos libres, detección de solapamientos y eventos
 *              de siesta.
 * ============================================================================
 */

import type {
  PlanSuenoConfig,
  RegistroSuenoRecord,
  SiestaRecord
} from '../types';
import type { CalendarEventItem } from '../hooks/useCalendarEngine';
import { obtenerPlanParaFecha } from './suenoConfigHelpers';
import {
  calcularDuracionEntreHorasMin,
  calcularFranjasSuenoVisiblesEnDia,
  horaAMinutos
} from './suenoHelpers';
import { desplazarFechaIso } from './suenoUiHelpers';

export interface FranjaSuenoCalendario {
  fechaDia: string;
  fechaClaveDestino: string;
  inicio: string;
  fin: string;
  inicioMin: number;
  finMin: number;
  esPlan: boolean;
  tramo: 'AMANECER' | 'NOCHE';
  etiqueta: string;
}

/**
 * Construye el mapa fechaDia -> FranjaSuenoCalendario[] reutilizando
 * calcularFranjasSuenoVisiblesEnDia.
 * - AMANECER apunta a fechaClaveDestino = fechaDia.
 * - NOCHE apunta a fechaClaveDestino = fechaDia + 1 día local.
 */
export function construirFranjasSuenoCalendario(
  fechas: readonly string[],
  mapaRegistros: ReadonlyMap<string, RegistroSuenoRecord>,
  config?: Partial<PlanSuenoConfig> | null
): Record<string, FranjaSuenoCalendario[]> {
  const resultado: Record<string, FranjaSuenoCalendario[]> = {};

  for (const fechaIso of fechas) {
    const fechaSiguiente = desplazarFechaIso(fechaIso, 1);
    const registroDia = mapaRegistros.get(fechaIso) ?? null;
    const registroSiguiente = mapaRegistros.get(fechaSiguiente) ?? null;

    const franjasBase = calcularFranjasSuenoVisiblesEnDia(
      fechaIso,
      registroDia,
      registroSiguiente,
      config
    );

    resultado[fechaIso] = franjasBase.map((f) => ({
      fechaDia: fechaIso,
      fechaClaveDestino: f.tipo === 'AMANECER' ? fechaIso : fechaSiguiente,
      inicio: f.horaInicio,
      fin: f.horaFin,
      inicioMin: f.inicioMin,
      finMin: f.finMin,
      esPlan: !f.esReal,
      tramo: f.tipo,
      etiqueta:
        f.tipo === 'AMANECER'
          ? `Despertar ${f.horaFin}`
          : `Dormir ${f.horaInicio}`
    }));
  }

  return resultado;
}

/**
 * Devuelve los límites de jornada productiva en minutos desde 00:00
 * compatibles con calcularHuecosLibresDia, manejando cruce de medianoche
 * (00:00..04:59 -> 1440 min en la jornada actual).
 */
export function obtenerLimitesJornadaDesdeSueno(
  fechaIso: string,
  registroDia: RegistroSuenoRecord | null | undefined,
  registroSiguiente: RegistroSuenoRecord | null | undefined,
  config?: Partial<PlanSuenoConfig> | null
): { horaInicioJornada: number; horaFinJornada: number } {
  const planHoy = obtenerPlanParaFecha(fechaIso, config);

  const horaDespertar =
    registroDia?.hora_despertar && registroDia.hora_despertar.trim()
      ? registroDia.hora_despertar
      : planHoy.horaDespertar;
  const horaDormir =
    registroSiguiente?.hora_dormir && registroSiguiente.hora_dormir.trim()
      ? registroSiguiente.hora_dormir
      : planHoy.horaDormir;

  const inicioMin = Math.max(0, Math.min(23 * 60 + 30, horaAMinutos(horaDespertar)));
  const dormirMinRaw = horaAMinutos(horaDormir);
  // Si duerme entre 00:00 y 04:59, la jornada del día actual llega hasta 24:00 (1440 min)
  const finMinCandidato = dormirMinRaw < 5 * 60 ? 24 * 60 : dormirMinRaw;
  const finMin =
    finMinCandidato > inicioMin
      ? Math.min(24 * 60, finMinCandidato)
      : Math.min(24 * 60, Math.max(inicioMin + 60, 22 * 60));

  return {
    horaInicioJornada: inicioMin,
    horaFinJornada: finMin
  };
}

export interface ResultadoSolapamientoSueno {
  tipo: 'NOCHE' | 'AMANECER' | 'SIESTA';
  mensaje: string;
}

/**
 * Detecta solapamiento estricto (inicioA < finB && inicioB < finA) entre un
 * bloque horario y las franjas de descanso o siestas del día.
 */
export function detectarSolapamientoConSueno(
  horaInicioHHMM: string,
  horaFinHHMM: string,
  franjasDia: readonly FranjaSuenoCalendario[],
  siestasDia: readonly SiestaRecord[]
): ResultadoSolapamientoSueno | null {
  const regexHora = /^([01]?\d|2[0-3]):[0-5]\d$/;
  if (!regexHora.test((horaInicioHHMM || '').trim()) || !regexHora.test((horaFinHHMM || '').trim())) {
    return null;
  }

  const inicioA = horaAMinutos(horaInicioHHMM);
  const finA = horaAMinutos(horaFinHHMM);
  if (finA <= inicioA) return null;

  for (const franja of franjasDia) {
    if (inicioA < franja.finMin && franja.inicioMin < finA) {
      return {
        tipo: franja.tramo,
        mensaje: `Se solapa con tu horario de descanso (${franja.inicio}-${franja.fin})`
      };
    }
  }

  for (const siesta of siestasDia) {
    if (!siesta?.hora_inicio || !siesta?.hora_fin) continue;
    const inicioS = horaAMinutos(siesta.hora_inicio);
    const finS = horaAMinutos(siesta.hora_fin);
    if (finS > inicioS && inicioA < finS && inicioS < finA) {
      return {
        tipo: 'SIESTA',
        mensaje: `Se solapa con una siesta (${siesta.hora_inicio}-${siesta.hora_fin})`
      };
    }
  }

  return null;
}

/**
 * Convierte siestas de un día a intervalos bloqueados en minutos desde 00:00
 * para pasarlos a calcularHuecosLibresDia.
 */
export function siestasAIntervalosBloqueados(
  siestas: readonly SiestaRecord[] | undefined | null
): Array<{ inicio: number; fin: number }> {
  if (!Array.isArray(siestas) || siestas.length === 0) return [];
  const intervalos: Array<{ inicio: number; fin: number }> = [];
  for (const s of siestas) {
    if (!s?.hora_inicio || !s?.hora_fin) continue;
    const inicio = horaAMinutos(s.hora_inicio);
    const fin = horaAMinutos(s.hora_fin);
    if (fin > inicio) {
      intervalos.push({ inicio, fin });
    }
  }
  return intervalos;
}

/**
 * Proyecta las siestas de registros en rango como eventos CalendarEventItem
 * con entidad 'sueno' (no arrastrables y excluidos de la carga laboral).
 */
export function construirEventosSiestaCalendario(
  registrosEnRango: readonly RegistroSuenoRecord[],
  fechasVisiblesSet: ReadonlySet<string>
): CalendarEventItem[] {
  const eventos: CalendarEventItem[] = [];

  for (const reg of registrosEnRango) {
    if (!reg?.fecha_clave || !fechasVisiblesSet.has(reg.fecha_clave)) continue;
    const siestas = Array.isArray(reg.siestas_json) ? reg.siestas_json : [];
    for (const siesta of siestas) {
      if (!siesta?.hora_inicio || !siesta?.hora_fin) continue;
      const durMin =
        Number.isFinite(siesta.duracion_min) && siesta.duracion_min > 0
          ? Math.round(siesta.duracion_min)
          : calcularDuracionEntreHorasMin(siesta.hora_inicio, siesta.hora_fin, 0);

      const prefijo =
        siesta.tipo === 'POWER_NAP'
          ? 'Power Nap'
          : siesta.tipo === 'CICLO'
          ? 'Siesta ciclo'
          : 'Siesta';

      eventos.push({
        id: `sueno-siesta::${reg.id}::${siesta.id}`,
        sourceId: reg.id,
        entidad: 'sueno',
        titulo: `${prefijo} · ${durMin}m`,
        fecha: reg.fecha_clave,
        horaInicio: siesta.hora_inicio,
        horaFin: siesta.hora_fin,
        duracionMinutos: durMin,
        allDay: false,
        completado: true,
        codigoLegado: 'SUENO',
        subtitulo: siesta.nota || 'Descanso registrado',
        agendadoCalendar: false,
        rawRef: { kind: 'sueno_siesta', record: reg, siesta }
      });
    }
  }

  return eventos;
}
