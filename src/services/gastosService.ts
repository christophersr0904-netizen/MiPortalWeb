/**
 * ============================================================================
 * ARCHIVO: src/services/gastosService.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYNC-44-EXEC
 * DESCRIPCIÓN: Servicio de negocio para Gastos con omni-sincronización instantánea.
 * ============================================================================
 */

import { db, registrarTombstone } from '../db/db';
import type { GastoRecord } from '../types';
import { syncManager } from './syncManager';
import { generarCodigoCorrelativoSeguro } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuidGenerator';
import {
  sincronizarGastoCalendar,
  type ResultadoCalendarSync
} from './calendarSyncService';
import { formatFechaIsoLocal } from '../utils/timeFormatters';

export interface ResultadoOperacionGasto {
  gasto: GastoRecord;
  calendarResult?: ResultadoCalendarSync;
}

export async function crearGastoDetallado(
  datos: Partial<GastoRecord> & { hora_inicio?: string; idOverride?: string }
): Promise<ResultadoOperacionGasto> {
  const nowIso = new Date().toISOString();
  const codigoLegado = datos.codigo_legado || (await generarCodigoCorrelativoSeguro(db.gastos, 'GAS', 3));
  const idFinal = datos.idOverride || datos.id || generateSafeUUID();
  const estadoPagoNorm = (datos.estado_pago || 'PAGADO').toUpperCase();
  const esPagado = estadoPagoNorm === 'PAGADO';
  const fechaReal = datos.fecha_ejecucion_real || (esPagado ? (datos.fecha_gasto || formatFechaIsoLocal(new Date())) : undefined);

  const montoOrigRaw = Number(datos.monto_original);
  const montoOrigSeguro = Number.isFinite(montoOrigRaw) && montoOrigRaw >= 0 ? Math.min(999_999_999_999.99, montoOrigRaw) : 0;
  const tcRaw = Number(datos.tipo_cambio);
  const tcSeguro = Number.isFinite(tcRaw) && tcRaw > 0 ? Math.min(999_999.9999, tcRaw) : 1.0;
  const montoPenRaw = Number(datos.monto_pen);
  const montoPenSeguro = Number.isFinite(montoPenRaw) && montoPenRaw >= 0
    ? Math.min(999_999_999_999.99, montoPenRaw)
    : Number((montoOrigSeguro * ((datos.moneda_original || 'PEN') === 'PEN' ? 1 : tcSeguro)).toFixed(2));

  const payload: GastoRecord = {
    id: idFinal,
    user_id: datos.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegado,
    id_proyecto: datos.id_proyecto || undefined,
    id_tarea: datos.id_tarea || undefined,
    cuenta_id: datos.cuenta_id ?? null,
    recurrencia_id: datos.recurrencia_id ?? null,
    fecha_ocurrencia_original: datos.fecha_ocurrencia_original ?? null,
    tipo_origen: datos.tipo_origen || 'Personal',
    id_origen_vinculado: datos.id_origen_vinculado || undefined,
    categoria_gasto: datos.categoria_gasto || 'General',
    fecha_gasto: datos.fecha_gasto || formatFechaIsoLocal(new Date()),
    hora_inicio: datos.hora_inicio?.trim() || undefined,
    fecha_ejecucion_real: fechaReal,
    descripcion_gasto: (datos.descripcion_gasto || 'Gasto').trim(),
    moneda_original: datos.moneda_original || 'PEN',
    monto_original: montoOrigSeguro,
    tipo_cambio: tcSeguro,
    monto_pen: montoPenSeguro,
    metodo_pago: datos.metodo_pago || 'Efectivo',
    estado_pago: datos.estado_pago || 'PAGADO',
    agendar_calendar: datos.agendar_calendar,
    agendado_calendar: datos.agendado_calendar || (datos.agendar_calendar !== false ? 'Sí' : 'No'),
    version: Math.max(1, Number(datos.version) || 1),
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.gastos.put(payload);

  let calendarResult: ResultadoCalendarSync | undefined;
  if (datos.agendar_calendar !== false && datos.agendado_calendar !== 'No') {
    calendarResult = await sincronizarGastoCalendar(
      {
        ...payload,
        hora_inicio: datos.hora_inicio || '09:00',
        duracion_horas: 0.5
      },
      'UPSERT'
    ).catch((err) => {
      if (import.meta.env.DEV) console.warn('[gastosService] Error al sincronizar gasto con Google Calendar:', err);
      return undefined;
    });
    if (calendarResult?.eventId) {
      payload.id_evento_calendar = calendarResult.eventId;
    }
  }

  syncManager.syncPendingRecords().catch((err) => {
    if (import.meta.env.DEV) console.warn('[gastosService] Error en syncManager.syncPendingRecords tras crear gasto:', err);
  });

  return { gasto: payload, calendarResult };
}

export async function crearGasto(
  datos: Partial<GastoRecord> & { hora_inicio?: string }
): Promise<GastoRecord> {
  const { gasto } = await crearGastoDetallado(datos);
  return gasto;
}

export async function actualizarGasto(
  id: string,
  cambios: Partial<GastoRecord> & { hora_inicio?: string }
): Promise<GastoRecord> {
  const actual = await db.gastos.get(id);
  const nowIso = new Date().toISOString();

  const updates: Partial<GastoRecord> = {
    ...cambios,
    version: (actual?.version || 1) + 1,
    updated_at: nowIso,
    sync_status: 'pending'
  };

  const estadoFinal = (cambios.estado_pago || actual?.estado_pago || '').toUpperCase();
  const esPagado = estadoFinal === 'PAGADO';
  if (esPagado && !cambios.fecha_ejecucion_real && !actual?.fecha_ejecucion_real) {
    updates.fecha_ejecucion_real = cambios.fecha_gasto || actual?.fecha_gasto || formatFechaIsoLocal(new Date());
  } else if (!esPagado && cambios.estado_pago !== undefined && cambios.fecha_ejecucion_real === undefined) {
    updates.fecha_ejecucion_real = '';
  }

  await db.gastos.update(id, updates);

  const actualizado = { ...(actual || {}), ...updates } as GastoRecord;

  const CAMPOS_SOLO_CONCILIACION_GASTO = new Set([
    'estado_pago',
    'fecha_ejecucion_real',
    'updated_at',
    'sync_status'
  ]);
  const clavesCambio = Object.keys(cambios).filter(
    (k) => (cambios as Record<string, unknown>)[k] !== undefined
  );
  const esSoloConciliacion =
    clavesCambio.length > 0 && clavesCambio.every((k) => CAMPOS_SOLO_CONCILIACION_GASTO.has(k));

  if (!esSoloConciliacion && cambios.agendar_calendar !== false && cambios.agendado_calendar !== 'No') {
    sincronizarGastoCalendar(
      {
        ...actualizado,
        hora_inicio: cambios.hora_inicio || actualizado.hora_inicio || '09:00',
        duracion_horas: 0.5
      },
      'UPSERT'
    ).catch((err) => {
      if (import.meta.env.DEV) console.warn('[gastosService] Error al sincronizar actualización de gasto con Google Calendar:', err);
    });
  }

  syncManager.syncPendingRecords().catch((err) => {
    if (import.meta.env.DEV) console.warn('[gastosService] Error en syncManager.syncPendingRecords tras actualizar gasto:', err);
  });

  return actualizado;
}

export async function eliminarGasto(id: string): Promise<boolean> {
  const actual = await db.gastos.get(id);
  await registrarTombstone('gastos', id);
  await db.gastos.delete(id);

  if (actual) {
    sincronizarGastoCalendar(actual, 'DELETE').catch((err) => {
      if (import.meta.env.DEV) console.warn('[gastosService] Error al eliminar gasto en Google Calendar:', err);
    });
  }

  syncManager.syncPendingRecords().catch((err) => {
    if (import.meta.env.DEV) console.warn('[gastosService] Error en syncManager.syncPendingRecords tras eliminar gasto:', err);
  });

  return true;
}

