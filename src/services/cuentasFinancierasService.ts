/**
 * ============================================================================
 * ARCHIVO: src/services/cuentasFinancierasService.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-03 (Fase 3 — CRUD Cuentas, Tarjetas y Transferencias)
 * DESCRIPCIÓN: Servicio local-first con correlativos seguros (CTA-/TRF-),
 *              exclusividad de cuenta predeterminada, tombstones y syncManager.
 * ============================================================================
 */

import { db, registrarTombstone } from '../db/db';
import type { CuentaFinancieraRecord, TransferenciaFinancieraRecord } from '../types';
import { syncManager } from './syncManager';
import { generarCodigoCorrelativoSeguro } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuidGenerator';
import { formatFechaIsoLocal } from '../utils/timeFormatters';

async function desmarcarOtrasPredeterminadas(exceptoId: string, nowIso: string): Promise<void> {
  const existentes = await db.cuentas_financieras.toArray();
  const aActualizar = existentes.filter((c) => c.id !== exceptoId && c.es_predeterminada);
  for (const cuenta of aActualizar) {
    await db.cuentas_financieras.update(cuenta.id, {
      es_predeterminada: false,
      version: (cuenta.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    });
  }
}

export async function crearCuentaFinanciera(
  datos: Partial<CuentaFinancieraRecord>
): Promise<CuentaFinancieraRecord> {
  const nowIso = new Date().toISOString();
  const idFinal = datos.id || generateSafeUUID();
  const codigoLegado = datos.codigo_legado || (await generarCodigoCorrelativoSeguro(db.cuentas_financieras, 'CTA', 3));

  if (datos.es_predeterminada) {
    await desmarcarOtrasPredeterminadas(idFinal, nowIso);
  }

  const payload: CuentaFinancieraRecord = {
    id: idFinal,
    user_id: datos.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegado,
    nombre: (datos.nombre || 'Cuenta').trim(),
    tipo_cuenta: datos.tipo_cuenta || 'BANCO_AHORRO',
    entidad_financiera: datos.entidad_financiera?.trim() || undefined,
    moneda: datos.moneda || 'PEN',
    saldo_inicial: Number.isFinite(Number(datos.saldo_inicial)) ? Number(datos.saldo_inicial) : 0,
    linea_credito_total: datos.linea_credito_total ?? null,
    dia_corte: datos.dia_corte ?? null,
    dia_pago: datos.dia_pago ?? null,
    desgravamen_tipo: datos.desgravamen_tipo || 'NINGUNO',
    desgravamen_valor: datos.desgravamen_valor ?? null,
    desgravamen_exonerar_saldo_cero: datos.desgravamen_exonerar_saldo_cero !== false,
    membresia_anual: datos.membresia_anual ?? null,
    tea_referencial: datos.tea_referencial ?? null,
    es_predeterminada: Boolean(datos.es_predeterminada),
    activa: datos.activa !== false,
    notas: datos.notas?.trim() || undefined,
    version: 1,
    sync_status: 'pending',
    created_at: nowIso,
    updated_at: nowIso
  };

  await db.cuentas_financieras.add(payload);

  void syncManager.syncPendingRecords().catch((err) => {
    console.warn('[cuentasFinancierasService] Error sync tras crear cuenta:', err);
  });

  return payload;
}

export async function actualizarCuentaFinanciera(
  id: string,
  cambios: Partial<CuentaFinancieraRecord>
): Promise<CuentaFinancieraRecord | null> {
  const actual = await db.cuentas_financieras.get(id);
  if (!actual) return null;

  const nowIso = new Date().toISOString();
  if (cambios.es_predeterminada) {
    await desmarcarOtrasPredeterminadas(id, nowIso);
  }

  const updates: Partial<CuentaFinancieraRecord> = {
    ...cambios,
    version: (actual.version || 1) + 1,
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.cuentas_financieras.update(id, updates);

  void syncManager.syncPendingRecords().catch((err) => {
    console.warn('[cuentasFinancierasService] Error sync tras actualizar cuenta:', err);
  });

  return { ...actual, ...updates };
}

export async function eliminarCuentaFinanciera(id: string): Promise<boolean> {
  await registrarTombstone('cuentas_financieras', id);
  await db.cuentas_financieras.delete(id);

  void syncManager.syncPendingRecords().catch((err) => {
    console.warn('[cuentasFinancierasService] Error sync tras eliminar cuenta:', err);
  });

  return true;
}

export async function crearTransferenciaFinanciera(
  datos: Partial<TransferenciaFinancieraRecord>
): Promise<TransferenciaFinancieraRecord> {
  const nowIso = new Date().toISOString();
  const idFinal = datos.id || generateSafeUUID();
  const codigoLegado = datos.codigo_legado || (await generarCodigoCorrelativoSeguro(db.transferencias_financieras, 'TRF', 3));

  const payload: TransferenciaFinancieraRecord = {
    id: idFinal,
    user_id: datos.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegado,
    tipo_transferencia: datos.tipo_transferencia === 'PAGO_TARJETA' ? 'PAGO_TARJETA' : 'TRANSFERENCIA',
    cuenta_origen_id: datos.cuenta_origen_id || '',
    cuenta_destino_id: datos.cuenta_destino_id || '',
    monto_origen: Math.max(0, Number(datos.monto_origen || 0)),
    moneda_origen: datos.moneda_origen || 'PEN',
    monto_destino: Math.max(0, Number(datos.monto_destino ?? datos.monto_origen ?? 0)),
    moneda_destino: datos.moneda_destino || datos.moneda_origen || 'PEN',
    tipo_cambio: Number(datos.tipo_cambio) > 0 ? Number(datos.tipo_cambio) : 1,
    fecha: datos.fecha || formatFechaIsoLocal(new Date()),
    descripcion: datos.descripcion?.trim() || undefined,
    version: 1,
    sync_status: 'pending',
    created_at: nowIso,
    updated_at: nowIso
  };

  await db.transferencias_financieras.add(payload);

  void syncManager.syncPendingRecords().catch((err) => {
    console.warn('[cuentasFinancierasService] Error sync tras crear transferencia:', err);
  });

  return payload;
}

export async function eliminarTransferenciaFinanciera(id: string): Promise<boolean> {
  await registrarTombstone('transferencias_financieras', id);
  await db.transferencias_financieras.delete(id);

  void syncManager.syncPendingRecords().catch((err) => {
    console.warn('[cuentasFinancierasService] Error sync tras eliminar transferencia:', err);
  });

  return true;
}
