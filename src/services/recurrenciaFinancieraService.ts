/**
 * ============================================================================
 * ARCHIVO: src/services/recurrenciaFinancieraService.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-FINANZAS-04 (Fase 4 — Servicio de Recurrencias y Materialización)
 * DESCRIPCIÓN: CRUD de reglas de pagos/ingresos fijos, materialización 100%
 *              idempotente hacia gastos/ingresos y edición por alcance.
 * ============================================================================
 */

import { db, registrarTombstone, obtenerConfiguracion } from '../db/db';
import type { ReglaRecurrenciaFinancieraRecord } from '../types';
import { syncManager } from './syncManager';
import { crearGastoDetallado, eliminarGasto } from './gastosService';
import { crearIngresoDetallado, eliminarIngreso } from './ingresosService';
import { generarCodigoCorrelativoSeguro } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuidGenerator';
import { formatFechaIsoLocal } from '../utils/timeFormatters';
import {
  TIPO_CAMBIO_CONFIG_KEY,
  DEFAULT_TIPO_CAMBIO,
  convertirAPen,
  type TipoCambioConfig
} from '../utils/finanzasHelpers';
import {
  avanzarFechaRecurrencia,
  calcularFechasPendientesMaterializar,
  generarClaveOcurrencia,
  generarUuidDeterministicoRecurrencia
} from '../utils/recurrenciaFinancieraHelpers';

export type AlcanceEdicionRecurrencia = 'SOLO_REGLA' | 'REGLA_Y_FUTURAS_PROGRAMADAS';

export interface ResultadoMaterializacion {
  creadosGastos: number;
  creadosIngresos: number;
  reglasProcesadas: number;
}

let materializacionEnVuelo: Promise<ResultadoMaterializacion> | null = null;

/**
 * Materializa ocurrencias futuras pendientes para todas las reglas activas de forma
 * 100% idempotente mediante la clave (recurrencia_id, fecha_ocurrencia_original).
 */
export async function materializarRecurrenciasPendientes(
  fechaHoyIso?: string,
  mesesHorizonte: number = 3
): Promise<ResultadoMaterializacion> {
  if (materializacionEnVuelo) {
    return materializacionEnVuelo;
  }

  const ejecutar = async (): Promise<ResultadoMaterializacion> => {
    const hoyIso = (fechaHoyIso || formatFechaIsoLocal(new Date())).split('T')[0];
    const resultado: ResultadoMaterializacion = {
      creadosGastos: 0,
      creadosIngresos: 0,
      reglasProcesadas: 0
    };

    if (!db.reglas_recurrencia_financiera) {
      return resultado;
    }

    const [reglas, gastosExistentes, ingresosExistentes, tcCfg] = await Promise.all([
      db.reglas_recurrencia_financiera.toArray(),
      db.gastos.toArray(),
      db.ingresos.toArray(),
      obtenerConfiguracion<TipoCambioConfig>(TIPO_CAMBIO_CONFIG_KEY, DEFAULT_TIPO_CAMBIO).catch(
        () => DEFAULT_TIPO_CAMBIO
      )
    ]);

    const tcUsd = Number.isFinite(Number(tcCfg?.usd)) && Number(tcCfg.usd) > 0
      ? Number(tcCfg.usd)
      : DEFAULT_TIPO_CAMBIO.usd;
    const tcEur = Number.isFinite(Number(tcCfg?.eur)) && Number(tcCfg.eur) > 0
      ? Number(tcCfg.eur)
      : DEFAULT_TIPO_CAMBIO.eur;

    const clavesGastos = new Set<string>();
    for (const g of gastosExistentes) {
      if (g.recurrencia_id) {
        const fechaRef = g.fecha_ocurrencia_original || g.fecha_gasto;
        if (fechaRef) {
          clavesGastos.add(generarClaveOcurrencia(g.recurrencia_id, fechaRef));
        }
      }
    }

    const clavesIngresos = new Set<string>();
    for (const i of ingresosExistentes) {
      if (i.recurrencia_id) {
        const fechaRef = i.fecha_ocurrencia_original || i.fecha_ingreso;
        if (fechaRef) {
          clavesIngresos.add(generarClaveOcurrencia(i.recurrencia_id, fechaRef));
        }
      }
    }

    const nowIso = new Date().toISOString();

    for (const regla of reglas) {
      if (!regla.activa) continue;
      resultado.reglasProcesadas += 1;

      const fechas = calcularFechasPendientesMaterializar(regla, hoyIso, mesesHorizonte);
      if (fechas.length === 0) continue;

      const tcAplicado = regla.moneda_original === 'USD'
        ? (regla.tipo_cambio > 0 ? regla.tipo_cambio : tcUsd)
        : regla.moneda_original === 'EUR'
          ? (regla.tipo_cambio > 0 ? regla.tipo_cambio : tcEur)
          : 1;
      const montoPen = convertirAPen(
        Number(regla.monto_original || 0),
        regla.moneda_original,
        regla.moneda_original === 'USD' ? tcAplicado : tcUsd,
        regla.moneda_original === 'EUR' ? tcAplicado : tcEur
      );

      const idsGastosExistentes = new Set(gastosExistentes.map((g) => String(g.id)));
      const idsIngresosExistentes = new Set(ingresosExistentes.map((i) => String(i.id)));
      const tombstonesIds = new Set<string>();
      if (db.tombstones && typeof db.tombstones.toArray === 'function') {
        const tbs = await db.tombstones.toArray().catch(() => []);
        for (const tb of tbs || []) {
          if (tb?.id) tombstonesIds.add(String(tb.id));
        }
      }

      for (const fechaOcurrencia of fechas) {
        const clave = generarClaveOcurrencia(regla.id, fechaOcurrencia);
        const idDeterministico = generarUuidDeterministicoRecurrencia(regla.id, fechaOcurrencia);
        if (tombstonesIds.has(idDeterministico)) continue;

        if (regla.tipo_flujo === 'GASTO') {
          if (clavesGastos.has(clave) || idsGastosExistentes.has(idDeterministico)) continue;
          clavesGastos.add(clave);
          idsGastosExistentes.add(idDeterministico);
          await crearGastoDetallado({
            idOverride: idDeterministico,
            tipo_origen: 'ACTIVIDAD_PERSONAL',
            cuenta_id: regla.cuenta_id ?? null,
            recurrencia_id: regla.id,
            fecha_ocurrencia_original: fechaOcurrencia,
            categoria_gasto: regla.categoria || 'Varios',
            descripcion_gasto: regla.descripcion,
            moneda_original: regla.moneda_original || 'PEN',
            monto_original: Number(regla.monto_original || 0),
            tipo_cambio: tcAplicado,
            monto_pen: montoPen,
            fecha_gasto: fechaOcurrencia,
            estado_pago: 'PROGRAMADO',
            metodo_pago: regla.metodo_pago || 'Transferencia Bancaria',
            agendar_calendar: false,
            agendado_calendar: 'No'
          });
          resultado.creadosGastos += 1;
        } else {
          if (clavesIngresos.has(clave) || idsIngresosExistentes.has(idDeterministico)) continue;
          clavesIngresos.add(clave);
          idsIngresosExistentes.add(idDeterministico);
          await crearIngresoDetallado({
            idOverride: idDeterministico,
            tipo_origen: 'LIBRE_CORRIENTE',
            cuenta_id: regla.cuenta_id ?? null,
            recurrencia_id: regla.id,
            fecha_ocurrencia_original: fechaOcurrencia,
            categoria_ingreso: regla.categoria || 'Sueldo_Nomina',
            descripcion_ingreso: regla.descripcion,
            moneda_original: regla.moneda_original || 'PEN',
            monto_original: Number(regla.monto_original || 0),
            tipo_cambio: tcAplicado,
            monto_pen: montoPen,
            fecha_ingreso: fechaOcurrencia,
            estado_cobro: 'PENDIENTE',
            cuenta_destino: regla.metodo_pago || 'BCP',
            agendar_calendar: false,
            agendado_calendar: 'No'
          });
          resultado.creadosIngresos += 1;
        }
      }

      const ultimaFecha = fechas[fechas.length - 1];
      const diaRef = regla.dia_del_mes ?? Number(regla.fecha_inicio.split('-')[2] || 1);
      const nuevaProxima = avanzarFechaRecurrencia(ultimaFecha, regla.frecuencia, diaRef);

      if (nuevaProxima !== regla.proxima_fecha_generacion) {
        await db.reglas_recurrencia_financiera.update(regla.id, {
          proxima_fecha_generacion: nuevaProxima,
          version: (regla.version || 1) + 1,
          updated_at: nowIso,
          sync_status: 'pending'
        });
      }
    }

    if (resultado.creadosGastos > 0 || resultado.creadosIngresos > 0) {
      void syncManager.syncPendingRecords().catch(() => {});
    }

    return resultado;
  };

  materializacionEnVuelo = ejecutar().finally(() => {
    materializacionEnVuelo = null;
  });

  return materializacionEnVuelo;
}

export async function crearReglaRecurrencia(
  datos: Partial<ReglaRecurrenciaFinancieraRecord>,
  opciones?: { omitirPrimeraFecha?: string; materializar?: boolean }
): Promise<ReglaRecurrenciaFinancieraRecord> {
  const nowIso = new Date().toISOString();
  const idFinal = datos.id || generateSafeUUID();
  const codigoLegado =
    datos.codigo_legado ||
    (await generarCodigoCorrelativoSeguro(db.reglas_recurrencia_financiera, 'REC', 3));

  const fechaInicio = (datos.fecha_inicio || formatFechaIsoLocal(new Date())).split('T')[0];
  const diaMesDerivado = Number(fechaInicio.split('-')[2] || 1);
  const diaDelMes = datos.dia_del_mes ?? (Number.isFinite(diaMesDerivado) ? diaMesDerivado : 1);
  const frecuencia = datos.frecuencia || 'MENSUAL';

  let proximaFecha = (datos.proxima_fecha_generacion || fechaInicio).split('T')[0];
  if (opciones?.omitirPrimeraFecha && proximaFecha === opciones.omitirPrimeraFecha.split('T')[0]) {
    proximaFecha = avanzarFechaRecurrencia(proximaFecha, frecuencia, diaDelMes);
  }

  const payload: ReglaRecurrenciaFinancieraRecord = {
    id: idFinal,
    user_id: datos.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegado,
    tipo_flujo: datos.tipo_flujo === 'INGRESO' ? 'INGRESO' : 'GASTO',
    descripcion: (datos.descripcion || 'Movimiento recurrente').trim(),
    categoria: datos.categoria || 'Varios',
    moneda_original: datos.moneda_original || 'PEN',
    monto_original: Math.max(0, Number(datos.monto_original || 0)),
    tipo_cambio: Number(datos.tipo_cambio) > 0 ? Number(datos.tipo_cambio) : 1,
    cuenta_id: datos.cuenta_id ?? null,
    metodo_pago: datos.metodo_pago || undefined,
    frecuencia,
    dia_del_mes: diaDelMes,
    fecha_inicio: fechaInicio,
    fecha_fin: datos.fecha_fin ? datos.fecha_fin.split('T')[0] : null,
    proxima_fecha_generacion: proximaFecha,
    horizonte_meses: Math.min(12, Math.max(1, Number(datos.horizonte_meses) || 3)),
    activa: datos.activa !== false,
    notas: datos.notas?.trim() || undefined,
    version: 1,
    sync_status: 'pending',
    created_at: nowIso,
    updated_at: nowIso
  };

  await db.reglas_recurrencia_financiera.add(payload);

  if (opciones?.materializar !== false && payload.activa) {
    await materializarRecurrenciasPendientes();
  }

  void syncManager.syncPendingRecords().catch((err) => {
    if (import.meta.env.DEV) console.warn('[recurrenciaFinancieraService] Error sync tras crear regla:', err);
  });

  return payload;
}

export async function actualizarReglaRecurrencia(
  id: string,
  cambios: Partial<ReglaRecurrenciaFinancieraRecord>,
  alcance: AlcanceEdicionRecurrencia = 'SOLO_REGLA'
): Promise<ReglaRecurrenciaFinancieraRecord | null> {
  const actual = await db.reglas_recurrencia_financiera.get(id);
  if (!actual) return null;

  const nowIso = new Date().toISOString();
  const updates: Partial<ReglaRecurrenciaFinancieraRecord> = {
    ...cambios,
    version: (actual.version || 1) + 1,
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.reglas_recurrencia_financiera.update(id, updates);
  const actualizada: ReglaRecurrenciaFinancieraRecord = { ...actual, ...updates };

  if (alcance === 'REGLA_Y_FUTURAS_PROGRAMADAS') {
    const monedaFinal = actualizada.moneda_original || 'PEN';
    const tcRegla = Number(actualizada.tipo_cambio);
    const tcUsd = monedaFinal === 'USD' && Number.isFinite(tcRegla) && tcRegla > 0 ? tcRegla : DEFAULT_TIPO_CAMBIO.usd;
    const tcEur = monedaFinal === 'EUR' && Number.isFinite(tcRegla) && tcRegla > 0 ? tcRegla : DEFAULT_TIPO_CAMBIO.eur;
    const montoPenNuevo = Number(
      convertirAPen(Number(actualizada.monto_original || 0), monedaFinal, tcUsd, tcEur).toFixed(2)
    );

    if (actualizada.tipo_flujo === 'GASTO') {
      const gastosVinculados = await db.gastos
        .filter((g) => {
          if (g.recurrencia_id !== id) return false;
          const est = (g.estado_pago || '').toUpperCase();
          return est === 'PENDIENTE' || est === 'PROGRAMADO';
        })
        .toArray();

      for (const g of gastosVinculados) {
        await db.gastos.update(g.id, {
          descripcion_gasto: actualizada.descripcion,
          categoria_gasto: actualizada.categoria,
          moneda_original: actualizada.moneda_original,
          monto_original: actualizada.monto_original,
          tipo_cambio: actualizada.tipo_cambio,
          monto_pen: montoPenNuevo,
          cuenta_id: actualizada.cuenta_id ?? null,
          ...(actualizada.metodo_pago ? { metodo_pago: actualizada.metodo_pago } : {}),
          version: (g.version || 1) + 1,
          updated_at: nowIso,
          sync_status: 'pending'
        });
      }
    } else {
      const ingresosVinculados = await db.ingresos
        .filter((i) => {
          if (i.recurrencia_id !== id) return false;
          const est = (i.estado_cobro || '').toUpperCase();
          return est === 'PENDIENTE' || est === 'PROGRAMADO';
        })
        .toArray();

      for (const i of ingresosVinculados) {
        await db.ingresos.update(i.id, {
          descripcion_ingreso: actualizada.descripcion,
          categoria_ingreso: actualizada.categoria,
          moneda_original: actualizada.moneda_original,
          monto_original: actualizada.monto_original,
          tipo_cambio: actualizada.tipo_cambio,
          monto_pen: montoPenNuevo,
          cuenta_id: actualizada.cuenta_id ?? null,
          ...(actualizada.metodo_pago ? { cuenta_destino: actualizada.metodo_pago } : {}),
          version: (i.version || 1) + 1,
          updated_at: nowIso,
          sync_status: 'pending'
        });
      }
    }
  }

  void syncManager.syncPendingRecords().catch(() => {});
  return actualizada;
}

export async function alternarEstadoReglaRecurrencia(
  id: string,
  activa: boolean
): Promise<ReglaRecurrenciaFinancieraRecord | null> {
  const actualizada = await actualizarReglaRecurrencia(id, { activa }, 'SOLO_REGLA');
  if (actualizada && activa) {
    await materializarRecurrenciasPendientes();
  }
  return actualizada;
}

export async function eliminarReglaRecurrencia(
  id: string,
  eliminarFuturosProgramados: boolean
): Promise<boolean> {
  const actual = await db.reglas_recurrencia_financiera.get(id);

  if (eliminarFuturosProgramados && actual) {
    if (actual.tipo_flujo === 'GASTO') {
      const futuros = await db.gastos
        .filter((g) => {
          if (g.recurrencia_id !== id) return false;
          const est = (g.estado_pago || '').toUpperCase();
          return est === 'PENDIENTE' || est === 'PROGRAMADO';
        })
        .toArray();
      for (const g of futuros) {
        await eliminarGasto(g.id);
      }
    } else {
      const futuros = await db.ingresos
        .filter((i) => {
          if (i.recurrencia_id !== id) return false;
          const est = (i.estado_cobro || '').toUpperCase();
          return est === 'PENDIENTE' || est === 'PROGRAMADO';
        })
        .toArray();
      for (const i of futuros) {
        await eliminarIngreso(i.id);
      }
    }
  }

  const nowIso = new Date().toISOString();
  const gastosSobrevivientes = await db.gastos.filter((g) => g.recurrencia_id === id).toArray();
  for (const g of gastosSobrevivientes) {
    await db.gastos.update(g.id, {
      recurrencia_id: null,
      version: (g.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    });
  }
  const ingresosSobrevivientes = await db.ingresos.filter((i) => i.recurrencia_id === id).toArray();
  for (const i of ingresosSobrevivientes) {
    await db.ingresos.update(i.id, {
      recurrencia_id: null,
      version: (i.version || 1) + 1,
      updated_at: nowIso,
      sync_status: 'pending'
    });
  }

  await registrarTombstone('reglas_recurrencia_financiera', id);
  await db.reglas_recurrencia_financiera.delete(id);
  void syncManager.syncPendingRecords().catch(() => {});
  return true;
}
