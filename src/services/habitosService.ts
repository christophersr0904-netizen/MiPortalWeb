import { db, registrarTombstone } from '../db/db';
import type { ActividadPersonal, SubtareaPaso, FrecuenciaCiclo, TareaRecord, HabitoLogRecord } from '../types';
import { generarCodigoCorrelativoSeguro } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuid';
import { calcularDesfaseDias } from '../utils/metricasEjecucionHelpers';
import {
  sincronizarCreacionCalendar,
  sincronizarActualizacionCalendar,
  sincronizarEliminacionCalendar,
  type ResultadoCalendarSync
} from './calendarSyncService';
import { syncManager } from './syncManager';
import {
  aplicarCountEnRegla,
  contarOcurrenciasAntesDeFecha,
  eliminarCountDeRegla,
  extraerCountDeRegla,
  normalizarFechaIso
} from '../utils/recurrenceEngine';

/**
 * ============================================================================
 * MOTOR DE NEGOCIO: HÁBITOS, RACHAS, CICLOS Y RESCATE CUANTITATIVO
 * Portado exacto de ActividadesService.js y TareasService.js a TypeScript Local-First
 * ============================================================================
 */

import { formatFechaIsoLocal } from '../utils/timeFormatters';
export { formatFechaIsoLocal };

/**
 * Evaluación única y canónica de cumplimiento diario para Tablero, Tarjeta y KPIs.
 * Evita falsos negativos en hábitos con mora histórica (ultima_fecha_completado === hoyStr)
 * y falsos positivos tras desmarcar (eliminando heurísticos de updated_at).
 */
export function esActividadCompletadaHoy(
  act: ActividadPersonal | undefined | null,
  hoyStr: string = formatFechaIsoLocal()
): boolean {
  if (!act) return false;
  if (act.estado === '04_Completado') return true;
  if (act.ultima_fecha_completado === hoyStr) return true;
  if (Array.isArray(act.historial_fechas) && act.historial_fechas.includes(hoyStr)) return true;

  const tieneRecurrencia = Boolean(
    (act.frecuencia_ciclo && act.frecuencia_ciclo !== 'NINGUNA') ||
    (act.regla_repeticion && act.regla_repeticion.trim() !== '')
  );
  const esRutinaria = act.tipo_compromiso === 'HABITUAL' || tieneRecurrencia;
  const fProgLimpia = (act.fecha_programada || '').split(/[\sT]/)[0];

  if (esRutinaria && fProgLimpia > hoyStr && (act.racha_actual || 0) > 0) {
    return true;
  }

  return false;
}

/**
 * Calcula la primera fecha válida según la frecuencia o regla de días permitidos.
 */
export function calcularProximaFechaValida(
  fechaBaseStr: string,
  frecuenciaCiclo: FrecuenciaCiclo = 'DIARIA',
  reglaRepeticion: string = '',
  diasSeleccionados?: number[]
): string {
  if (!fechaBaseStr) {
    fechaBaseStr = formatFechaIsoLocal(new Date());
  }

  const partes = String(fechaBaseStr).split(/[\sT]/)[0].split('-');
  if (partes.length !== 3) return fechaBaseStr;

  const d = new Date(parseInt(partes[0], 10), parseInt(partes[1], 10) - 1, parseInt(partes[2], 10), 12, 0, 0);
  const freq = String(frecuenciaCiclo || 'DIARIA').toUpperCase().trim();
  const regla = String(reglaRepeticion || '').toUpperCase().trim();

  let diasPermitidos: number[] = [];

  // 1. Días estructurados como array numérico (0=Domingo, 1=Lunes .. 6=Sábado)
  if (Array.isArray(diasSeleccionados) && diasSeleccionados.length > 0) {
    diasSeleccionados.forEach((num) => {
      let n = parseInt(String(num), 10);
      if (!isNaN(n)) {
        if (n === 7) n = 0; // Domingo normalizado a 0
        if (n >= 0 && n <= 6 && !diasPermitidos.includes(n)) {
          diasPermitidos.push(n);
        }
      }
    });
  }

  // 2. Reglas textuales si no se especificaron números
  if (diasPermitidos.length === 0) {
    if (freq === 'DIARIA_LABORAL' || regla === 'L-V') {
      diasPermitidos = [1, 2, 3, 4, 5];
    } else if (freq === 'FIN_SEMANA' || regla === 'DIAS:S,D') {
      diasPermitidos = [0, 6];
    } else if (regla.startsWith('DIAS:') || /^[A-Z,]+$/.test(regla.trim().toUpperCase())) {
      const mapeo: Record<string, number> = {
        'L': 1, 'LU': 1, 'LUN': 1,
        'M': 2, 'MA': 2, 'MAR': 2,
        'X': 3, 'MI': 3, 'MIER': 3,
        'J': 4, 'JU': 4, 'JUE': 4,
        'V': 5, 'VI': 5, 'VIE': 5,
        'S': 6, 'SA': 6, 'SAB': 6,
        'D': 0, 'DO': 0, 'DOM': 0
      };
      const strTokens = regla.startsWith('DIAS:') ? regla.substring(5) : regla;
      const rawDias = strTokens.split(',');
      rawDias.forEach((diaToken) => {
        const tokenLimpio = diaToken.trim().toUpperCase();
        if (mapeo[tokenLimpio] !== undefined && !diasPermitidos.includes(mapeo[tokenLimpio])) {
          diasPermitidos.push(mapeo[tokenLimpio]);
        }
      });
    }
  }

  // Si existen restricciones de días, avanzar en bucle hasta encontrar la primera coincidencia
  if (diasPermitidos.length > 0) {
    for (let i = 0; i < 7; i++) {
      if (diasPermitidos.includes(d.getDay())) {
        break;
      }
      d.setDate(d.getDate() + 1);
    }
  }

  return formatFechaIsoLocal(d);
}

function avanzarUnMesLocalAcotado(anio: number, mesIdx: number, diaOriginal: number): Date {
  const mesDestino = mesIdx + 1;
  const ultimoDiaMesDestino = new Date(anio, mesDestino + 1, 0, 12, 0, 0).getDate();
  const diaFinal = Math.min(diaOriginal, ultimoDiaMesDestino);
  return new Date(anio, mesDestino, diaFinal, 12, 0, 0);
}

/**
 * Calcula el siguiente ciclo sumando el intervalo o evaluando el día siguiente para hábitos completados.
 * Acota el día al último día válido en MENSUAL (31 ene -> 28/29 feb) y salta `excepcionesFechas`.
 */
export function calcularSiguienteFechaCiclo(
  fechaBaseStr: string,
  frecuenciaCiclo: FrecuenciaCiclo = 'DIARIA',
  reglaRepeticion: string = '',
  diasSeleccionados?: number[],
  excepcionesFechas?: string[]
): string {
  const excepcionesSet = new Set(
    Array.isArray(excepcionesFechas)
      ? excepcionesFechas.map((f) => normalizarFechaIso(f)).filter(Boolean)
      : []
  );

  const avanzarUnPaso = (fechaActual: string): string => {
    const partes = String(fechaActual).split(/[\sT]/)[0].split('-');
    const anio = parseInt(partes[0], 10);
    const mesIdx = parseInt(partes[1], 10) - 1;
    const dia = parseInt(partes[2], 10);
    const d = new Date(anio, mesIdx, dia, 12, 0, 0);

    if (frecuenciaCiclo === 'SEMANAL') {
      d.setDate(d.getDate() + 7);
      return formatFechaIsoLocal(d);
    }
    if (frecuenciaCiclo === 'QUINCENAL') {
      d.setDate(d.getDate() + 14);
      return formatFechaIsoLocal(d);
    }
    if (frecuenciaCiclo === 'MENSUAL') {
      return formatFechaIsoLocal(avanzarUnMesLocalAcotado(anio, mesIdx, dia));
    }

    // Por defecto DIARIA o basada en días de la semana: avanzar al día siguiente e iterar
    d.setDate(d.getDate() + 1);
    const mananaStr = formatFechaIsoLocal(d);
    return calcularProximaFechaValida(mananaStr, frecuenciaCiclo, reglaRepeticion, diasSeleccionados);
  };

  let candidata = avanzarUnPaso(fechaBaseStr);
  let intentos = 0;
  while (excepcionesSet.has(candidata) && intentos < 365) {
    candidata = avanzarUnPaso(candidata);
    intentos += 1;
  }
  return candidata;
}

export type ModoResolucionMora = 'AVANZAR_UN_PASO' | 'SALTO_A_HOY';

/**
 * Marca como completada o pendiente una actividad personal, aplicando avance de ciclo y racha.
 */
export async function completarActividadPersonalLocal(
  actividad: ActividadPersonal,
  completar: boolean,
  modoMora: ModoResolucionMora = 'AVANZAR_UN_PASO',
  fechaProgramadaOcurrencia?: string
): Promise<{
  actividadActualizada: ActividadPersonal;
  esRepetida: boolean;
  nuevaRacha: number;
}> {
  let actividadBase = actividad;
  try {
    const fresca = await db.actividades_personales.get(actividad.id);
    if (fresca) actividadBase = fresca;
  } catch {
    // Fallback al snapshot recibido si IndexedDB no está disponible en entorno de test
  }

  const rachaActual = actividadBase.racha_actual || 0;
  const tieneRecurrencia = Boolean(
    (actividadBase.frecuencia_ciclo && actividadBase.frecuencia_ciclo !== 'NINGUNA') ||
    (actividadBase.regla_repeticion && actividadBase.regla_repeticion.trim() !== '')
  );
  const esRutinaria = actividadBase.tipo_compromiso === 'HABITUAL' || tieneRecurrencia;

  const hoyD = new Date();
  const hoyStr = formatFechaIsoLocal(hoyD);
  const ayerD = new Date(hoyD.getFullYear(), hoyD.getMonth(), hoyD.getDate() - 1, 12, 0, 0);
  const ayerStr = formatFechaIsoLocal(ayerD);

  const fProgLimpia = normalizarFechaIso(actividadBase.fecha_programada);
  const fechaOcurrenciaNorm = normalizarFechaIso(fechaProgramadaOcurrencia);
  const fechaObjetivoLog =
    fechaOcurrenciaNorm || (modoMora === 'SALTO_A_HOY' ? hoyStr : fProgLimpia || hoyStr);

  // Idempotencia ante doble clic rápido cuando el ciclo objetivo ya fue completado
  if (
    completar &&
    !fechaOcurrenciaNorm &&
    actividadBase.ultima_fecha_completado === hoyStr &&
    (esRutinaria ? fProgLimpia > hoyStr : actividadBase.estado === '04_Completado')
  ) {
    return {
      actividadActualizada: actividadBase,
      esRepetida: esRutinaria,
      nuevaRacha: rachaActual
    };
  }

  // 1. Cálculo de Racha: validación de mora y blindaje contra doble conteo en el mismo día
  let nuevaRacha = rachaActual;
  if (completar) {
    if (!esRutinaria) {
      nuevaRacha = rachaActual;
    } else if (actividadBase.ultima_fecha_completado === hoyStr) {
      // Ya se sumó cumplimiento hoy: impedir doble incremento de racha
      nuevaRacha = rachaActual;
    } else {
      const estaEnMora = fProgLimpia < hoyStr;
      const ultimaComp = actividadBase.ultima_fecha_completado;
      if (estaEnMora && (!ultimaComp || ultimaComp < ayerStr)) {
        // Rompe racha por discontinuidad temporal al arrastrar mora
        nuevaRacha = 1;
      } else {
        nuevaRacha = rachaActual + 1;
      }
    }
  } else {
    nuevaRacha = esRutinaria ? Math.max(0, rachaActual - 1) : rachaActual;
  }

  // 2. Avance de ciclo y reinicio de estado para hábitos o actividades recurrentes
  let nuevoEstado = completar ? '04_Completado' : '02_Por_Hacer';
  let nuevaFecha = actividadBase.fecha_programada;
  let proximaFecha: string | undefined = actividadBase.proxima_fecha_programada;
  let ultimaFechaCompletado: string | undefined = actividadBase.ultima_fecha_completado;
  let esRepetida = false;

  if (completar) {
    ultimaFechaCompletado = hoyStr;
    if (esRutinaria && actividadBase.frecuencia_ciclo && actividadBase.frecuencia_ciclo !== 'NINGUNA') {
      const fechaBaseCalculo =
        modoMora === 'SALTO_A_HOY' ? hoyStr : fechaOcurrenciaNorm || actividadBase.fecha_programada;
      const prox = calcularSiguienteFechaCiclo(
        fechaBaseCalculo,
        actividadBase.frecuencia_ciclo,
        actividadBase.regla_repeticion,
        undefined,
        actividadBase.excepciones_fechas
      );
      nuevaFecha = prox;
      proximaFecha = prox;
      nuevoEstado = '02_Por_Hacer'; // Reabrir automáticamente para el siguiente ciclo o siguiente paso de mora
      esRepetida = true;
    }
  } else {
    // Reversión / desmarcar: limpiar completado de la ocurrencia objetivo e idempotencia de racha
    ultimaFechaCompletado = undefined;
    proximaFecha = undefined;
    nuevoEstado = '02_Por_Hacer';
    const fechaRetorno = fechaOcurrenciaNorm || hoyStr;
    if (esRutinaria && fProgLimpia && fProgLimpia > fechaRetorno) {
      nuevaFecha = fechaRetorno;
    }
  }

  // 3. Gestión de trazabilidad histórica en historial_fechas (indexado por fecha programada de la ocurrencia)
  const historialPrevio = Array.isArray(actividadBase.historial_fechas) ? [...actividadBase.historial_fechas] : [];
  let nuevoHistorial: string[];
  if (completar) {
    nuevoHistorial = historialPrevio.includes(fechaObjetivoLog)
      ? historialPrevio
      : [...historialPrevio, fechaObjetivoLog];
  } else {
    nuevoHistorial = historialPrevio.filter((f) => {
      const fNorm = normalizarFechaIso(f);
      if (fNorm === fechaObjetivoLog) return false;
      if (!fechaOcurrenciaNorm && fNorm === hoyStr) return false;
      return true;
    });
  }

  const nowIso = new Date().toISOString();
  const actividadActualizada: ActividadPersonal = {
    ...actividadBase,
    estado: nuevoEstado as ActividadPersonal['estado'],
    racha_actual: nuevaRacha,
    fecha_programada: nuevaFecha,
    ultima_fecha_completado: ultimaFechaCompletado,
    proxima_fecha_programada: proximaFecha,
    historial_fechas: nuevoHistorial,
    version: (actividadBase.version || 1) + 1,
    sync_status: 'pending',
    updated_at: nowIso
  };

  await db.actividades_personales.put(actividadActualizada);

  // REQ-METRICS-EXECUTION-02 / REQ-CALENDARIO-08: Registro automático de trazabilidad en habito_cumplimiento_logs
  try {
    if (completar) {
      const horaActual = `${String(hoyD.getHours()).padStart(2, '0')}:${String(hoyD.getMinutes()).padStart(2, '0')}`;
      const desfase = calcularDesfaseDias(fechaObjetivoLog, hoyStr) ?? 0;
      const duracion = Number(actividadBase.duracion_horas) || 0;
      const logPayload: HabitoLogRecord = {
        id: generateSafeUUID(),
        user_id: actividadBase.user_id || '00000000-0000-0000-0000-000000000001',
        habito_id: actividadBase.id,
        fecha_registro: hoyStr,
        hora_registro: horaActual,
        completado: true,
        valor_cuantitativo_sumado: 0,
        es_rescate: false,
        fecha_programada_original: fechaObjetivoLog,
        dias_desfase: desfase,
        duracion_estimada_horas: duracion,
        duracion_real_horas: duracion,
        created_at: nowIso,
        updated_at: nowIso,
        sync_status: 'pending'
      };
      await db.habito_cumplimiento_logs.put(logPayload);
    } else {
      // Reversión (R2 / REQ-CALENDARIO-08): registrar tombstone antes de eliminar logs de la ocurrencia objetivo
      const logsAEliminar = await db.habito_cumplimiento_logs
        .where('habito_id')
        .equals(actividadBase.id)
        .filter((l) => {
          const fOrig = normalizarFechaIso(l.fecha_programada_original);
          const fReg = normalizarFechaIso(l.fecha_registro);
          if (fOrig) return fOrig === fechaObjetivoLog;
          if (fReg === fechaObjetivoLog) return true;
          return !fechaOcurrenciaNorm && fReg === hoyStr;
        })
        .toArray();
      for (const l of logsAEliminar) {
        await registrarTombstone('habito_cumplimiento_logs', l.id);
        await db.habito_cumplimiento_logs.delete(l.id);
      }
    }
  } catch (errLog) {
    console.warn('[habitosService] Error gestionando habito_cumplimiento_logs:', formatearErrorHabitosLog(errLog));
  }

  // REQ-FIX-CALENDARIO-GCAL-02: Marcar como completado es una operación exclusiva de MiPortalWeb
  // y no debe mutar DTSTART ni disparar PATCH/POST en Google Calendar.

  return {
    actividadActualizada,
    esRepetida,
    nuevaRacha
  };
}

/** Alias canónico para completar/alternar completado */
export const alternarCompletadoActividad = completarActividadPersonalLocal;

/**
 * Registra un avance cuantitativo en un hábito o meta (Fase 4.8).
 * Evalúa rescate de racha diaria si avance >= nivel_rescate_minimo.
 */
function formatearErrorHabitosLog(err: unknown): unknown {
  return import.meta.env.DEV ? err : (err instanceof Error ? err.message : 'Error interno');
}

export async function registrarAvanceCuantitativoLocal(
  actividad: ActividadPersonal,
  valorAvance: number
): Promise<{
  actividadActualizada: ActividadPersonal;
  rachaRescatada: boolean;
  metaCompletada: boolean;
}> {
  let actividadBase = actividad;
  try {
    const fresca = await db.actividades_personales.get(actividad.id);
    if (fresca) actividadBase = fresca;
  } catch {
    // Fallback al snapshot recibido si IndexedDB no está disponible en entorno de test
  }

  const hoyStr = formatFechaIsoLocal();
  const valorParsed = parseFloat(String(valorAvance));
  const valorNum = Number.isFinite(valorParsed) ? Math.min(1_000_000_000, Math.max(0, valorParsed)) : 0;
  const acumParsed = parseFloat(String(actividadBase.valor_acumulado_actual || 0));
  const acumActual = Number.isFinite(acumParsed) ? Math.max(0, acumParsed) : 0;
  const nuevoAcumulado = Number((acumActual + valorNum).toFixed(4));

  const rescateParsed = parseFloat(String(actividadBase.nivel_rescate_minimo || 0));
  const nivelRescate = Number.isFinite(rescateParsed) ? Math.max(0, rescateParsed) : 0;
  const rachaActual = actividadBase.racha_actual || 0;
  let nuevaRacha = rachaActual;
  let rachaRescatada = false;
  let ultimaFechaCompletado = actividadBase.ultima_fecha_completado;
  const historialPrevio = Array.isArray(actividadBase.historial_fechas)
    ? [...actividadBase.historial_fechas]
    : [];
  let nuevoHistorial = historialPrevio;

  // Rescate de racha si el avance supera o iguala el nivel de rescate (máx. 1 incremento por día)
  if (nivelRescate > 0 && valorNum >= nivelRescate) {
    rachaRescatada = true;
    if (actividadBase.ultima_fecha_completado !== hoyStr) {
      nuevaRacha = rachaActual + 1;
      ultimaFechaCompletado = hoyStr;
      if (!nuevoHistorial.includes(hoyStr)) {
        nuevoHistorial.push(hoyStr);
      }
    }
  }

  // Verificación de cumplimiento de meta total
  const metaTotal = parseFloat(String(actividadBase.meta_objetivo_total || 0)) || 0;
  let metaCompletada = false;
  let nuevoEstado = actividadBase.estado;

  if (metaTotal > 0 && nuevoAcumulado >= metaTotal) {
    nuevoEstado = '04_Completado';
    metaCompletada = true;
    ultimaFechaCompletado = hoyStr;
    if (!nuevoHistorial.includes(hoyStr)) {
      nuevoHistorial.push(hoyStr);
    }
  }

  const nowIso = new Date().toISOString();
  const actividadActualizada: ActividadPersonal = {
    ...actividadBase,
    valor_acumulado_actual: nuevoAcumulado,
    racha_actual: nuevaRacha,
    estado: nuevoEstado,
    ultima_fecha_completado: ultimaFechaCompletado,
    historial_fechas: nuevoHistorial,
    version: (actividadBase.version || 1) + 1,
    sync_status: 'pending',
    updated_at: nowIso
  };

  await db.actividades_personales.put(actividadActualizada);

  // REQ-HABITOS-06 (R4): Registrar o acumular avance cuantitativo en habito_cumplimiento_logs
  try {
    if (valorNum > 0 && db.habito_cumplimiento_logs) {
      const logsDeHoy = await db.habito_cumplimiento_logs
        .where('habito_id')
        .equals(actividadBase.id)
        .filter((l) => l.fecha_registro === hoyStr)
        .toArray();

      if (logsDeHoy.length > 0) {
        const logExistente = logsDeHoy[0];
        const nuevoValorLog = Number(
          ((Number(logExistente.valor_cuantitativo_sumado) || 0) + valorNum).toFixed(2)
        );
        await db.habito_cumplimiento_logs.update(logExistente.id, {
          completado: true,
          valor_cuantitativo_sumado: nuevoValorLog,
          es_rescate: Boolean(logExistente.es_rescate || rachaRescatada),
          updated_at: nowIso,
          sync_status: 'pending'
        });
      } else {
        const ahoraD = new Date();
        const horaActual = `${String(ahoraD.getHours()).padStart(2, '0')}:${String(ahoraD.getMinutes()).padStart(2, '0')}`;
        const fProgLimpia = (actividadBase.fecha_programada || '').split(/[\sT]/)[0];
        const duracionEst = Number(actividadBase.duracion_horas) || 0;
        const nuevoLog: HabitoLogRecord = {
          id: generateSafeUUID(),
          user_id: actividadBase.user_id || '00000000-0000-0000-0000-000000000001',
          habito_id: actividadBase.id,
          fecha_registro: hoyStr,
          hora_registro: horaActual,
          completado: true,
          valor_cuantitativo_sumado: Number(valorNum.toFixed(2)),
          es_rescate: rachaRescatada,
          fecha_programada_original: fProgLimpia || undefined,
          dias_desfase: calcularDesfaseDias(fProgLimpia, hoyStr) ?? 0,
          duracion_estimada_horas: duracionEst,
          duracion_real_horas: duracionEst,
          created_at: nowIso,
          updated_at: nowIso,
          sync_status: 'pending'
        };
        await db.habito_cumplimiento_logs.put(nuevoLog);
      }
    }
  } catch (errLog) {
    console.warn('[habitosService] Error registrando avance cuantitativo en habito_cumplimiento_logs:', formatearErrorHabitosLog(errLog));
  }

  try {
    syncManager.syncPendingRecords().catch(() => {});
  } catch {
    // Modo offline tolerado
  }

  return {
    actividadActualizada,
    rachaRescatada,
    metaCompletada
  };
}

/**
 * REQ-HABITOS-06: Acredita esfuerzo real (en segundos) de una sesión Pomodoro en
 * `db.habito_cumplimiento_logs` para el hábito indicado.
 * Ignora sesiones menores a 10 segundos para evitar ruido accidental.
 */
export async function acreditarHorasFocoEnHabitoPorId(
  habitoId: string,
  duracionSegundos: number
): Promise<number | null> {
  if (!habitoId || !Number.isFinite(duracionSegundos) || duracionSegundos < 10) {
    return null;
  }

  const horasAcreditadas = Number((duracionSegundos / 3600).toFixed(4));
  if (horasAcreditadas <= 0) return null;

  const hoyStr = formatFechaIsoLocal();
  const nowIso = new Date().toISOString();
  const actividad = await db.actividades_personales.get(habitoId).catch(() => undefined);
  const duracionEstimada = Number(actividad?.duracion_horas || 0);

  const logsDeHoy = await db.habito_cumplimiento_logs
    .where('habito_id')
    .equals(habitoId)
    .filter((l) => l.fecha_registro === hoyStr)
    .toArray();

  let horasTotalesDia = horasAcreditadas;

  if (logsDeHoy.length > 0) {
    const logExistente = logsDeHoy[0];
    const baseReal = Number(logExistente.duracion_real_horas || 0);
    horasTotalesDia = Number((baseReal + horasAcreditadas).toFixed(4));
    await db.habito_cumplimiento_logs.update(logExistente.id, {
      duracion_real_horas: horasTotalesDia,
      duracion_estimada_horas:
        logExistente.duracion_estimada_horas !== undefined
          ? logExistente.duracion_estimada_horas
          : duracionEstimada,
      updated_at: nowIso,
      sync_status: 'pending'
    });
  } else {
    const ahoraD = new Date();
    const horaActual = `${String(ahoraD.getHours()).padStart(2, '0')}:${String(ahoraD.getMinutes()).padStart(2, '0')}`;
    const fProgLimpia = (actividad?.fecha_programada || '').split(/[\sT]/)[0];
    const nuevoLog: HabitoLogRecord = {
      id: generateSafeUUID(),
      user_id: actividad?.user_id || '00000000-0000-0000-0000-000000000001',
      habito_id: habitoId,
      fecha_registro: hoyStr,
      hora_registro: horaActual,
      completado: false,
      valor_cuantitativo_sumado: 0,
      es_rescate: false,
      fecha_programada_original: fProgLimpia || undefined,
      dias_desfase: calcularDesfaseDias(fProgLimpia, hoyStr) ?? 0,
      duracion_estimada_horas: duracionEstimada,
      duracion_real_horas: horasTotalesDia,
      created_at: nowIso,
      updated_at: nowIso,
      sync_status: 'pending'
    };
    await db.habito_cumplimiento_logs.put(nuevoLog);
  }

  try {
    syncManager.syncPendingRecords().catch(() => {});
  } catch {
    // Modo offline tolerado
  }

  return Number(horasTotalesDia.toFixed(2));
}

/**
 * ============================================================================
 * MOTOR DE SUBTAREAS: VALIDACIÓN SECUENCIAL Y DESMARCADO EN CASCADA
 * ============================================================================
 */

/**
 * Marca o desmarca una subtarea aplicando la regla secuencial para marcar y desmarcado en cascada.
 */
export async function toggleSubtareaSecuencialLocal(
  idSubtarea: string,
  completadoDeseado?: boolean
): Promise<{
  success: boolean;
  error?: string;
  pasosActualizados?: SubtareaPaso[];
}> {
  const targetPaso = await db.subtareas_pasos.get(idSubtarea);
  if (!targetPaso) {
    return { success: false, error: `Subtarea no encontrada: ${idSubtarea}` };
  }

  const idPadre = targetPaso.id_padre_vinculado;
  const todosLosPasos = await db.subtareas_pasos
    .where('id_padre_vinculado')
    .equals(idPadre)
    .toArray();

  todosLosPasos.sort((a, b) => a.numero_paso - b.numero_paso);

  const deseadoBool = (completadoDeseado === undefined) ? !targetPaso.completado : Boolean(completadoDeseado);
  const nowIso = new Date().toISOString();
  const pasosModificados: SubtareaPaso[] = [];

  if (deseadoBool) {
    // REGLA SECUENCIAL: Para marcar el Paso N (N > 1), todos los pasos anteriores (1 .. N-1) deben estar completados.
    const predecesoresIncompletos = todosLosPasos.filter(
      (p) => p.numero_paso < targetPaso.numero_paso && !p.completado
    );

    if (predecesoresIncompletos.length > 0) {
      const faltante = predecesoresIncompletos[0];
      return {
        success: false,
        error: `Secuencia bloqueada: Debes completar primero el Paso ${faltante.numero_paso} ("${faltante.descripcion_paso}")`
      };
    }

    targetPaso.completado = true;
    targetPaso.fecha_completado = nowIso;
    targetPaso.version = (targetPaso.version || 1) + 1;
    targetPaso.sync_status = 'pending';
    targetPaso.updated_at = nowIso;
    pasosModificados.push(targetPaso);
  } else {
    // REGLA DE DESMARCADO EN CASCADA: Si se desmarca el Paso N, se desmarca este y TODOS los pasos posteriores (Paso > N)
    targetPaso.completado = false;
    targetPaso.fecha_completado = undefined;
    targetPaso.version = (targetPaso.version || 1) + 1;
    targetPaso.sync_status = 'pending';
    targetPaso.updated_at = nowIso;
    pasosModificados.push(targetPaso);

    for (const p of todosLosPasos) {
      if (p.numero_paso > targetPaso.numero_paso && p.completado) {
        p.completado = false;
        p.fecha_completado = undefined;
        p.version = (p.version || 1) + 1;
        p.sync_status = 'pending';
        p.updated_at = nowIso;
        pasosModificados.push(p);
      }
    }
  }

  await db.subtareas_pasos.bulkPut(pasosModificados);

  return {
    success: true,
    pasosActualizados: pasosModificados
  };
}

/**
 * ============================================================================
 * MOTOR DE ALCANCE DE RECURRENCIA (REQ-HAB-04: Scope-Aware Edit & Delete)
 * ============================================================================
 */

/**
 * Elimina una actividad personal considerando el alcance de recurrencia (SINGLE, FUTURE, ALL).
 */
export async function eliminarActividadConAlcance(
  id: string,
  alcance: 'SINGLE' | 'FUTURE' | 'ALL',
  fechaReferencia: string
): Promise<{ success: boolean; alcanceAplicado: 'SINGLE' | 'FUTURE' | 'ALL'; calendarResult?: ResultadoCalendarSync }> {
  const act = await db.actividades_personales.get(id);
  if (!act) {
    return { success: false, alcanceAplicado: alcance };
  }

  const tieneRecurrencia = Boolean(
    (act.frecuencia_ciclo && act.frecuencia_ciclo !== 'NINGUNA') ||
    (act.regla_repeticion && act.regla_repeticion.trim() !== '') ||
    act.tipo_compromiso === 'HABITUAL'
  );

  // Si no es recurrente o el alcance es ALL: eliminar registro por completo + huérfanos
  if (!tieneRecurrencia || alcance === 'ALL') {
    await registrarTombstone('actividades_personales', id);
    await db.actividades_personales.delete(id);

    const padresAEliminar = Array.from(new Set([act.codigo_legado, id].filter(Boolean) as string[]));
    for (const padreRef of padresAEliminar) {
      try {
        const subs = await db.subtareas_pasos.where('id_padre_vinculado').equals(padreRef).toArray?.();
        if (Array.isArray(subs)) {
          for (const sub of subs) {
            await registrarTombstone('subtareas_pasos', sub.id);
          }
        }
      } catch {
        // Ignorar si toArray no está disponible en mocks parciales
      }
      await db.subtareas_pasos.where('id_padre_vinculado').equals(padreRef).delete();
    }

    // Limpiar vínculos hábito-meta huérfanos con tombstones
    try {
      if (db.habitos_metas_vinculos && typeof db.habitos_metas_vinculos.where === 'function') {
        const vinculos = await db.habitos_metas_vinculos.where('habito_id').anyOf(padresAEliminar).toArray();
        for (const v of vinculos) {
          await registrarTombstone('habitos_metas_vinculos', v.id);
          await db.habitos_metas_vinculos.delete(v.id);
        }
      }
    } catch {
      // Tolerancia en mocks parciales
    }

    // Limpiar logs de cumplimiento huérfanos con tombstones
    try {
      if (db.habito_cumplimiento_logs && typeof db.habito_cumplimiento_logs.where === 'function') {
        const logs = await db.habito_cumplimiento_logs.where('habito_id').anyOf(padresAEliminar).toArray();
        for (const l of logs) {
          await registrarTombstone('habito_cumplimiento_logs', l.id);
          await db.habito_cumplimiento_logs.delete(l.id);
        }
      }
    } catch {
      // Tolerancia en mocks parciales
    }

    let calendarResult: ResultadoCalendarSync | undefined;
    if (act.agendado_calendar === 'Sí' || Boolean(act.id_evento_calendar)) {
      calendarResult = await sincronizarEliminacionCalendar(act, 'ALL', fechaReferencia).catch((e) => {
        console.warn('[habitosService] Fallo en sincronización Calendar (DELETE ALL):', formatearErrorHabitosLog(e));
        return undefined;
      });
    }

    syncManager.syncPendingRecords().catch(() => {});
    return { success: true, alcanceAplicado: 'ALL', calendarResult };
  }

  const nowIso = new Date().toISOString();
  const hoyStr = formatFechaIsoLocal(new Date());
  const fechaRefNorm = normalizarFechaIso(fechaReferencia) || hoyStr;

  if (alcance === 'SINGLE') {
    // SINGLE: Registrar fechaRefNorm en excepciones_fechas y avanzar fecha_programada
    const excepciones = Array.isArray(act.excepciones_fechas) ? [...act.excepciones_fechas] : [];
    if (!excepciones.includes(fechaRefNorm)) {
      excepciones.push(fechaRefNorm);
    }

    let proximaFecha = act.fecha_programada;
    if (normalizarFechaIso(act.fecha_programada) === fechaRefNorm) {
      const baseD = new Date(fechaRefNorm + 'T12:00:00');
      baseD.setDate(baseD.getDate() + 1);
      proximaFecha = calcularProximaFechaValida(
        formatFechaIsoLocal(baseD),
        act.frecuencia_ciclo,
        act.regla_repeticion
      );
    }

    await db.actividades_personales.update(id, {
      excepciones_fechas: excepciones,
      fecha_programada: proximaFecha,
      version: (act.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    });

    let calendarResult: ResultadoCalendarSync | undefined;
    if (act.agendado_calendar === 'Sí' || Boolean(act.id_evento_calendar)) {
      const actActualizada: ActividadPersonal = {
        ...act,
        excepciones_fechas: excepciones,
        fecha_programada: proximaFecha
      };
      calendarResult = await sincronizarEliminacionCalendar(actActualizada, 'SINGLE', fechaRefNorm).catch((e) => {
        console.warn('[habitosService] Fallo en sincronización Calendar (DELETE SINGLE):', formatearErrorHabitosLog(e));
        return undefined;
      });
    }

    syncManager.syncPendingRecords().catch(() => {});
    return { success: true, alcanceAplicado: 'SINGLE', calendarResult };
  }

  if (alcance === 'FUTURE') {
    // FUTURE: Actualizar la actividad fijando fecha_fin o archivando si fechaRefNorm <= hoy
    const dAnterior = new Date(fechaRefNorm + 'T12:00:00');
    dAnterior.setDate(dAnterior.getDate() - 1);
    const fechaFin = formatFechaIsoLocal(dAnterior);

    const updates: Partial<ActividadPersonal> = {
      fecha_fin: fechaFin,
      version: (act.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    };

    if (fechaRefNorm <= hoyStr) {
      updates.estado = '05_Archivado';
    }

    await db.actividades_personales.update(id, updates);

    let calendarResult: ResultadoCalendarSync | undefined;
    if (act.agendado_calendar === 'Sí' || Boolean(act.id_evento_calendar)) {
      calendarResult = await sincronizarEliminacionCalendar(
        { ...act, fecha_fin: fechaFin },
        'FUTURE',
        fechaReferencia
      ).catch((e) => {
        console.warn('[habitosService] Fallo en sincronización Calendar (DELETE FUTURE):', formatearErrorHabitosLog(e));
        return undefined;
      });
    }

    return { success: true, alcanceAplicado: 'FUTURE', calendarResult };
  }

  return { success: false, alcanceAplicado: alcance };
}

/**
 * Edita una actividad personal aplicando desacoplamiento de instancia (SINGLE),
 * corte de serie (FUTURE) o mutación maestra de toda la serie (ALL).
 */
export async function editarActividadConAlcance(
  actividadOriginal: ActividadPersonal,
  cambios: Partial<ActividadPersonal>,
  alcance: 'SINGLE' | 'FUTURE' | 'ALL',
  fechaReferencia: string
): Promise<{
  actividadPrincipal: ActividadPersonal;
  serieAnteriorRecortada?: ActividadPersonal;
  instanciaDesacoplada?: ActividadPersonal;
  alcanceAplicado: 'SINGLE' | 'FUTURE' | 'ALL';
  calendarResult?: ResultadoCalendarSync;
}> {
  const tieneRecurrencia = Boolean(
    (actividadOriginal.frecuencia_ciclo && actividadOriginal.frecuencia_ciclo !== 'NINGUNA') ||
    (actividadOriginal.regla_repeticion && actividadOriginal.regla_repeticion.trim() !== '') ||
    actividadOriginal.tipo_compromiso === 'HABITUAL'
  );

  const nowIso = new Date().toISOString();
  const fOrigInicio = normalizarFechaIso(actividadOriginal.fecha_programada);
  const fRef = normalizarFechaIso(fechaReferencia) || fOrigInicio;

  const esFutureDesdePrimeraOcurrencia =
    alcance === 'FUTURE' && Boolean(fOrigInicio && fRef && fRef <= fOrigInicio);

  // Si no es recurrente, el alcance es ALL o FUTURE inicia en la 1ra ocurrencia: mutación maestra directa
  if (!tieneRecurrencia || alcance === 'ALL' || esFutureDesdePrimeraOcurrencia) {
    const actualizada: ActividadPersonal = {
      ...actividadOriginal,
      ...cambios,
      id: actividadOriginal.id,
      codigo_legado: actividadOriginal.codigo_legado,
      version: (actividadOriginal.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    };
    if (extraerCountDeRegla(actualizada.regla_repeticion) !== null) {
      actualizada.fecha_fin = undefined;
    }
    await db.actividades_personales.put(actualizada);
    let calendarResult: ResultadoCalendarSync | undefined;
    if (actualizada.agendado_calendar === 'Sí' || Boolean(actualizada.id_evento_calendar)) {
      calendarResult = await sincronizarActualizacionCalendar(actualizada).catch((e) => {
        console.warn('[habitosService] Fallo en sincronización Calendar (EDIT ALL):', formatearErrorHabitosLog(e));
        return undefined;
      });
    }
    void syncManager.sincronizarTodo().catch(() => {});
    return { actividadPrincipal: actualizada, alcanceAplicado: 'ALL', calendarResult };
  }

  if (alcance === 'SINGLE') {
    // Desacoplamiento de instancia:
    // 1. Excluir fRef en la serie maestra
    const excepciones = Array.isArray(actividadOriginal.excepciones_fechas)
      ? [...actividadOriginal.excepciones_fechas]
      : [];
    if (fRef && !excepciones.includes(fRef)) {
      excepciones.push(fRef);
    }

    let nuevaFechaMaestra = actividadOriginal.fecha_programada;
    if (fOrigInicio === fRef && fRef) {
      const baseD = new Date(`${fRef}T12:00:00`);
      baseD.setDate(baseD.getDate() + 1);
      nuevaFechaMaestra = calcularProximaFechaValida(
        formatFechaIsoLocal(baseD),
        actividadOriginal.frecuencia_ciclo,
        actividadOriginal.regla_repeticion
      );
    }

    const maestraActualizada: ActividadPersonal = {
      ...actividadOriginal,
      excepciones_fechas: excepciones,
      fecha_programada: nuevaFechaMaestra,
      version: (actividadOriginal.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    };
    await db.actividades_personales.put(maestraActualizada);

    if (actividadOriginal.agendado_calendar === 'Sí' || Boolean(actividadOriginal.id_evento_calendar)) {
      await sincronizarEliminacionCalendar(maestraActualizada, 'SINGLE', fRef)
        .catch((e) => console.warn('[habitosService] Fallo excluyendo instancia previa en Calendar (EDIT SINGLE):', formatearErrorHabitosLog(e)));
    }

    // 2. Crear una instancia puntual desacoplada para la fecha referenciada (Anti-colisión)
    const fechaCambioNorm = normalizarFechaIso(cambios.fecha_programada);
    const fechaInstancia =
      fechaCambioNorm && fechaCambioNorm !== fOrigInicio ? fechaCambioNorm : fRef;
    const nuevoCodigo = await generarCodigoCorrelativoSeguro(db.actividades_personales, 'ACT', 3);
    const instanciaDesacoplada: ActividadPersonal = {
      ...actividadOriginal,
      ...cambios,
      id: generateSafeUUID(),
      codigo_legado: nuevoCodigo,
      tipo_compromiso: 'PUNTUAL',
      frecuencia_ciclo: 'NINGUNA',
      regla_repeticion: '',
      fecha_programada: fechaInstancia,
      fecha_fin: undefined,
      excepciones_fechas: [],
      actividad_padre_id: actividadOriginal.id,
      id_evento_calendar: undefined,
      version: 1,
      created_at: nowIso,
      updated_at: nowIso,
      sync_status: 'pending'
    };
    await db.actividades_personales.add(instanciaDesacoplada);

    let calendarResult: ResultadoCalendarSync | undefined;
    if (instanciaDesacoplada.agendado_calendar === 'Sí') {
      calendarResult = await sincronizarCreacionCalendar(instanciaDesacoplada).catch((e) => {
        console.warn('[habitosService] Fallo en sincronización Calendar (EDIT SINGLE):', formatearErrorHabitosLog(e));
        return undefined;
      });
    }

    void syncManager.sincronizarTodo().catch(() => {});

    return {
      actividadPrincipal: maestraActualizada,
      instanciaDesacoplada,
      alcanceAplicado: 'SINGLE',
      calendarResult
    };
  }

  if (alcance === 'FUTURE') {
    // Corte real de serie (REQ-UX-RECURRENCIA-07):
    // 1. Preservar intactas las sesiones #1..#N-1 en la serie original recortada hasta fRef - 1 día (o COUNT = N-1)
    const dAnterior = new Date(`${fRef}T12:00:00`);
    dAnterior.setDate(dAnterior.getDate() - 1);
    const fechaFinAnterior = formatFechaIsoLocal(dAnterior);

    const countOriginal = extraerCountDeRegla(actividadOriginal.regla_repeticion);
    const sesionesAnteriores = contarOcurrenciasAntesDeFecha(actividadOriginal, fRef);

    const maestraAnterior: ActividadPersonal = {
      ...actividadOriginal,
      ...(countOriginal !== null && sesionesAnteriores > 0
        ? {
            regla_repeticion: aplicarCountEnRegla(
              actividadOriginal.regla_repeticion,
              sesionesAnteriores
            ),
            fecha_fin: undefined
          }
        : {
            fecha_fin: fechaFinAnterior,
            regla_repeticion: eliminarCountDeRegla(actividadOriginal.regla_repeticion)
          }),
      version: (actividadOriginal.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    };
    await db.actividades_personales.put(maestraAnterior);

    if (actividadOriginal.agendado_calendar === 'Sí' || Boolean(actividadOriginal.id_evento_calendar)) {
      await sincronizarEliminacionCalendar(maestraAnterior, 'FUTURE', fRef)
        .catch((e) => console.warn('[habitosService] Fallo recortando serie anterior en Calendar (EDIT FUTURE):', formatearErrorHabitosLog(e)));
    }

    // 2. Crear nueva serie recurrente desde fRef (#N en adelante) con cambios aplicados y COUNT restante
    const fechaCambioNorm = normalizarFechaIso(cambios.fecha_programada);
    const fechaInicioNueva =
      fechaCambioNorm && fechaCambioNorm !== fOrigInicio ? fechaCambioNorm : fRef;

    let reglaNueva =
      cambios.regla_repeticion !== undefined
        ? cambios.regla_repeticion
        : actividadOriginal.regla_repeticion || '';
    let fechaFinNueva =
      cambios.fecha_fin !== undefined ? cambios.fecha_fin : actividadOriginal.fecha_fin;

    if (countOriginal !== null) {
      const countEnCambios =
        cambios.regla_repeticion !== undefined
          ? extraerCountDeRegla(cambios.regla_repeticion)
          : countOriginal;
      const cambioExplicitamenteAFechaFin =
        cambios.fecha_fin !== undefined && Boolean(normalizarFechaIso(cambios.fecha_fin));
      const mantuvoMismoCount =
        !cambioExplicitamenteAFechaFin && countEnCambios === countOriginal;

      if (mantuvoMismoCount) {
        const restantes = Math.max(1, countOriginal - sesionesAnteriores);
        reglaNueva = aplicarCountEnRegla(reglaNueva, restantes);
        fechaFinNueva = undefined;
      } else if (extraerCountDeRegla(reglaNueva) !== null) {
        fechaFinNueva = undefined;
      }
    } else if (extraerCountDeRegla(reglaNueva) !== null) {
      fechaFinNueva = undefined;
    }

    const nuevoCodigo = await generarCodigoCorrelativoSeguro(db.actividades_personales, 'ACT', 3);
    const nuevaSerieFutura: ActividadPersonal = {
      ...actividadOriginal,
      ...cambios,
      id: generateSafeUUID(),
      codigo_legado: nuevoCodigo,
      fecha_programada: fechaInicioNueva,
      fecha_fin: fechaFinNueva || undefined,
      regla_repeticion: reglaNueva,
      excepciones_fechas: [],
      historial_fechas: [],
      ultima_fecha_completado: undefined,
      racha_actual: 0,
      actividad_padre_id: actividadOriginal.id,
      id_evento_calendar: undefined,
      version: 1,
      created_at: nowIso,
      updated_at: nowIso,
      sync_status: 'pending'
    };
    await db.actividades_personales.add(nuevaSerieFutura);

    let calendarResult: ResultadoCalendarSync | undefined;
    if (nuevaSerieFutura.agendado_calendar === 'Sí') {
      calendarResult = await sincronizarCreacionCalendar(nuevaSerieFutura).catch((e) => {
        console.warn('[habitosService] Fallo en sincronización Calendar (EDIT FUTURE):', formatearErrorHabitosLog(e));
        return undefined;
      });
    }

    void syncManager.sincronizarTodo().catch(() => {});

    return {
      actividadPrincipal: nuevaSerieFutura,
      serieAnteriorRecortada: maestraAnterior,
      alcanceAplicado: 'FUTURE',
      calendarResult
    };
  }

  return { actividadPrincipal: actividadOriginal, alcanceAplicado: 'ALL' };
}

/**
 * DIAG-HABITOS-DATA-INSPECTION-104: Auto-hidratación y migración de vínculos entre Hábitos, Metas y Actividades/Tareas
 * Resuelve la ausencia de datos en IndexedDB cruzando proyectos afines, similitud semántica y metas macro.
 */
export async function autoHidratarVinculosHabitosActividades(): Promise<{
  metasPromovidas: number;
  tareasVinculadas: number;
}> {
  let metasPromovidas = 0;
  let tareasVinculadas = 0;

  try {
    // 1. REQ-FIX-HABITOS-META-CAL-DEFAULTS: No auto-crear metas desde actividades recurrentes.
    // La vinculación con metas_planes es estrictamente manual/explícita.
    metasPromovidas = 0;

    // 2. Cargar hábitos y tareas desde Dexie
    const [habitos, tareas] = await Promise.all([
      db.actividades_personales.toArray(),
      db.tareas.toArray()
    ]);

    if (!habitos.length || !tareas.length) {
      return { metasPromovidas, tareasVinculadas: 0 };
    }

    // Mapeo canónico de afinidad entre hábitos y códigos de proyecto o palabras clave
    const reglasAfinidad: Array<{
      codigoHabito: string;
      idProyecto?: string;
      keywords: string[];
    }> = [
        { codigoHabito: 'ACT-001', idProyecto: 'PRO-004', keywords: ['fuerza', 'gimnasio', 'entrenamiento', 'acondicionamiento'] },
        { codigoHabito: 'ACT-002', idProyecto: 'PRO-004', keywords: ['10k', 'carrera', 'series', 'atletismo', 'trote'] },
        { codigoHabito: 'ACT-003', idProyecto: 'PRO-001', keywords: ['pmp', 'simulador', 'estudio', 'examen', 'predictivo'] },
        { codigoHabito: 'ACT-004', idProyecto: 'PRO-001', keywords: ['lectura', 'libro', 'técnica', 'estudio'] },
        { codigoHabito: 'ACT-005', idProyecto: 'PRO-011', keywords: ['gasto', 'flujo', 'caja', 'conciliación', 'factura', 'ocr'] },
        { codigoHabito: 'ACT-006', idProyecto: 'PRO-002', keywords: ['inversión', 'portafolio', 'dividendo', 'broker', 'voo', 'qqq'] },
        { codigoHabito: 'ACT-011', idProyecto: 'PRO-008', keywords: ['pmo', 'ágil', 'gobernanza', 'dashboard', 'delivery', 'alineamiento'] },
        { codigoHabito: 'ACT-012', idProyecto: 'PRO-003', keywords: ['predial', 'inmueble', 'laredo', 'suministro', 'habilitación'] }
      ];

    const mapaHabitosPorCodigo = new Map<string, ActividadPersonal>();
    for (const h of habitos) {
      if (h.codigo_legado) mapaHabitosPorCodigo.set(h.codigo_legado, h);
    }

    type TareaConHabitoVinculado = TareaRecord & {
      habito_id?: string;
      habitoId?: string;
      habito_codigo?: string;
    };
    const tareasActualizadas: TareaRecord[] = [];

    for (const tar of tareas) {
      const tarExt = tar as TareaConHabitoVinculado;
      // Si la tarea ya tiene habito_id, verificar si es válido
      if (tarExt.habito_id || tarExt.habitoId) continue;

      let habitoAsignado: ActividadPersonal | undefined;

      // Buscar regla de afinidad coincidente
      for (const regla of reglasAfinidad) {
        const hab = mapaHabitosPorCodigo.get(regla.codigoHabito);
        if (!hab) continue;

        // Coincidencia por proyecto
        if (regla.idProyecto && tar.proyecto_codigo === regla.idProyecto) {
          habitoAsignado = hab;
          break;
        }

        // Coincidencia por palabras clave en nombre de tarea
        const nombreTarea = (tar.nombre_tarea_actividad || '').toLowerCase();
        if (regla.keywords.some((kw) => nombreTarea.includes(kw))) {
          habitoAsignado = hab;
          break;
        }
      }

      // Si no hubo afinidad específica, emparejar por similitud de palabras relevantes
      if (!habitoAsignado && habitos.length > 0) {
        const match = habitos.find((h) => {
          const nomH = (h.nombre_actividad || '').toLowerCase();
          const nomT = (tar.nombre_tarea_actividad || '').toLowerCase();
          return nomH.split(' ').some((palabra) => palabra.length > 4 && nomT.includes(palabra));
        });
        if (match) habitoAsignado = match;
      }

      if (habitoAsignado) {
        tarExt.habito_id = habitoAsignado.id;
        tarExt.habitoId = habitoAsignado.id;
        tarExt.habito_codigo = habitoAsignado.codigo_legado;
        tar.updated_at = new Date().toISOString();
        tar.sync_status = 'pending';
        tareasActualizadas.push(tar);
        tareasVinculadas++;
      }
    }

    if (tareasActualizadas.length > 0) {
      await db.tareas.bulkPut(tareasActualizadas);
    }
  } catch (err) {
    console.warn('[habitosService] Error durante auto-hidratación de vínculos:', formatearErrorHabitosLog(err));
  }

  return { metasPromovidas, tareasVinculadas };
}
