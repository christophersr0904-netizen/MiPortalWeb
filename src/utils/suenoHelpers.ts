/**
 * ============================================================================
 * ARCHIVO: src/utils/suenoHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SUENO-01 (Motor Puro de Cálculos de Sueño, Siestas y Regularidad)
 * DESCRIPCIÓN: Funciones 100% puras sin dependencias de DOM ni Dexie para
 *              duración nocturna con cruce de medianoche, desfases horarios,
 *              evaluación de calidad, alertas de siesta tardía, resumen semanal
 *              L-D (balance, regularidad circular, jetlag social) y franjas
 *              visuales para el Calendario.
 * ============================================================================
 */

import type {
  EstadoCalidadSueno,
  PlanSuenoConfig,
  RegistroSuenoRecord,
  SiestaRecord
} from '../types';
import {
  esFinDeSemanaIso,
  normalizarPlanSuenoConfig,
  obtenerPlanParaFecha
} from './suenoConfigHelpers';

const MINUTOS_DIA = 1440;

export function horaAMinutos(hhmm: string): number {
  if (!hhmm || typeof hhmm !== 'string') return 0;
  const limpio = hhmm.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(limpio);
  if (!match) return 0;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return 0;
  }
  return h * 60 + m;
}

export function minutosAHora(minutos: number): string {
  const normalizado = ((Math.round(minutos) % MINUTOS_DIA) + MINUTOS_DIA) % MINUTOS_DIA;
  const h = Math.floor(normalizado / 60);
  const m = normalizado % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

const REGEX_HORA_HHMM = /^\d{1,2}:\d{2}$/;

/**
 * Valida que una cadena tenga formato horario HH:MM real.
 */
function esHoraValidaHHMM(hora?: string | null): boolean {
  if (!hora || typeof hora !== 'string') return false;
  return REGEX_HORA_HHMM.test(hora.trim());
}

/**
 * Calcula la duración neta en minutos entre horaInicio y horaFin soportando
 * cruce de medianoche (ej. 23:30 -> 07:00 = 450 min; 00:30 -> 07:30 = 420 min).
 * Retorna 0 si alguna de las horas viene vacía o con formato inválido.
 */
export function calcularDuracionEntreHorasMin(
  horaInicio: string,
  horaFin: string,
  despertaresMin: number = 0
): number {
  if (!esHoraValidaHHMM(horaInicio) || !esHoraValidaHHMM(horaFin)) {
    return 0;
  }
  const ini = horaAMinutos(horaInicio);
  const fin = horaAMinutos(horaFin);
  let bruto = fin - ini;
  if (bruto < 0) {
    bruto += MINUTOS_DIA;
  }
  const desp = Number.isFinite(despertaresMin) ? Math.max(0, Math.round(despertaresMin)) : 0;
  return Math.max(0, bruto - desp);
}

/**
 * Diferencia circular más corta en [-720, +720] minutos entre horaReal y horaPlan.
 * Positivo = más tarde que el plan; negativo = más temprano que el plan.
 */
export function calcularDesfaseHorarioMin(horaReal: string, horaPlan: string): number {
  let diff = horaAMinutos(horaReal) - horaAMinutos(horaPlan);
  if (diff > 720) diff -= MINUTOS_DIA;
  if (diff < -720) diff += MINUTOS_DIA;
  return diff;
}

export function formatearDuracionHorasMin(minutos: number, conSigno: boolean = false): string {
  const redondeado = Math.round(Number.isFinite(minutos) ? minutos : 0);
  if (redondeado === 0) return '0m';
  const signo = conSigno ? (redondeado > 0 ? '+' : '-') : (redondeado < 0 ? '-' : '');
  const abs = Math.abs(redondeado);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return `${signo}${m}m`;
  if (m === 0) return `${signo}${h}h`;
  return `${signo}${h}h ${String(m).padStart(2, '0')}m`;
}

function formatearFechaLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Devuelve el arreglo de 7 fechas YYYY-MM-DD (Lunes a Domingo) de la semana
 * que contiene fechaReferenciaIso.
 */
export function obtenerRangoSemanaLunesADomingo(fechaReferenciaIso: string): string[] {
  const partes = String(fechaReferenciaIso || '').split('-').map(Number);
  const base =
    partes.length === 3 && !partes.some((n) => !Number.isFinite(n))
      ? new Date(partes[0], partes[1] - 1, partes[2])
      : new Date();
  const diaSemana = base.getDay(); // 0=Dom, 1=Lun, ..., 6=Sab
  const offsetALunes = diaSemana === 0 ? -6 : 1 - diaSemana;
  const lunes = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetALunes);

  const resultado: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(lunes.getFullYear(), lunes.getMonth(), lunes.getDate() + i);
    resultado.push(formatearFechaLocal(d));
  }
  return resultado;
}

/**
 * Resuelve por LWW (`updated_at` más reciente) un mapa único fecha_clave -> RegistroSuenoRecord.
 */
export function resolverRegistroEfectivoPorFecha(
  registros: RegistroSuenoRecord[]
): Map<string, RegistroSuenoRecord> {
  const mapa = new Map<string, RegistroSuenoRecord>();
  for (const reg of registros) {
    if (!reg || !reg.fecha_clave) continue;
    const previo = mapa.get(reg.fecha_clave);
    if (!previo) {
      mapa.set(reg.fecha_clave, reg);
      continue;
    }
    const tsNuevo = Date.parse(reg.updated_at || '') || 0;
    const tsPrevio = Date.parse(previo.updated_at || '') || 0;
    if (tsNuevo >= tsPrevio) {
      mapa.set(reg.fecha_clave, reg);
    }
  }
  return mapa;
}

export interface EvaluacionEstadoSueno {
  estado: EstadoCalidadSueno;
  etiqueta: string;
  deltaMin: number;
}

/**
 * Clasifica la duración efectiva frente a la meta en los 5 estados canónicos.
 */
export function evaluarEstadoSueno(
  duracionMin: number | null | undefined,
  metaMin: number
): EvaluacionEstadoSueno {
  if (duracionMin === null || duracionMin === undefined || !Number.isFinite(duracionMin) || duracionMin <= 0) {
    return {
      estado: 'SIN_REGISTRO',
      etiqueta: 'Sin registro',
      deltaMin: 0
    };
  }
  const metaSegura = Number.isFinite(metaMin) && metaMin > 0 ? metaMin : 480;
  const deltaMin = Math.round(duracionMin - metaSegura);

  if (deltaMin >= -15) {
    return { estado: 'OPTIMO', etiqueta: 'Optimo', deltaMin };
  }
  if (deltaMin >= -60) {
    return { estado: 'NORMAL', etiqueta: 'Normal', deltaMin };
  }
  if (deltaMin >= -120) {
    return { estado: 'BAJO', etiqueta: 'Bajo', deltaMin };
  }
  return { estado: 'MUY_POCO', etiqueta: 'Muy poco', deltaMin };
}

export interface ResultadoAlertaSiestaTardia {
  alerta: boolean;
  siestaConflictiva: SiestaRecord | null;
  minutosAntesDeDormir: number | null;
}

/**
 * Detecta si alguna siesta finaliza demasiado cerca de la hora de dormir planificada
 * (menor a umbralMin, por defecto 360 min = 6 horas).
 */
export function detectarAlertaSiestaTardia(
  siestas: SiestaRecord[] | undefined | null,
  horaDormirPlan: string,
  umbralMin: number = 360
): ResultadoAlertaSiestaTardia {
  if (!Array.isArray(siestas) || siestas.length === 0) {
    return { alerta: false, siestaConflictiva: null, minutosAntesDeDormir: null };
  }
  const dormirMin = horaAMinutos(horaDormirPlan);
  let minDistancia: number | null = null;
  let siestaMasCercana: SiestaRecord | null = null;

  for (const siesta of siestas) {
    if (!siesta || !siesta.hora_fin) continue;
    const finSiestaMin = horaAMinutos(siesta.hora_fin);
    let dist = dormirMin - finSiestaMin;
    if (dist < 0) dist += MINUTOS_DIA;
    if (dist < umbralMin && (minDistancia === null || dist < minDistancia)) {
      minDistancia = dist;
      siestaMasCercana = siesta;
    }
  }

  return {
    alerta: siestaMasCercana !== null,
    siestaConflictiva: siestaMasCercana,
    minutosAntesDeDormir: minDistancia
  };
}

function calcularDesviacionCircularMin(horasMin: number[]): number {
  if (horasMin.length < 2) return 0;
  let sumSin = 0;
  let sumCos = 0;
  for (const m of horasMin) {
    const angulo = (2 * Math.PI * (m % MINUTOS_DIA)) / MINUTOS_DIA;
    sumSin += Math.sin(angulo);
    sumCos += Math.cos(angulo);
  }
  const R = Math.sqrt(sumSin * sumSin + sumCos * sumCos) / horasMin.length;
  const rAcotado = Math.min(1, Math.max(0.0001, R));
  const stdRad = Math.sqrt(-2 * Math.log(rAcotado));
  return (stdRad * MINUTOS_DIA) / (2 * Math.PI);
}

function calcularMediaCircularMin(horasMin: number[]): number {
  let sumSin = 0;
  let sumCos = 0;
  for (const m of horasMin) {
    const angulo = (2 * Math.PI * (m % MINUTOS_DIA)) / MINUTOS_DIA;
    sumSin += Math.sin(angulo);
    sumCos += Math.cos(angulo);
  }
  const anguloMedio = Math.atan2(sumSin, sumCos);
  const normalizado = anguloMedio < 0 ? anguloMedio + 2 * Math.PI : anguloMedio;
  return (normalizado * MINUTOS_DIA) / (2 * Math.PI);
}

function calcularPuntoMedioSuenoMin(horaDormir: string, duracionMin: number): number {
  const ini = horaAMinutos(horaDormir);
  return (ini + duracionMin / 2) % MINUTOS_DIA;
}

export interface DiaResumenSueno {
  fecha: string;
  registro: RegistroSuenoRecord | null;
  planHoraDormir: string;
  planHoraDespertar: string;
  metaMin: number;
  duracionNocturnaMin: number;
  duracionSiestasMin: number;
  duracionTotalMin: number;
  deltaMin: number;
  estado: EstadoCalidadSueno;
  etiquetaEstado: string;
  desfaseDormirMin: number | null;
  desfaseDespertarMin: number | null;
}

export interface ResumenSemanalSueno {
  dias: DiaResumenSueno[];
  diasRegistrados: number;
  promedioNocturnoMin: number;
  promedioTotalMin: number;
  totalSiestasMin: number;
  cantidadSiestas: number;
  balanceSemanalMin: number;
  deudaSemanalMin: number;
  regularidadPct: number;
  jetlagSocialMin: number | null;
  promedioCalidad: number | null;
  promedioEnergia: number | null;
}

/**
 * Calcula el tablero completo de 7 días (Lunes a Domingo): balance/deuda,
 * regularidad circular, jetlag social y métricas de siestas.
 */
export function calcularResumenSemanalSueno(
  registros: RegistroSuenoRecord[],
  fechaReferenciaIso: string,
  config?: Partial<PlanSuenoConfig> | null
): ResumenSemanalSueno {
  const cfg = normalizarPlanSuenoConfig(config);
  const fechas = obtenerRangoSemanaLunesADomingo(fechaReferenciaIso);
  const mapa = resolverRegistroEfectivoPorFecha(registros);

  const dias: DiaResumenSueno[] = [];
  let diasRegistrados = 0;
  let sumaNocturna = 0;
  let sumaTotal = 0;
  let totalSiestasMin = 0;
  let cantidadSiestas = 0;
  let balanceSemanalMin = 0;

  const horasDormirMin: number[] = [];
  const horasDespertarMin: number[] = [];
  const puntosMediosLV: number[] = [];
  const puntosMediosSD: number[] = [];
  const calidades: number[] = [];
  const energias: number[] = [];

  for (const fecha of fechas) {
    const plan = obtenerPlanParaFecha(fecha, cfg);
    const reg = mapa.get(fecha) || null;

    if (!reg) {
      dias.push({
        fecha,
        registro: null,
        planHoraDormir: plan.horaDormir,
        planHoraDespertar: plan.horaDespertar,
        metaMin: plan.duracionMetaMin,
        duracionNocturnaMin: 0,
        duracionSiestasMin: 0,
        duracionTotalMin: 0,
        deltaMin: 0,
        estado: 'SIN_REGISTRO',
        etiquetaEstado: 'Sin registro',
        desfaseDormirMin: null,
        desfaseDespertarMin: null
      });
      continue;
    }

    const duracionNocturnaMin =
      Number.isFinite(reg.duracion_real_min) && reg.duracion_real_min > 0
        ? Math.round(reg.duracion_real_min)
        : calcularDuracionEntreHorasMin(reg.hora_dormir, reg.hora_despertar, reg.despertares_min || 0);

    const tieneNocheReal =
      esHoraValidaHHMM(reg.hora_dormir) &&
      esHoraValidaHHMM(reg.hora_despertar) &&
      duracionNocturnaMin > 0;

    const siestas = Array.isArray(reg.siestas_json) ? reg.siestas_json : [];
    const duracionSiestasMin = siestas.reduce((acc, s) => {
      const d = Number.isFinite(s.duracion_min) && s.duracion_min > 0
        ? Math.round(s.duracion_min)
        : calcularDuracionEntreHorasMin(s.hora_inicio, s.hora_fin, 0);
      return acc + d;
    }, 0);

    const duracionTotalMin = (tieneNocheReal ? duracionNocturnaMin : 0) + duracionSiestasMin;
    totalSiestasMin += duracionSiestasMin;
    cantidadSiestas += siestas.length;

    if (!tieneNocheReal) {
      // Registro de solo siesta: no contaminar promedio nocturno, regularidad ni jetlag social
      dias.push({
        fecha,
        registro: reg,
        planHoraDormir: plan.horaDormir,
        planHoraDespertar: plan.horaDespertar,
        metaMin: plan.duracionMetaMin,
        duracionNocturnaMin: 0,
        duracionSiestasMin,
        duracionTotalMin,
        deltaMin: 0,
        estado: 'SIN_REGISTRO',
        etiquetaEstado: duracionSiestasMin > 0 ? 'Solo siesta' : 'Sin registro',
        desfaseDormirMin: null,
        desfaseDespertarMin: null
      });
      continue;
    }

    const duracionEvaluada = cfg.incluir_siestas_en_balance ? duracionTotalMin : duracionNocturnaMin;
    const evaluacion = evaluarEstadoSueno(duracionEvaluada, plan.duracionMetaMin);

    diasRegistrados += 1;
    sumaNocturna += duracionNocturnaMin;
    sumaTotal += duracionTotalMin;
    balanceSemanalMin += evaluacion.deltaMin;

    horasDormirMin.push(horaAMinutos(reg.hora_dormir));
    horasDespertarMin.push(horaAMinutos(reg.hora_despertar));

    const puntoMedio = calcularPuntoMedioSuenoMin(reg.hora_dormir, duracionNocturnaMin);
    if (esFinDeSemanaIso(fecha)) {
      puntosMediosSD.push(puntoMedio);
    } else {
      puntosMediosLV.push(puntoMedio);
    }

    if (typeof reg.calidad_1_5 === 'number' && reg.calidad_1_5 >= 1 && reg.calidad_1_5 <= 5) {
      calidades.push(reg.calidad_1_5);
    }
    if (typeof reg.energia_despertar_1_5 === 'number' && reg.energia_despertar_1_5 >= 1 && reg.energia_despertar_1_5 <= 5) {
      energias.push(reg.energia_despertar_1_5);
    }

    dias.push({
      fecha,
      registro: reg,
      planHoraDormir: plan.horaDormir,
      planHoraDespertar: plan.horaDespertar,
      metaMin: plan.duracionMetaMin,
      duracionNocturnaMin,
      duracionSiestasMin,
      duracionTotalMin,
      deltaMin: evaluacion.deltaMin,
      estado: evaluacion.estado,
      etiquetaEstado: evaluacion.etiqueta,
      desfaseDormirMin: calcularDesfaseHorarioMin(reg.hora_dormir, plan.horaDormir),
      desfaseDespertarMin: calcularDesfaseHorarioMin(reg.hora_despertar, plan.horaDespertar)
    });
  }

  let regularidadPct = 0;
  if (diasRegistrados === 1) {
    regularidadPct = 100;
  } else if (diasRegistrados >= 2) {
    const stdDormir = calcularDesviacionCircularMin(horasDormirMin);
    const stdDespertar = calcularDesviacionCircularMin(horasDespertarMin);
    const stdPromedio = (stdDormir + stdDespertar) / 2;
    regularidadPct = Math.round(Math.max(0, Math.min(100, 100 - (stdPromedio / 120) * 100)));
  }

  let jetlagSocialMin: number | null = null;
  if (puntosMediosLV.length > 0 && puntosMediosSD.length > 0) {
    const mediaLV = calcularMediaCircularMin(puntosMediosLV);
    const mediaSD = calcularMediaCircularMin(puntosMediosSD);
    let diff = mediaSD - mediaLV;
    if (diff > 720) diff -= MINUTOS_DIA;
    if (diff < -720) diff += MINUTOS_DIA;
    jetlagSocialMin = Math.round(Math.abs(diff));
  }

  return {
    dias,
    diasRegistrados,
    promedioNocturnoMin: diasRegistrados > 0 ? Math.round(sumaNocturna / diasRegistrados) : 0,
    promedioTotalMin: diasRegistrados > 0 ? Math.round(sumaTotal / diasRegistrados) : 0,
    totalSiestasMin,
    cantidadSiestas,
    balanceSemanalMin,
    deudaSemanalMin: balanceSemanalMin < 0 ? Math.abs(balanceSemanalMin) : 0,
    regularidadPct,
    jetlagSocialMin,
    promedioCalidad:
      calidades.length > 0
        ? Number((calidades.reduce((a, b) => a + b, 0) / calidades.length).toFixed(1))
        : null,
    promedioEnergia:
      energias.length > 0
        ? Number((energias.reduce((a, b) => a + b, 0) / energias.length).toFixed(1))
        : null
  };
}

export interface FranjaSuenoVisual {
  tipo: 'AMANECER' | 'NOCHE';
  horaInicio: string;
  horaFin: string;
  inicioMin: number;
  finMin: number;
  esReal: boolean;
  duracionMin: number;
}

/**
 * Calcula las franjas visuales de sueño visibles dentro de la ventana del día
 * (por defecto [05:00, 23:59]) para proyectar en el Calendario Interno sin
 * computar contra la capacidad laboral diaria.
 */
export function calcularFranjasSuenoVisiblesEnDia(
  fechaIso: string,
  registroDelDia: RegistroSuenoRecord | null | undefined,
  registroDiaSiguiente: RegistroSuenoRecord | null | undefined,
  config?: Partial<PlanSuenoConfig> | null,
  inicioVentanaMin: number = 300,
  finVentanaMin: number = 1439
): FranjaSuenoVisual[] {
  const cfg = normalizarPlanSuenoConfig(config);
  const planHoy = obtenerPlanParaFecha(fechaIso, cfg);
  const franjas: FranjaSuenoVisual[] = [];

  // 1. Franja AMANECER: cierre del descanso nocturno que termina en fechaIso
  const tieneDespertarReal = Boolean(
    registroDelDia &&
      esHoraValidaHHMM(registroDelDia.hora_dormir) &&
      esHoraValidaHHMM(registroDelDia.hora_despertar)
  );
  const horaDespertarEfectiva = tieneDespertarReal
    ? registroDelDia!.hora_despertar
    : planHoy.horaDespertar;
  const despertarMin = horaAMinutos(horaDespertarEfectiva);
  if (despertarMin > inicioVentanaMin) {
    const finAcotado = Math.min(despertarMin, finVentanaMin);
    if (finAcotado > inicioVentanaMin) {
      franjas.push({
        tipo: 'AMANECER',
        horaInicio: minutosAHora(inicioVentanaMin),
        horaFin: minutosAHora(finAcotado),
        inicioMin: inicioVentanaMin,
        finMin: finAcotado,
        esReal: tieneDespertarReal,
        duracionMin: finAcotado - inicioVentanaMin
      });
    }
  }

  // 2. Franja NOCHE: inicio del descanso nocturno de la noche de fechaIso
  const tieneDormirReal = Boolean(
    registroDiaSiguiente &&
      esHoraValidaHHMM(registroDiaSiguiente.hora_dormir) &&
      esHoraValidaHHMM(registroDiaSiguiente.hora_despertar)
  );
  const horaDormirEfectiva = tieneDormirReal
    ? registroDiaSiguiente!.hora_dormir
    : planHoy.horaDormir;
  const dormirMin = horaAMinutos(horaDormirEfectiva);
  // Solo proyectar en la noche de fechaIso si la hora de dormir ocurre antes de medianoche (>= 12:00)
  if (dormirMin >= 720 && dormirMin < finVentanaMin) {
    const iniAcotado = Math.max(dormirMin, inicioVentanaMin);
    if (finVentanaMin > iniAcotado) {
      franjas.push({
        tipo: 'NOCHE',
        horaInicio: minutosAHora(iniAcotado),
        horaFin: minutosAHora(finVentanaMin),
        inicioMin: iniAcotado,
        finMin: finVentanaMin,
        esReal: tieneDormirReal,
        duracionMin: finVentanaMin - iniAcotado
      });
    }
  }

  return franjas;
}
