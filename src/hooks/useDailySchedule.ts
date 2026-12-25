/**
 * ============================================================================
 * ARCHIVO: src/hooks/useDailySchedule.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-DAILY-HUD-COCKPIT-EXEC-38
 * DESCRIPCIÓN: Hook reactivo unificado para alimentar la Cápsula Diaria Flotante,
 *              Cockpit de ejecución (Hoy/Mañana/Semana) y cálculo de ritmo horario.
 * ============================================================================
 */

import { useState, useEffect, useMemo, useCallback } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import { completarActividadPersonalLocal, type ModoResolucionMora } from '../services/habitosService';
import { actualizarTarea } from '../services/tareasService';
import { actualizarGasto } from '../services/gastosService';
import { actualizarIngreso } from '../services/ingresosService';
import { conciliarCuotaConGasto, revertirCuotaYGasto } from '../services/cuotasService';
import { syncManager } from '../services/syncManager';
import { esElementoArchivado, getProp, validarDoDSubtareas } from '../utils/entityNormalizer';
import { evaluarOcurrenciaEnFecha } from '../utils/recurrenceEngine';
import {
  generarEventosTarjetasEnRango,
  type EventoTarjetaCalendario
} from '../utils/tarjetasCalendarioHelpers';
import {
  calcularRangoHoraFinanciera,
  esEventoTarjetaSintetico
} from '../components/Cockpit/cockpitUiHelpers';
import { mostrarToastCobalt } from '../utils/toastCobalt';
import type { TareaRecord, ActividadPersonal, GastoRecord, IngresoRecord, CuotaRecord } from '../types';

let ultimoTimestampMutacionCockpitMs = 0;

/**
 * Registra el instante de la última mutación local iniciada desde el Cockpit
 * para proteger contra sobrescrituras del puente local al recuperar el foco (REQ-FIX-COCKPIT-CHECK-F1).
 */
export function marcarMutacionLocalCockpit(nowMs: number = Date.now()): void {
  ultimoTimestampMutacionCockpitMs = nowMs;
}

/**
 * Retorna true si ocurrió una mutación local en el Cockpit dentro de la ventana de protección.
 */
export function huboMutacionLocalCockpitReciente(
  ventanaMs: number = 5000,
  nowMs: number = Date.now()
): boolean {
  return ultimoTimestampMutacionCockpitMs > 0 && nowMs - ultimoTimestampMutacionCockpitMs < ventanaMs;
}

/**
 * Evaluación pura de cumplimiento de un hábito en una fecha específica del horizonte
 * (HOY / MANANA / SEMANA), evitando propagar el check-in de hoy a fechas futuras.
 */
export function evaluarCompletadoHabitoEnFecha(params: {
  esRutinaria: boolean;
  estadoAct: string;
  fProg: string;
  fechaActual: string;
  fechaItem: string;
  completadoHoy: boolean;
  histFechas: string[];
}): boolean {
  const { esRutinaria, estadoAct, fProg, fechaActual, fechaItem, completadoHoy, histFechas } = params;
  if (esRutinaria) {
    if (fechaItem === fechaActual) {
      return completadoHoy || histFechas.includes(fechaItem) || (estadoAct === '04_Completado' && fProg === fechaItem);
    }
    return histFechas.includes(fechaItem) || (estadoAct === '04_Completado' && fProg === fechaItem);
  }
  return estadoAct === '04_Completado' || (fechaItem === fechaActual && completadoHoy) || histFechas.includes(fechaItem);
}

export interface ResultadoToggleCockpit {
  ok: boolean;
  bloqueadoDoD?: { pendientes: number; total: number };
}

/**
 * Ejecuta el check-in/desmarcado canónico para cualquier ítem del Cockpit:
 * - Tareas: valida DoD de subtareas y delega en `actualizarTarea` (sin escribir `Estado_Tarea` legacy).
 * - Hábitos/Actividades: delega exclusivamente en `completarActividadPersonalLocal` (sin sobrescritura legacy).
 * - Secuencia `syncPendingRecords()` -> `guardarSnapshotEnPuenteLocal()` con ventana de protección.
 */
export async function ejecutarToggleItemAgenda(
  item: DailyScheduleItem,
  fechaActual: string,
  modoMora: ModoResolucionMora = 'AVANZAR_UN_PASO'
): Promise<ResultadoToggleCockpit> {
  if (esEventoTarjetaSintetico(item)) {
    return { ok: false };
  }

  const marcarCompletado = !item.completado;
  const realId = item.raw?.id || item.id.split('_')[0];

  marcarMutacionLocalCockpit();

  try {
    if (item.tipo === 'TAREA') {
      if (marcarCompletado && db.subtareas_pasos && typeof db.subtareas_pasos.toArray === 'function') {
        const subtareas = await db.subtareas_pasos.toArray().catch(() => []);
        const dod = validarDoDSubtareas(item.codigoLegado, subtareas);
        if (!dod.valido) {
          mostrarToastCobalt(
            `No puedes completar ${item.codigoLegado}: faltan ${dod.pendientes}/${dod.total} subtareas (DoD).`,
            'warning',
            3500
          );
          return {
            ok: false,
            bloqueadoDoD: { pendientes: dod.pendientes, total: dod.total }
          };
        }
      }

      const nuevoEstado = marcarCompletado ? '04_Completado' : '02_Por_Hacer';
      await actualizarTarea(realId, {
        estado_tarea: nuevoEstado,
        fecha_completado: marcarCompletado ? fechaActual : ''
      });
    } else if (item.tipo === 'HABITO') {
      const actRaw =
        (db.actividades_personales && typeof db.actividades_personales.get === 'function'
          ? await db.actividades_personales.get(realId).catch(() => undefined)
          : undefined) || (item.raw as ActividadPersonal);
      await completarActividadPersonalLocal(actRaw, marcarCompletado, modoMora);
    } else if (item.tipo === 'GASTO') {
      const nuevoEstado = marcarCompletado ? 'PAGADO' : 'PENDIENTE';
      await actualizarGasto(realId, {
        estado_pago: nuevoEstado,
        fecha_ejecucion_real: marcarCompletado ? fechaActual : ''
      });
    } else if (item.tipo === 'INGRESO') {
      const nuevoEstado = marcarCompletado ? 'COBRADO' : 'PENDIENTE';
      await actualizarIngreso(realId, {
        estado_cobro: nuevoEstado,
        fecha_ejecucion_real: marcarCompletado ? fechaActual : ''
      });
    } else if (item.tipo === 'CUOTA') {
      if (marcarCompletado) {
        await conciliarCuotaConGasto(realId, { fechaPago: fechaActual });
      } else {
        await revertirCuotaYGasto(realId, 'PENDIENTE');
      }
    }

    marcarMutacionLocalCockpit();
  } catch (err) {
    console.error('[useDailySchedule] Error al actualizar estado en Cockpit:', err);
    mostrarToastCobalt('Error al actualizar estado. Intenta nuevamente.', 'error');
    return { ok: false };
  }

  try {
    await syncManager.syncPendingRecords();
  } catch (syncErr) {
    console.warn('[useDailySchedule] Error en syncPendingRecords tras toggle Cockpit:', syncErr);
  }

  try {
    await syncManager.guardarSnapshotEnPuenteLocal();
  } catch {
    // Silencioso si el puente local 127.0.0.1:48123 no está disponible
  }

  marcarMutacionLocalCockpit();
  return { ok: true };
}

export type HorizonteAgenda = 'HOY' | 'MANANA' | 'SEMANA';
export type TipoItemAgenda = 'TAREA' | 'HABITO' | 'GASTO' | 'INGRESO' | 'CUOTA';
export type EstadoRitmoItem = 'VENCIDO_PASADO' | 'FOCUS_ACTUAL' | 'PROXIMO_EN_ESPERA';

export interface DailyScheduleItem {
  id: string;
  tipo: TipoItemAgenda;
  codigoLegado: string;
  titulo: string;
  subtitulo: string;
  fecha: string; // YYYY-MM-DD
  horaInicio: string; // HH:mm
  horaFin: string; // HH:mm
  duracionMinutos: number;
  completado: boolean;
  categoria?: string;
  prioridad?: string;
  nivelEnergia?: string;
  proyectoCodigo?: string;
  monto?: number;
  moneda?: string;
  montoFormateado?: string;
  estadoEntidad?: string;
  estadoRitmo: EstadoRitmoItem;
  raw: TareaRecord | ActividadPersonal | GastoRecord | IngresoRecord | CuotaRecord | EventoTarjetaCalendario;
}

export function formatearMontoMoneda(monto: number, moneda: string = 'PEN'): string {
  const mNorm = (moneda || 'PEN').toUpperCase();
  const simbolo = mNorm === 'USD' ? '$' : mNorm === 'EUR' ? '€' : 'S/';
  return `${simbolo} ${(Number(monto) || 0).toFixed(2)}`;
}

export interface MetricRitmoHorario {
  totalProgramadoHastaAhora: number;
  completadasHastaAhora: number;
  porcentajeRitmo: number;
  totalItems: number;
  completadasTotal: number;
  porcentajeTotal: number;
  siguienteItem: DailyScheduleItem | null;
  itemEnFocus: DailyScheduleItem | null;
}

/**
 * Suma minutos a una cadena horaria 'HH:mm' y devuelve 'HH:mm'
 */
export function sumarMinutosAHora(horaStr: string, minutos: number): string {
  if (!horaStr || !horaStr.includes(':')) return '23:59';
  const [hStr, mStr] = horaStr.split(':');
  const h = parseInt(hStr, 10) || 0;
  const m = parseInt(mStr, 10) || 0;
  const totalMinutos = h * 60 + m + Math.max(0, minutos);
  const finH = Math.min(23, Math.floor(totalMinutos / 60));
  const finM = totalMinutos % 60;
  return `${String(finH).padStart(2, '0')}:${String(finM).padStart(2, '0')}`;
}

/**
 * Formatea una fecha Date a 'YYYY-MM-DD' en hora local
 */
export function formatFechaIsoLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Normaliza fechas procedentes de Dexie/GAS tanto en formato ISO (YYYY-MM-DD o ISO string)
 * como en formato tradicional (M/D/YYYY o YYYY/MM/DD con o sin hora).
 */
export function normalizarFechaAFechaIso(rawFecha?: string | null): string {
  if (!rawFecha) return '';
  const str = String(rawFecha).trim();
  const partes = str.split(/[\sT]/)[0];
  if (partes.includes('/')) {
    const trozos = partes.split('/');
    if (trozos.length === 3) {
      if (trozos[0].length === 4) {
        return `${trozos[0]}-${trozos[1].padStart(2, '0')}-${trozos[2].padStart(2, '0')}`;
      } else {
        const [m, d, y] = trozos;
        if (y && m && d) {
          return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
        }
      }
    }
  }
  return partes;
}

/**
 * Obtiene la lista de fechas según el horizonte solicitado
 */
export function obtenerFechasHorizonte(horizonte: HorizonteAgenda, baseDate: Date = new Date()): string[] {
  const hoyStr = formatFechaIsoLocal(baseDate);

  if (horizonte === 'HOY') {
    return [hoyStr];
  }

  if (horizonte === 'MANANA') {
    const manana = new Date(baseDate);
    manana.setDate(manana.getDate() + 1);
    return [formatFechaIsoLocal(manana)];
  }

  // SEMANA: 7 días corridos a partir de hoy
  const fechas: string[] = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(baseDate);
    d.setDate(d.getDate() + i);
    fechas.push(formatFechaIsoLocal(d));
  }
  return fechas;
}

export function useDailySchedule(horizonte: HorizonteAgenda = 'HOY') {
  // 1. Reloj reactivo de pared desacoplado (intervalo 30s)
  const [horaActual, setHoraActual] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });

  const [fechaActual, setFechaActual] = useState(() => formatFechaIsoLocal(new Date()));

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      const nuevaHora = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const nuevaFecha = formatFechaIsoLocal(now);
      setHoraActual((prev) => (prev !== nuevaHora ? nuevaHora : prev));
      setFechaActual((prev) => (prev !== nuevaFecha ? nuevaFecha : prev));
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Fechas del horizonte solicitado
  const fechasHorizonte = useMemo(() => {
    return obtenerFechasHorizonte(horizonte, new Date(fechaActual + 'T12:00:00'));
  }, [horizonte, fechaActual]);

  const fechasSet = useMemo(() => new Set(fechasHorizonte), [fechasHorizonte]);

  // 2. Consulta reactiva unificada a Dexie con tolerancia a fallos por tabla
  const datosDexie = useLiveQuery(async () => {
    const [actividades, tareas, gastos, ingresos, cuotas, cuentas, transferencias] = await Promise.all([
      db.actividades_personales?.toArray().catch(() => []) ?? [],
      db.tareas?.toArray().catch(() => []) ?? [],
      db.gastos?.toArray().catch(() => []) ?? [],
      db.ingresos?.toArray().catch(() => []) ?? [],
      db.cuotas?.toArray().catch(() => []) ?? [],
      db.cuentas_financieras?.toArray().catch(() => []) ?? [],
      db.transferencias_financieras?.toArray().catch(() => []) ?? []
    ]);

    return {
      actividades: actividades || [],
      tareas: tareas || [],
      gastos: gastos || [],
      ingresos: ingresos || [],
      cuotas: cuotas || [],
      cuentas: cuentas || [],
      transferencias: transferencias || []
    };
  }, []);

  // 3. Normalización estructural y ordenamiento (desacoplado del reloj reactivo)
  const itemsBase = useMemo(() => {
    if (!datosDexie) return [];
    const list: DailyScheduleItem[] = [];

    // --- A. TAREAS WBS ---
    for (const t of (datosDexie.tareas || [])) {
      if (!t) continue;
      const estadoRaw = String(getProp(t, 'estado_tarea', 'Estado_Tarea', 'estado', 'Estado') ?? '02_Por_Hacer');
      if (estadoRaw === '05_Archivado' || esElementoArchivado(t, 'tareas')) continue;
      const fProgRaw = String(getProp(t, 'fecha_programada', 'Fecha_Programada') ?? '');
      const fProg = normalizarFechaAFechaIso(fProgRaw);
      if (!fProg) continue;

      const completado = estadoRaw === '04_Completado' || estadoRaw.includes('Completad');
      const estaEnMora = fProg < fechaActual && !completado;
      const fechaCompTarea = normalizarFechaAFechaIso(String(getProp(t, 'fecha_completado', 'Fecha_Completado') ?? ''));
      const completadoHoy =
        completado &&
        (fProg === fechaActual ||
          fechaCompTarea === fechaActual ||
          Boolean(t.updated_at && t.updated_at.startsWith(fechaActual)));

      const incluirEnHoy = fechasSet.has(fechaActual) && (fProg === fechaActual || estaEnMora || completadoHoy);
      const incluirEnHorizonte = fechasSet.has(fProg) || incluirEnHoy;
      if (!incluirEnHorizonte) continue;

      const fechaEfectiva = incluirEnHoy && !fechasSet.has(fProg) ? fechaActual : fProg;
      const horaIni = String(getProp(t, 'hora_inicio', 'Hora_Inicio') ?? '09:00').trim() || '09:00';
      const horasEst = Number(getProp(t, 'horas_estimadas', 'Horas_Estimadas') ?? 1) || 1;
      const durMin = Math.max(15, Math.round(horasEst * 60));
      const horaFin = sumarMinutosAHora(horaIni, durMin);

      // Estado del ritmo base (desacoplado de hora de pared)
      let estadoRitmo: EstadoRitmoItem = 'PROXIMO_EN_ESPERA';
      if (fProg < fechaActual) {
        estadoRitmo = 'VENCIDO_PASADO';
      }

      const codigoLegado = String(getProp(t, 'codigo_legado', 'ID_Tarea', 'idTarea') ?? 'TAR-000');
      const nombreTarea = String(
        getProp(t, 'nombre_tarea_actividad', 'Nombre_Tarea_Actividad', 'nombre_tarea', 'nombre') ?? 'Tarea de Proyecto'
      );
      const proyCodRaw = String(getProp(t, 'proyecto_codigo', 'ID_Proyecto', 'idProyecto') ?? '').trim();
      const proyLabel = proyCodRaw || 'Sin proyecto';
      const prioRaw = String(getProp(t, 'prioridad_eisenhower', 'Prioridad_Eisenhower', 'prioridad') ?? '02_P2_Media');
      const prioLimpia = prioRaw.replace(/^\d+_/, '').replace(/_/g, ' ');

      list.push({
        id: t.id,
        tipo: 'TAREA',
        codigoLegado,
        titulo: nombreTarea,
        subtitulo: `${codigoLegado} · ${proyLabel} · ${prioLimpia}`,
        fecha: fechaEfectiva,
        horaInicio: horaIni,
        horaFin: horaFin,
        duracionMinutos: durMin,
        completado,
        categoria: proyLabel,
        proyectoCodigo: proyCodRaw || undefined,
        prioridad: prioLimpia,
        nivelEnergia: String(getProp(t, 'nivel_energia_requerido', 'Nivel_Energia_Requerido') ?? 'Media_Operativa'),
        estadoEntidad: completado ? 'COMPLETADA' : 'PENDIENTE',
        estadoRitmo,
        raw: t
      });
    }

    // --- B. ACTIVIDADES PERSONALES / HÁBITOS ---
    for (const a of (datosDexie.actividades || [])) {
      if (!a) continue;
      const estadoAct = String(getProp(a, 'estado', 'Estado', 'estado_actividad') ?? '02_Por_Hacer');

      const freqCiclo = String(getProp(a, 'frecuencia_ciclo', 'Frecuencia_Ciclo') ?? 'DIARIA').toUpperCase().trim();
      const reglaRep = String(getProp(a, 'regla_repeticion', 'Regla_Repeticion') ?? '').trim();
      const tipoCompromiso = String(getProp(a, 'tipo_compromiso', 'Tipo_Compromiso') ?? '').toUpperCase().trim();

      const tieneRecurrencia = Boolean(
        (freqCiclo && freqCiclo !== 'NINGUNA') ||
        reglaRep !== ''
      );
      const esRutinaria = tipoCompromiso !== 'PUNTUAL' || tieneRecurrencia;

      // REQ-FIX-01: Para elementos de tipo hábito/recurrente, evitar que esElementoArchivado los oculte por desfase de fecha semilla si están activos
      if (esRutinaria) {
        if (estadoAct === '05_Archivado') continue;
      } else {
        if (estadoAct === '05_Archivado' || esElementoArchivado(a, 'actividades')) continue;
      }

      const fProgRaw = String(getProp(a, 'fecha_programada', 'Fecha_Programada') ?? '');
      const fProg = normalizarFechaAFechaIso(fProgRaw);

      const ultimaFechaComp = normalizarFechaAFechaIso(String(getProp(a, 'ultima_fecha_completado', 'Ultima_Fecha_Completado') ?? ''));
      const histFechasRaw = getProp(a, 'historial_fechas', 'Historial_Fechas');
      const histFechas = Array.isArray(histFechasRaw)
        ? histFechasRaw.map((h: string) => normalizarFechaAFechaIso(h))
        : [];

      const completadoHoy =
        ultimaFechaComp === fechaActual ||
        histFechas.includes(fechaActual) ||
        (estadoAct === '04_Completado' && fProg === fechaActual);

      const estaEnMora = Boolean(fProg && fProg < fechaActual && estadoAct !== '04_Completado' && !completadoHoy);

      // Determinar en qué fechas del horizonte seleccionado debe aparecer este hábito
      const fechasAplicables: string[] = [];

      for (const fHorizonte of fechasHorizonte) {
        if (fHorizonte === fechaActual) {
          const aplicaPorRecurrenciaHoy =
            esRutinaria && evaluarOcurrenciaEnFecha(a, fHorizonte);

          if (fProg === fechaActual || estaEnMora || completadoHoy || aplicaPorRecurrenciaHoy) {
            fechasAplicables.push(fHorizonte);
          }
        } else {
          const aplicaPorRecurrenciaFutura =
            esRutinaria &&
            freqCiclo &&
            freqCiclo !== 'NINGUNA' &&
            evaluarOcurrenciaEnFecha(a, fHorizonte);

          if (fProg === fHorizonte || aplicaPorRecurrenciaFutura) {
            fechasAplicables.push(fHorizonte);
          }
        }
      }

      if (fechasAplicables.length === 0) continue;

      const horaIni = String(getProp(a, 'hora_inicio', 'Hora_Inicio') ?? '07:00').trim() || '07:00';
      const rawDur = getProp(a, 'duracion_horas', 'Duracion_Horas');
      const durHoras = rawDur !== undefined && rawDur !== null && rawDur !== '' && !Number.isNaN(Number(rawDur))
        ? Math.max(0, Number(rawDur))
        : 0.5;
      const durMin = Math.round(durHoras * 60);
      const horaFin = sumarMinutosAHora(horaIni, durMin);
      const codigoLegado = String(getProp(a, 'codigo_legado', 'ID_Actividad') ?? 'ACT-000');
      const nombreHabito = String(
        a.nombre_actividad ||
        getProp<string>(
          a,
          'nombre_actividad',
          'nombre',
          'Nombre_Actividad',
          'Nombre',
          'titulo',
          'Titulo',
          'actividad',
          'descripcion',
          'nombre_tarea_actividad'
        ) ||
        'Hábito Personal'
      );
      const catVidaRaw = String(getProp(a, 'categoria_vida', 'Categoria_Vida') ?? '').trim();
      const catVidaLimpia = catVidaRaw ? catVidaRaw.replace(/_/g, ' ') : 'Sin pilar';

      for (const fechaItem of fechasAplicables) {
        const completadoEnFecha = evaluarCompletadoHabitoEnFecha({
          esRutinaria,
          estadoAct,
          fProg,
          fechaActual,
          fechaItem,
          completadoHoy,
          histFechas
        });

        // Estado del ritmo base (desacoplado de hora de pared)
        let estadoRitmo: EstadoRitmoItem = 'PROXIMO_EN_ESPERA';
        if (fechaItem < fechaActual && !completadoEnFecha) {
          estadoRitmo = 'VENCIDO_PASADO';
        }

        list.push({
          id: fechasAplicables.length > 1 ? `${a.id}_${fechaItem}` : a.id,
          tipo: 'HABITO',
          codigoLegado,
          titulo: nombreHabito,
          subtitulo: `${codigoLegado} · ${catVidaLimpia} · ${durMin} min`,
          fecha: fechaItem,
          horaInicio: horaIni,
          horaFin: horaFin,
          duracionMinutos: durMin,
          completado: completadoEnFecha,
          categoria: catVidaLimpia,
          estadoEntidad: completadoEnFecha ? 'CUMPLIDO' : 'PENDIENTE',
          estadoRitmo,
          raw: a
        });
      }
    }

    // --- C. GASTOS COMPROMETIDOS ---
    for (const g of (datosDexie.gastos || [])) {
      if (!g || esElementoArchivado(g, 'gastos')) continue;
      const fGastoRaw = String(getProp(g, 'fecha_gasto', 'Fecha_Gasto', 'fecha_registro', 'Fecha_Registro') ?? '');
      const fGasto = normalizarFechaAFechaIso(fGastoRaw);
      if (!fGasto) continue;

      const estadoRaw = String(
        getProp(g, 'estado_pago', 'Estado_Pago', 'estado', 'Estado', 'modalidad', 'Modalidad') ?? 'PENDIENTE'
      ).toUpperCase();
      const completado = estadoRaw === 'PAGADO';
      const estaEnMora = fGasto < fechaActual && !completado;
      const completadoHoy =
        completado &&
        (fGasto === fechaActual || Boolean(g.updated_at && g.updated_at.startsWith(fechaActual)));

      const incluirEnHoy = fechasSet.has(fechaActual) && (fGasto === fechaActual || estaEnMora || completadoHoy);
      const incluirEnHorizonte = fechasSet.has(fGasto) || incluirEnHoy;
      if (!incluirEnHorizonte) continue;

      const fechaEfectiva = incluirEnHoy && !fechasSet.has(fGasto) ? fechaActual : fGasto;
      const { horaInicio: horaIni, horaFin } = calcularRangoHoraFinanciera(
        getProp<string>(g, 'hora_inicio', 'Hora_Inicio'),
        '08:00',
        30
      );

      // Estado del ritmo base (desacoplado de hora de pared)
      let estadoRitmo: EstadoRitmoItem = 'PROXIMO_EN_ESPERA';
      if (fGasto < fechaActual) {
        estadoRitmo = 'VENCIDO_PASADO';
      }

      const codigoLegado = String(getProp(g, 'codigo_legado', 'ID_Gasto', 'ID_Transaccion') ?? 'GAS-000');
      const concepto = String(
        getProp(g, 'descripcion_gasto', 'Descripcion_Gasto', 'concepto', 'Concepto', 'descripcion', 'Descripcion', 'nombre_gasto') ??
          'Gasto Programado'
      );
      const categoriaGasto = String(
        getProp(g, 'categoria_gasto', 'Categoria_Gasto', 'categoria', 'Categoria') ?? 'Finanzas'
      ).replace(/_/g, ' ');
      const moneda = String(getProp(g, 'moneda_original', 'Moneda_Original', 'moneda') ?? 'PEN').toUpperCase();
      const montoOrig = Number(getProp(g, 'monto_original', 'Monto_Original') ?? 0);
      const montoPen = Number(getProp(g, 'monto_pen', 'Monto_PEN', 'Monto_Moneda_Base') ?? 0);
      const montoEfectivo = moneda === 'USD' && montoOrig > 0 ? montoOrig : montoPen > 0 ? montoPen : montoOrig;
      const montoFormateado = formatearMontoMoneda(montoEfectivo, moneda);
      const estadoEntidad = completado ? 'PAGADO' : 'PENDIENTE';

      list.push({
        id: g.id,
        tipo: 'GASTO',
        codigoLegado,
        titulo: concepto,
        subtitulo: `${categoriaGasto} · ${montoFormateado} · ${estadoEntidad}`,
        fecha: fechaEfectiva,
        horaInicio: horaIni,
        horaFin: horaFin,
        duracionMinutos: 30,
        completado,
        categoria: categoriaGasto,
        monto: montoEfectivo,
        moneda,
        montoFormateado,
        estadoEntidad,
        estadoRitmo,
        raw: g
      });
    }

    // --- D. INGRESOS PROGRAMADOS / POR COBRAR ---
    for (const ing of (datosDexie.ingresos || [])) {
      if (!ing || esElementoArchivado(ing, 'ingresos')) continue;
      const fIngRaw = String(getProp(ing, 'fecha_ingreso', 'Fecha_Ingreso', 'fecha_registro', 'Fecha_Registro') ?? '');
      const fIngreso = normalizarFechaAFechaIso(fIngRaw);
      if (!fIngreso) continue;

      const estadoRaw = String(
        getProp(ing, 'estado_cobro', 'Estado_Cobro', 'estado_pago', 'Estado_Pago', 'estado', 'Estado', 'modalidad', 'Modalidad') ??
          'PENDIENTE'
      ).toUpperCase();
      const completado = estadoRaw === 'COBRADO' || estadoRaw === 'PAGADO';
      const estaEnMora = fIngreso < fechaActual && !completado;
      const completadoHoy =
        completado &&
        (fIngreso === fechaActual || Boolean(ing.updated_at && ing.updated_at.startsWith(fechaActual)));

      const incluirEnHoy = fechasSet.has(fechaActual) && (fIngreso === fechaActual || estaEnMora || completadoHoy);
      const incluirEnHorizonte = fechasSet.has(fIngreso) || incluirEnHoy;
      if (!incluirEnHorizonte) continue;

      const fechaEfectiva = incluirEnHoy && !fechasSet.has(fIngreso) ? fechaActual : fIngreso;
      const { horaInicio: horaIni, horaFin } = calcularRangoHoraFinanciera(
        getProp<string>(ing, 'hora_inicio', 'Hora_Inicio'),
        '10:00',
        30
      );

      // Estado del ritmo base (desacoplado de hora de pared)
      let estadoRitmo: EstadoRitmoItem = 'PROXIMO_EN_ESPERA';
      if (fIngreso < fechaActual) {
        estadoRitmo = 'VENCIDO_PASADO';
      }

      const codigoLegado = String(getProp(ing, 'codigo_legado', 'ID_Ingreso', 'ID_Transaccion') ?? 'ING-000');
      const concepto = String(
        getProp(
          ing,
          'descripcion_ingreso',
          'Descripcion_Ingreso',
          'concepto',
          'Concepto',
          'descripcion',
          'Descripcion',
          'fuente_cliente',
          'Origen_Fuente'
        ) ?? 'Ingreso Programado'
      );
      const categoriaIngreso = String(
        getProp(ing, 'categoria_ingreso', 'Categoria_Ingreso', 'categoria', 'Categoria', 'origen_fuente', 'Origen_Fuente') ??
          'Ingresos'
      ).replace(/_/g, ' ');
      const moneda = String(getProp(ing, 'moneda_original', 'Moneda_Original', 'moneda') ?? 'PEN').toUpperCase();
      const montoOrig = Number(getProp(ing, 'monto_original', 'Monto_Original') ?? 0);
      const montoPen = Number(getProp(ing, 'monto_pen', 'Monto_PEN', 'Monto_Moneda_Base') ?? 0);
      const montoEfectivo = moneda === 'USD' && montoOrig > 0 ? montoOrig : montoPen > 0 ? montoPen : montoOrig;
      const montoFormateado = formatearMontoMoneda(montoEfectivo, moneda);
      const estadoEntidad = completado ? 'COBRADO' : 'PENDIENTE';

      list.push({
        id: ing.id,
        tipo: 'INGRESO',
        codigoLegado,
        titulo: concepto,
        subtitulo: `${categoriaIngreso} · ${montoFormateado} · ${estadoEntidad}`,
        fecha: fechaEfectiva,
        horaInicio: horaIni,
        horaFin: horaFin,
        duracionMinutos: 30,
        completado,
        categoria: categoriaIngreso,
        monto: montoEfectivo,
        moneda,
        montoFormateado,
        estadoEntidad,
        estadoRitmo,
        raw: ing
      });
    }

    // --- E. CUOTAS FINANCIERAS ---
    for (const c of (datosDexie.cuotas || [])) {
      if (!c) continue;
      const fVencRaw = String(getProp(c, 'fecha_vencimiento', 'Fecha_Vencimiento') ?? '');
      const fVenc = normalizarFechaAFechaIso(fVencRaw);
      if (!fVenc) continue;

      const estadoRaw = String(getProp(c, 'estado_cuota', 'Estado_Cuota', 'estado', 'Estado') ?? 'PENDIENTE').toUpperCase();
      const completado = estadoRaw === 'PAGADO';
      const estaEnMora = fVenc < fechaActual && !completado;
      const completadoHoy =
        completado &&
        (fVenc === fechaActual || Boolean(c.updated_at && c.updated_at.startsWith(fechaActual)));

      const incluirEnHoy = fechasSet.has(fechaActual) && (fVenc === fechaActual || estaEnMora || completadoHoy);
      const incluirEnHorizonte = fechasSet.has(fVenc) || incluirEnHoy;
      if (!incluirEnHorizonte) continue;

      const fechaEfectiva = incluirEnHoy && !fechasSet.has(fVenc) ? fechaActual : fVenc;
      const horaIni = '08:30';
      const horaFin = '09:00';

      // Estado del ritmo base (desacoplado de hora de pared)
      let estadoRitmo: EstadoRitmoItem = 'PROXIMO_EN_ESPERA';
      if (fVenc < fechaActual) {
        estadoRitmo = 'VENCIDO_PASADO';
      }

      const codigoLegado = String(getProp(c, 'codigo_legado', 'ID_Cuota') ?? 'CUO-000');
      const numCuota = Number(getProp(c, 'numero_cuota', 'Numero_Cuota') ?? 1);
      const totCuotas = Number(getProp(c, 'total_cuotas', 'Total_Cuotas') ?? 1);
      const entidad = String(getProp(c, 'entidad_financiera', 'Entidad_Financiera') ?? 'Entidad');
      const moneda = String(getProp(c, 'moneda', 'Moneda') ?? 'PEN').toUpperCase();
      const montoCuota = Number(getProp(c, 'monto_cuota', 'Monto_Cuota') ?? 0);
      const montoFormateado = formatearMontoMoneda(montoCuota, moneda);
      const estadoEntidad = completado ? 'PAGADO' : 'PENDIENTE';

      list.push({
        id: c.id,
        tipo: 'CUOTA',
        codigoLegado,
        titulo: `Cuota ${numCuota}/${totCuotas} · ${entidad}`,
        subtitulo: `Cuota Crédito · ${montoFormateado} · ${estadoEntidad}`,
        fecha: fechaEfectiva,
        horaInicio: horaIni,
        horaFin: horaFin,
        duracionMinutos: 30,
        completado,
        categoria: 'Cuota Crédito',
        monto: montoCuota,
        moneda,
        montoFormateado,
        estadoEntidad,
        estadoRitmo,
        raw: c
      });
    }

    // --- F. EVENTOS DE TARJETAS DE CRÉDITO (CORTE / PAGO TC) ---
    if (fechasHorizonte.length > 0 && (datosDexie.cuentas || []).length > 0) {
      const eventosTarjetas = generarEventosTarjetasEnRango({
        cuentas: datosDexie.cuentas || [],
        gastos: datosDexie.gastos || [],
        ingresos: datosDexie.ingresos || [],
        cuotas: datosDexie.cuotas || [],
        transferencias: datosDexie.transferencias || [],
        fechaInicio: fechasHorizonte[0],
        fechaFin: fechasHorizonte[fechasHorizonte.length - 1]
      });

      for (const evTc of eventosTarjetas) {
        if (!fechasSet.has(evTc.fecha)) continue;
        const montoFormateado = formatearMontoMoneda(evTc.montoEstimadoCiclo, evTc.moneda);
        list.push({
          id: evTc.id,
          tipo: 'CUOTA',
          codigoLegado: evTc.codigoLegado,
          titulo: evTc.titulo,
          subtitulo: `${evTc.tipoEvento === 'PAGO_TC' ? 'Vencimiento Pago TC' : 'Cierre Ciclo TC'} · ${montoFormateado}`,
          fecha: evTc.fecha,
          horaInicio: '08:45',
          horaFin: '09:00',
          duracionMinutos: 15,
          completado: false,
          categoria: evTc.tipoEvento === 'PAGO_TC' ? 'Pago Tarjeta' : 'Corte Tarjeta',
          monto: evTc.montoEstimadoCiclo,
          moneda: evTc.moneda,
          montoFormateado,
          estadoEntidad: 'PENDIENTE',
          estadoRitmo: evTc.fecha < fechaActual ? 'VENCIDO_PASADO' : 'PROXIMO_EN_ESPERA',
          raw: evTc
        });
      }
    }

    // Ordenar cronológicamente: primero por fecha, luego por horaInicio
    return list.sort((a, b) => {
      const cmpFecha = a.fecha.localeCompare(b.fecha);
      if (cmpFecha !== 0) return cmpFecha;
      return a.horaInicio.localeCompare(b.horaInicio);
    });
  }, [datosDexie, fechasHorizonte, fechasSet, fechaActual]);

  // 3.1 Proyección reactiva liviana del ritmo horario (desacoplada de consultas a Dexie y de normalización)
  const items: DailyScheduleItem[] = useMemo(() => {
    if (!itemsBase || itemsBase.length === 0) return [];
    return itemsBase.map((item) => {
      let estadoRitmo = item.estadoRitmo;
      if (item.fecha === fechaActual) {
        if (item.horaFin < horaActual) {
          if (item.tipo === 'HABITO') {
            estadoRitmo = item.completado ? 'PROXIMO_EN_ESPERA' : 'VENCIDO_PASADO';
          } else {
            estadoRitmo = 'VENCIDO_PASADO';
          }
        } else if (item.horaInicio <= horaActual && item.horaFin >= horaActual) {
          estadoRitmo = 'FOCUS_ACTUAL';
        } else {
          estadoRitmo = 'PROXIMO_EN_ESPERA';
        }
      }
      if (item.estadoRitmo === estadoRitmo) return item;
      return { ...item, estadoRitmo };
    });
  }, [itemsBase, fechaActual, horaActual]);

  // 4. Métricas de Ritmo Horario (excluyendo eventos sintéticos informativos de TC)
  const metricas: MetricRitmoHorario = useMemo(() => {
    const itemsComputables = items.filter((i) => !esEventoTarjetaSintetico(i));
    const totalItems = itemsComputables.length;
    const completadasTotal = itemsComputables.filter((i) => i.completado).length;
    const porcentajeTotal = totalItems > 0 ? Math.round((completadasTotal / totalItems) * 100) : 0;

    // Entidades programadas hasta el momento presente de hoy
    const itemsHoyHastaAhora = itemsComputables.filter((i) => {
      if (i.fecha < fechaActual) return true;
      if (i.fecha === fechaActual) return i.horaInicio <= horaActual;
      return false;
    });

    const totalProgramadoHastaAhora = itemsHoyHastaAhora.length;
    const completadasHastaAhora = itemsHoyHastaAhora.filter((i) => i.completado).length;

    const porcentajeRitmo =
      totalProgramadoHastaAhora > 0
        ? Math.round((completadasHastaAhora / totalProgramadoHastaAhora) * 100)
        : 100;

    // Item actualmente en focus
    const itemEnFocus =
      items.find((i) => !i.completado && i.fecha === fechaActual && i.estadoRitmo === 'FOCUS_ACTUAL') || null;

    // Siguiente item pendiente
    const siguienteItem =
      itemEnFocus ||
      items.find((i) => !i.completado && (i.fecha > fechaActual || (i.fecha === fechaActual && i.horaInicio >= horaActual))) ||
      items.find((i) => !i.completado) ||
      null;

    return {
      totalProgramadoHastaAhora,
      completadasHastaAhora,
      porcentajeRitmo,
      totalItems,
      completadasTotal,
      porcentajeTotal,
      siguienteItem,
      itemEnFocus
    };
  }, [items, fechaActual, horaActual]);

  // 5. Toggle de completado rápido Local-First para cualquier tipo de ente (REQ-FIX-COCKPIT-CHECK-F1)
  const toggleCompletar = useCallback(
    async (
      item: DailyScheduleItem,
      modoMora: ModoResolucionMora = 'AVANZAR_UN_PASO'
    ): Promise<ResultadoToggleCockpit> => {
      return ejecutarToggleItemAgenda(item, fechaActual, modoMora);
    },
    [fechaActual]
  );

  return {
    items,
    metricas,
    horaActual,
    fechaActual,
    toggleCompletar,
    cargando: datosDexie === undefined
  };
}
