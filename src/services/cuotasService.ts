/**
 * ============================================================================
 * ARCHIVO: src/services/cuotasService.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYNC-44-EXEC
 * DESCRIPCIÓN: Servicio de negocio para Cuotas con omni-sincronización instantánea.
 * ============================================================================
 */

import { db, registrarTombstone } from '../db/db';
import type { CuotaRecord, GastoRecord } from '../types';
import { syncManager } from './syncManager';
import { generarCodigoCorrelativoSeguro } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuidGenerator';
import { formatFechaIsoLocal } from '../utils/timeFormatters';
import { convertirAPen, DEFAULT_TIPO_CAMBIO } from '../utils/finanzasHelpers';
import { crearGastoDetallado, eliminarGasto } from './gastosService';
import {
  obtenerGoogleEventId,
  sincronizarCuotaCalendar,
  sincronizarEliminacionCalendar
} from './calendarSyncService';

const CAMPOS_CALENDARIO_CUOTA = [
  'fecha_vencimiento',
  'monto_cuota',
  'moneda',
  'entidad_financiera',
  'numero_cuota',
  'total_cuotas'
] as const;

export async function crearCuota(
  datos: Partial<CuotaRecord> & { agendar_calendar?: boolean }
): Promise<CuotaRecord> {
  const nowIso = new Date().toISOString();
  const codigoLegado = datos.codigo_legado || (await generarCodigoCorrelativoSeguro(db.cuotas, 'CUO', 3));
  const idFinal = datos.id || generateSafeUUID();

  const totalRaw = Number(datos.total_cuotas);
  const totalSeguro = Number.isFinite(totalRaw) && totalRaw >= 1 ? Math.min(120, Math.round(totalRaw)) : 1;
  const numeroRaw = Number(datos.numero_cuota);
  const numeroSeguro = Number.isFinite(numeroRaw) && numeroRaw >= 1 ? Math.min(totalSeguro, Math.round(numeroRaw)) : 1;
  const montoRaw = Number(datos.monto_cuota);
  const montoSeguro = Number.isFinite(montoRaw) && montoRaw >= 0 ? Math.min(999_999_999_999.99, montoRaw) : 0;

  const payload: CuotaRecord = {
    id: idFinal,
    user_id: datos.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegado,
    ...(datos.id_credito_padre ? { id_credito_padre: datos.id_credito_padre } : {}),
    ...(datos.cuenta_id !== undefined ? { cuenta_id: datos.cuenta_id } : {}),
    entidad_financiera: (datos.entidad_financiera || 'Entidad').trim(),
    numero_cuota: numeroSeguro,
    total_cuotas: totalSeguro,
    monto_cuota: montoSeguro,
    moneda: datos.moneda || 'PEN',
    fecha_vencimiento: datos.fecha_vencimiento || formatFechaIsoLocal(new Date()),
    estado_cuota: datos.estado_cuota || 'PENDIENTE',
    version: Math.max(1, Number(datos.version) || 1),
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.cuotas.add(payload);

  if (datos.agendar_calendar) {
    sincronizarCuotaCalendar(payload, 'UPSERT').catch((err) => {
      if (import.meta.env.DEV) console.warn('[cuotasService] Error al sincronizar creación de cuota en Google Calendar:', err);
    });
  }

  syncManager.syncPendingRecords().catch((err) => {
    if (import.meta.env.DEV) console.warn('[cuotasService] Error en syncManager.syncPendingRecords tras crear cuota:', err);
  });

  return payload;
}

export async function actualizarCuota(id: string, cambios: Partial<CuotaRecord>): Promise<CuotaRecord> {
  const actual = await db.cuotas.get(id);
  const nowIso = new Date().toISOString();

  const updates: Partial<CuotaRecord> = {
    ...cambios,
    version: (actual?.version || 1) + 1,
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.cuotas.update(id, updates);

  const actualizado = { ...(actual || {}), ...updates } as CuotaRecord;

  // REQ-FIX-SYNC-3WAY-01: Si cambian fecha/monto/concepto y existe vínculo en Google Calendar, disparar PATCH
  const cambioAgenda = CAMPOS_CALENDARIO_CUOTA.some(
    (campo) => cambios[campo] !== undefined
  );
  const tieneVinculoCalendar = Boolean(
    actualizado.id_evento_calendar || obtenerGoogleEventId(actualizado)
  );
  if (cambioAgenda && tieneVinculoCalendar) {
    sincronizarCuotaCalendar(actualizado, 'UPSERT').catch((err) => {
      if (import.meta.env.DEV) console.warn('[cuotasService] Error al sincronizar actualización de cuota en Google Calendar:', err);
    });
  }

  syncManager.syncPendingRecords().catch((err) => {
    if (import.meta.env.DEV) console.warn('[cuotasService] Error en syncManager.syncPendingRecords tras actualizar cuota:', err);
  });

  return actualizado;
}

export async function eliminarCuota(id: string): Promise<boolean> {
  const actual = await db.cuotas.get(id);
  // REQ-FINANZAS-12: Limpiar también cualquier gasto vinculado generado al liquidar la cuota
  if (db.gastos && typeof db.gastos.filter === 'function') {
    try {
      const gastosVinculados = await db.gastos
        .filter((g) => g.id_origen_vinculado === id && (g.tipo_origen || '').toUpperCase() === 'CUOTA')
        .toArray();
      for (const g of gastosVinculados) {
        await eliminarGasto(g.id);
      }
    } catch {
      // Tolerancia en entornos mock donde db.gastos no está inicializado
    }
  }

  await registrarTombstone('cuotas', id);
  await db.cuotas.delete(id);

  // REQ-FIX-SYNC-3WAY-01: Eliminar evento asociado en Google Calendar sin dejar huérfanos
  const refCalendar = actual
    ? { ...actual, tipo_entidad: 'CUOTA' as const }
    : { id, tipo_entidad: 'CUOTA' as const };
  if (refCalendar.id && (actual?.id_evento_calendar || obtenerGoogleEventId(refCalendar))) {
    await sincronizarEliminacionCalendar(refCalendar, 'ALL').catch((err) => {
      if (import.meta.env.DEV) console.warn('[cuotasService] Error al eliminar cuota en Google Calendar:', err);
    });
  }

  syncManager.syncPendingRecords().catch((err) => {
    if (import.meta.env.DEV) console.warn('[cuotasService] Error en syncManager.syncPendingRecords tras eliminar cuota:', err);
  });

  return true;
}

export interface OpcionesConciliarCuota {
  tcUsd?: number;
  tcEur?: number;
  fechaPago?: string;
}

/**
 * REQ-FINANZAS-12: Concilia una cuota a PAGADO (version++) y crea de forma 100% idempotente
 * el gasto correspondiente (`tipo_origen: 'CUOTA'`, `id_origen_vinculado: cuota.id`).
 */
export async function conciliarCuotaConGasto(
  cuotaInput: CuotaRecord | string,
  opciones?: OpcionesConciliarCuota
): Promise<{ cuota: CuotaRecord | null; gastoCreado: GastoRecord | null }> {
  const cuotaId = typeof cuotaInput === 'string' ? cuotaInput : cuotaInput.id;
  const cuotaActual = (await db.cuotas.get(cuotaId)) ?? (typeof cuotaInput === 'string' ? undefined : cuotaInput);
  if (!cuotaActual) return { cuota: null, gastoCreado: null };

  const cuotaActualizada = await actualizarCuota(cuotaId, { estado_cuota: 'PAGADO' });

  const gastoExistente = await db.gastos
    .filter((g) => g.id_origen_vinculado === cuotaActual.id && (g.tipo_origen || '').toUpperCase() === 'CUOTA')
    .first();

  if (gastoExistente) {
    return { cuota: cuotaActualizada, gastoCreado: gastoExistente };
  }

  const tcUsd = opciones?.tcUsd && opciones.tcUsd > 0 ? opciones.tcUsd : DEFAULT_TIPO_CAMBIO.usd;
  const tcEur = opciones?.tcEur && opciones.tcEur > 0 ? opciones.tcEur : DEFAULT_TIPO_CAMBIO.eur;
  const monedaOrig: 'PEN' | 'USD' = cuotaActual.moneda === 'USD' ? 'USD' : 'PEN';
  const tcAplicado = monedaOrig === 'USD' ? tcUsd : 1;
  const montoPen = convertirAPen(Number(cuotaActual.monto_cuota || 0), monedaOrig, tcUsd, tcEur);

  const { gasto } = await crearGastoDetallado({
    tipo_origen: 'CUOTA',
    id_origen_vinculado: cuotaActual.id,
    cuenta_id: cuotaActual.cuenta_id ?? null,
    categoria_gasto: 'Cuotas y Créditos',
    descripcion_gasto: `Cuota ${cuotaActual.numero_cuota}/${cuotaActual.total_cuotas} - ${cuotaActual.entidad_financiera}`,
    moneda_original: monedaOrig,
    monto_original: Number(cuotaActual.monto_cuota || 0),
    tipo_cambio: tcAplicado,
    monto_pen: montoPen,
    fecha_gasto: opciones?.fechaPago || formatFechaIsoLocal(new Date()),
    estado_pago: 'PAGADO',
    metodo_pago: 'Transferencia Bancaria',
    agendar_calendar: false,
    agendado_calendar: 'No'
  });

  return { cuota: cuotaActualizada, gastoCreado: gasto };
}

/**
 * REQ-FINANZAS-12: Revierte una cuota a PENDIENTE/VENCIDA (version++) y elimina con tombstone
 * cualquier gasto vinculado (`tipo_origen === 'CUOTA' && id_origen_vinculado === cuotaId`)
 * evitando doble conteo contable.
 */
export async function revertirCuotaYGasto(
  cuotaId: string,
  nuevoEstado: 'PENDIENTE' | 'VENCIDA' = 'PENDIENTE'
): Promise<{ cuota: CuotaRecord | null; gastosEliminados: number }> {
  const actual = await db.cuotas.get(cuotaId);
  if (!actual) return { cuota: null, gastosEliminados: 0 };

  const cuotaActualizada = await actualizarCuota(cuotaId, { estado_cuota: nuevoEstado });
  const gastosVinculados = await db.gastos
    .filter((g) => g.id_origen_vinculado === cuotaId && (g.tipo_origen || '').toUpperCase() === 'CUOTA')
    .toArray();

  for (const g of gastosVinculados) {
    await eliminarGasto(g.id);
  }

  return { cuota: cuotaActualizada, gastosEliminados: gastosVinculados.length };
}

/**
 * REQ-FINANZAS-12: Crea un lote de cuotas (`1/N..N/N`) mediante `bulkAdd` y un único
 * `syncPendingRecords()`, evitando ráfagas HTTP 429 hacia Google Calendar.
 */
export async function crearLoteCuotas(
  items: Array<Partial<CuotaRecord> & { agendar_calendar?: boolean }>
): Promise<CuotaRecord[]> {
  if (items.length === 0) return [];
  const nowIso = new Date().toISOString();
  const hoyIso = formatFechaIsoLocal(new Date());
  const creadas: CuotaRecord[] = [];
  const paraCalendar: CuotaRecord[] = [];

  // Calcular correlativo base una sola vez para el lote
  const primerCodigo = await generarCodigoCorrelativoSeguro(db.cuotas, 'CUO', 3);
  const matchBase = /(\d+)$/.exec(primerCodigo);
  const numBase = matchBase ? parseInt(matchBase[1], 10) : 1;

  for (let idx = 0; idx < items.length; idx++) {
    const datos = items[idx];
    const totalRaw = Number(datos.total_cuotas);
    const totalSeguro = Number.isFinite(totalRaw) && totalRaw >= 1 ? Math.min(120, Math.round(totalRaw)) : 1;
    const numeroRaw = Number(datos.numero_cuota);
    const numeroSeguro = Number.isFinite(numeroRaw) && numeroRaw >= 1 ? Math.min(totalSeguro, Math.round(numeroRaw)) : idx + 1;
    const montoRaw = Number(datos.monto_cuota);
    const montoSeguro = Number.isFinite(montoRaw) && montoRaw >= 0 ? Math.min(999_999_999_999.99, montoRaw) : 0;
    const codigoLegado = datos.codigo_legado || `CUO-${String(numBase + idx).padStart(3, '0')}`;

    const rec: CuotaRecord = {
      id: datos.id || generateSafeUUID(),
      user_id: datos.user_id || '00000000-0000-0000-0000-000000000001',
      codigo_legado: codigoLegado,
      ...(datos.id_credito_padre ? { id_credito_padre: datos.id_credito_padre } : {}),
      ...(datos.cuenta_id !== undefined ? { cuenta_id: datos.cuenta_id } : {}),
      entidad_financiera: (datos.entidad_financiera || 'Entidad').trim(),
      numero_cuota: numeroSeguro,
      total_cuotas: totalSeguro,
      monto_cuota: montoSeguro,
      moneda: datos.moneda || 'PEN',
      fecha_vencimiento: datos.fecha_vencimiento || hoyIso,
      estado_cuota: datos.estado_cuota || 'PENDIENTE',
      version: 1,
      updated_at: nowIso,
      sync_status: 'pending'
    };
    creadas.push(rec);
    if (datos.agendar_calendar) {
      paraCalendar.push(rec);
    }
  }

  await db.cuotas.bulkAdd(creadas);

  // Cola secuencial no bloqueante con espaciado breve para evitar ráfaga 429 en Google Calendar
  if (paraCalendar.length > 0) {
    void (async () => {
      for (let i = 0; i < paraCalendar.length; i++) {
        await sincronizarCuotaCalendar(paraCalendar[i], 'UPSERT').catch((err) => {
          if (import.meta.env.DEV) console.warn('[cuotasService] Error sync Calendar en lote:', err);
        });
        if (i < paraCalendar.length - 1) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }
    })();
  }

  syncManager.syncPendingRecords().catch((err) => {
    if (import.meta.env.DEV) console.warn('[cuotasService] Error en syncManager.syncPendingRecords tras crear lote:', err);
  });

  return creadas;
}

