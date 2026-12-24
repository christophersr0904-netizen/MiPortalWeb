/**
 * ============================================================================
 * ARCHIVO: src/services/proyectosService.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SYNC-AUDIT-03-FIX (Borrado en Cascada y Tombstones Exhaustivos)
 * DESCRIPCIÓN: Servicio de negocio para Proyectos con eliminación en cascada
 *              atómica de hitos WBS, tareas operativas, subtareas y gastos vinculados,
 *              garantizando el registro estricto de lápidas (tombstones) para replicación.
 * ============================================================================
 */

import type { Table } from 'dexie';
import { db, registrarTombstone } from '../db/db';
import type {
  ProyectoRecord,
  HitoWbsRecord,
  TareaRecord,
  SubtareaPaso,
  GastoRecord,
  IngresoRecord,
  MetaPlanRecord,
  DecisionTradeOffRecord,
  RiesgoProyectoRecord,
  ProyectoRelacionRecord,
  TareaProyectoVinculoRecord
} from '../types';
import { syncManager } from './syncManager';
import { generarCodigoCorrelativoSeguro } from '../utils/entityNormalizer';
import { generateSafeUUID } from '../utils/uuidGenerator';

export interface ResultadoEliminacionCascadaProyecto {
  success: boolean;
  eliminados: {
    proyectoId: string;
    hitos: number;
    tareas: number;
    subtareas: number;
    gastos: number;
    decisionesTradeOff?: number;
    riesgos?: number;
    relaciones?: number;
    vinculosTareas?: number;
  };
}

function clampFiniteNonNegative(val: unknown, fallback: number, max: number): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : fallback;
}

function formatearErrorLog(err: unknown): unknown {
  return import.meta.env.DEV ? err : err instanceof Error ? err.message : 'Error interno';
}

/**
 * Crea un nuevo proyecto en Dexie y programa su sincronización.
 */
export async function crearProyecto(datos: Partial<ProyectoRecord>): Promise<ProyectoRecord> {
  const nowIso = new Date().toISOString();
  const codigoLegado = datos.codigo_legado || (await generarCodigoCorrelativoSeguro(db.proyectos, 'PRO', 3));
  const idFinal = datos.id || generateSafeUUID();

  const payload: ProyectoRecord = {
    id: idFinal,
    user_id: datos.user_id || '00000000-0000-0000-0000-000000000001',
    codigo_legado: codigoLegado,
    nombre_proyecto: (datos.nombre_proyecto || 'Nuevo Proyecto').trim(),
    tipo_iniciativa: datos.tipo_iniciativa || 'Personal',
    arquetipo_proyecto: datos.arquetipo_proyecto || '1_Infraestructura',
    estado_proyecto: datos.estado_proyecto || '01_Ideacion',
    health_status: datos.health_status || 'Verde',
    avance_real_pct: clampFiniteNonNegative(datos.avance_real_pct, 0, 100),
    moneda_base: datos.moneda_base || 'PEN',
    presupuesto_tope: clampFiniteNonNegative(datos.presupuesto_tope, 0, 1000000000),
    costo_ejecutado_real_pen: clampFiniteNonNegative(datos.costo_ejecutado_real_pen, 0, 1000000000),
    costo_ejecutado_real_usd: clampFiniteNonNegative(datos.costo_ejecutado_real_usd, 0, 1000000000),
    north_star_okr: datos.north_star_okr || '',
    criterios_aceptacion_dod: datos.criterios_aceptacion_dod || '',
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.proyectos.put(payload);

  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[proyectosService] Error en syncManager.syncPendingRecords tras crear proyecto:', formatearErrorLog(err));
  });

  return payload;
}

/**
 * Actualiza un proyecto existente en Dexie y dispara sincronización.
 */
export async function actualizarProyecto(id: string, cambios: Partial<ProyectoRecord>): Promise<ProyectoRecord | undefined> {
  const actual = await db.proyectos.get(id);
  if (!actual) return undefined;

  const nowIso = new Date().toISOString();
  const updates: Partial<ProyectoRecord> = {
    ...cambios,
    updated_at: nowIso,
    sync_status: 'pending'
  };

  await db.proyectos.update(id, updates);

  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[proyectosService] Error en syncManager.syncPendingRecords tras actualizar proyecto:', formatearErrorLog(err));
  });

  return { ...actual, ...updates };
}

/**
 * Elimina un proyecto en cascada exhaustiva atómica:
 * 1. Resuelve todos los hitos WBS del proyecto.
 * 2. Resuelve todas las tareas operativas asociadas.
 * 3. Resuelve todas las subtareas subordinadas a las tareas del proyecto.
 * 4. Resuelve todos los gastos vinculados al proyecto o sus tareas/hitos.
 * 5. Ejecuta una transacción Dexie eliminando y registrando tombstones individuales para cada entidad.
 * 6. Dispara la sincronización inmediata de lápidas hacia Supabase.
 */
export async function eliminarProyecto(
  proyectoId: string,
  codigoLegado?: string
): Promise<ResultadoEliminacionCascadaProyecto> {
  const proyActual = await db.proyectos.get(proyectoId);
  const codLegado = codigoLegado || proyActual?.codigo_legado;
  const proyRefs = Array.from(new Set([proyectoId, codLegado].filter(Boolean) as string[]));

  // 1. Obtener hitos subordinados
  let hitos: HitoWbsRecord[] = [];
  try {
    hitos = await db.hitos_wbs.where('proyecto_id').anyOf(proyRefs).toArray();
  } catch {
    hitos = [];
  }
  const hitoIds = hitos.map((h) => h.id);
  const hitoCodigos = hitos.map((h) => h.codigo_legado).filter(Boolean) as string[];
  const hitoRefs = Array.from(new Set([...hitoIds, ...hitoCodigos]));

  // 2. Obtener tareas subordinadas
  let tareas: TareaRecord[] = [];
  try {
    tareas = await db.tareas.where('proyecto_codigo').anyOf(proyRefs).toArray();
  } catch {
    tareas = [];
  }
  const tareaIds = tareas.map((t) => t.id);
  const tareaCodigos = tareas.map((t) => t.codigo_legado).filter(Boolean) as string[];
  const tareaRefs = Array.from(new Set([...tareaIds, ...tareaCodigos]));

  // 3. Obtener subtareas vinculadas a las tareas del proyecto
  let subtareas: SubtareaPaso[] = [];
  if (tareaRefs.length > 0) {
    try {
      subtareas = await db.subtareas_pasos.where('id_padre_vinculado').anyOf(tareaRefs).toArray();
    } catch {
      subtareas = [];
    }
  }

  // 4. Obtener gastos vinculados al proyecto o a sus tareas/hitos
  const mapaGastos = new Map<string, GastoRecord>();
  try {
    const gastosProy = await db.gastos.where('id_proyecto').anyOf(proyRefs).toArray();
    gastosProy.forEach((g) => mapaGastos.set(g.id, g));
  } catch (err) {
    console.warn('[proyectosService] Error al consultar gastos por id_proyecto en eliminación:', formatearErrorLog(err));
  }

  if (proyRefs.length > 0 || tareaRefs.length > 0 || hitoRefs.length > 0) {
    try {
      const gastosOrigen = await db.gastos
        .where('id_origen_vinculado')
        .anyOf([...proyRefs, ...tareaRefs, ...hitoRefs])
        .toArray();
      gastosOrigen.forEach((g) => mapaGastos.set(g.id, g));
    } catch (err) {
      console.warn('[proyectosService] Error al consultar gastos por id_origen_vinculado en eliminación:', formatearErrorLog(err));
    }
  }
  const gastosAEliminar = Array.from(mapaGastos.values());

  // 4.1 Obtener decisiones Trade-Off y riesgos del proyecto (REQ-PORTAFOLIO-06)
  let decisionesAEliminar: DecisionTradeOffRecord[] = [];
  try {
    if (db.decisiones_tradeoff && typeof db.decisiones_tradeoff.where === 'function') {
      decisionesAEliminar = await db.decisiones_tradeoff.where('proyecto_id').anyOf(proyRefs).toArray();
    }
  } catch {
    decisionesAEliminar = [];
  }

  let riesgosAEliminar: RiesgoProyectoRecord[] = [];
  try {
    if (db.riesgos_proyecto && typeof db.riesgos_proyecto.where === 'function') {
      riesgosAEliminar = await db.riesgos_proyecto.where('proyecto_id').anyOf(proyRefs).toArray();
    }
  } catch {
    riesgosAEliminar = [];
  }

  // 4.2 Obtener relaciones Proyecto <-> Proyecto y vínculos multi-proyecto de tareas (REQ-PORTAFOLIO-07)
  let relacionesAEliminar: ProyectoRelacionRecord[] = [];
  try {
    if (db.proyectos_relaciones && typeof db.proyectos_relaciones.toArray === 'function') {
      const todasRel = await db.proyectos_relaciones.toArray();
      relacionesAEliminar = todasRel.filter(
        (r) => proyRefs.includes(r.proyecto_origen_id) || proyRefs.includes(r.proyecto_destino_id)
      );
    }
  } catch {
    relacionesAEliminar = [];
  }

  let vinculosTareasAEliminar: TareaProyectoVinculoRecord[] = [];
  try {
    if (db.tareas_proyectos_vinculos && typeof db.tareas_proyectos_vinculos.toArray === 'function') {
      const todosVinculos = await db.tareas_proyectos_vinculos.toArray();
      vinculosTareasAEliminar = todosVinculos.filter(
        (v) => proyRefs.includes(v.proyecto_id) || proyRefs.includes(v.proyecto_codigo) || tareaRefs.includes(v.tarea_id)
      );
    }
  } catch {
    vinculosTareasAEliminar = [];
  }

  // 4.3 Obtener metas/planes e ingresos vinculados para desvincular sin borrar (REQ-PORTAFOLIO-14)
  let metasADesvincular: MetaPlanRecord[] = [];
  try {
    if (db.metas_planes && typeof db.metas_planes.toArray === 'function') {
      const todasMetas = await db.metas_planes.toArray();
      metasADesvincular = todasMetas.filter(
        (m) => Boolean(m.proyecto_id) && proyRefs.includes(String(m.proyecto_id))
      );
    }
  } catch {
    metasADesvincular = [];
  }

  let ingresosADesvincular: IngresoRecord[] = [];
  try {
    if (db.ingresos && typeof db.ingresos.toArray === 'function') {
      const todosIngresos = await db.ingresos.toArray();
      ingresosADesvincular = todosIngresos.filter(
        (i) =>
          (Boolean(i.id_proyecto) && proyRefs.includes(String(i.id_proyecto))) ||
          (Boolean(i.id_origen_vinculado) && proyRefs.includes(String(i.id_origen_vinculado)))
      );
    }
  } catch {
    ingresosADesvincular = [];
  }

  const nowIso = new Date().toISOString();

  // 5. Ejecutar eliminación atómica en Dexie con registro exhaustivo de lápidas
  const tablasTransaccion: Array<Table<unknown, string>> = [
    db.proyectos as unknown as Table<unknown, string>,
    db.hitos_wbs as unknown as Table<unknown, string>,
    db.tareas as unknown as Table<unknown, string>,
    db.subtareas_pasos as unknown as Table<unknown, string>,
    db.gastos as unknown as Table<unknown, string>,
    db.tombstones as unknown as Table<unknown, string>
  ];
  if (db.sync_deletions) tablasTransaccion.push(db.sync_deletions as unknown as Table<unknown, string>);
  if (db.decisiones_tradeoff) tablasTransaccion.push(db.decisiones_tradeoff as unknown as Table<unknown, string>);
  if (db.riesgos_proyecto) tablasTransaccion.push(db.riesgos_proyecto as unknown as Table<unknown, string>);
  if (db.proyectos_relaciones) tablasTransaccion.push(db.proyectos_relaciones as unknown as Table<unknown, string>);
  if (db.tareas_proyectos_vinculos) tablasTransaccion.push(db.tareas_proyectos_vinculos as unknown as Table<unknown, string>);
  if (db.metas_planes) tablasTransaccion.push(db.metas_planes as unknown as Table<unknown, string>);
  if (db.ingresos) tablasTransaccion.push(db.ingresos as unknown as Table<unknown, string>);

  await db.transaction('rw', tablasTransaccion, async () => {
    // 5.0. Desvincular metas_planes e ingresos sin borrarlos (ON DELETE SET NULL local)
    for (const meta of metasADesvincular) {
      await db.metas_planes.update(meta.id, {
        proyecto_id: undefined,
        updated_at: nowIso,
        version: (meta.version || 1) + 1,
        sync_status: 'pending'
      });
    }
    for (const ing of ingresosADesvincular) {
      await db.ingresos.update(ing.id, {
        id_proyecto: undefined,
        id_origen_vinculado: undefined,
        updated_at: nowIso,
        version: (ing.version || 1) + 1,
        sync_status: 'pending'
      });
    }

    // 5.1. Subtareas
    for (const sub of subtareas) {
      await registrarTombstone('subtareas_pasos', sub.id);
      await db.subtareas_pasos.delete(sub.id).catch(() => {});
    }

    // 5.2. Tareas
    for (const tar of tareas) {
      await registrarTombstone('tareas', tar.id);
      await db.tareas.delete(tar.id).catch(() => {});
    }

    // 5.3. Hitos WBS
    for (const hito of hitos) {
      await registrarTombstone('hitos_wbs', hito.id);
      await db.hitos_wbs.delete(hito.id).catch(() => {});
    }

    // 5.4. Gastos vinculados
    for (const gasto of gastosAEliminar) {
      await registrarTombstone('gastos', gasto.id);
      await db.gastos.delete(gasto.id).catch(() => {});
    }

    // 5.4b. Decisiones Trade-Off vinculadas
    for (const dec of decisionesAEliminar) {
      await registrarTombstone('decisiones_tradeoff', dec.id);
      await db.decisiones_tradeoff.delete(dec.id).catch(() => {});
    }

    // 5.4c. Riesgos vinculados
    for (const riesgo of riesgosAEliminar) {
      await registrarTombstone('riesgos_proyecto', riesgo.id);
      await db.riesgos_proyecto.delete(riesgo.id).catch(() => {});
    }

    // 5.4d. Relaciones entre proyectos vinculadas
    for (const rel of relacionesAEliminar) {
      await registrarTombstone('proyectos_relaciones', rel.id);
      await db.proyectos_relaciones.delete(rel.id).catch(() => {});
    }

    // 5.4e. Vínculos multi-proyecto de tareas
    for (const vinc of vinculosTareasAEliminar) {
      await registrarTombstone('tareas_proyectos_vinculos', vinc.id);
      await db.tareas_proyectos_vinculos.delete(vinc.id).catch(() => {});
    }

    // 5.5. Proyecto raíz
    await registrarTombstone('proyectos', proyectoId);
    await db.proyectos.delete(proyectoId);
  });

  console.info(
    `[proyectosService] Proyecto ${proyectoId} eliminado en cascada: ` +
    `${hitos.length} hitos, ${tareas.length} tareas, ${subtareas.length} subtareas, ${gastosAEliminar.length} gastos, ${decisionesAEliminar.length} decisiones Trade-Off, ${riesgosAEliminar.length} riesgos, ${relacionesAEliminar.length} relaciones, ${vinculosTareasAEliminar.length} vínculos multi-proyecto. Lápidas registradas.`
  );

  // 6. Propagar inmediatamente hacia Supabase
  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[proyectosService] Error en syncPendingRecords tras eliminación en cascada:', formatearErrorLog(err));
  });

  return {
    success: true,
    eliminados: {
      proyectoId,
      hitos: hitos.length,
      tareas: tareas.length,
      subtareas: subtareas.length,
      gastos: gastosAEliminar.length,
      decisionesTradeOff: decisionesAEliminar.length,
      riesgos: riesgosAEliminar.length,
      relaciones: relacionesAEliminar.length,
      vinculosTareas: vinculosTareasAEliminar.length
    }
  };
}

export interface ResultadoEliminacionHitoWBS {
  success: boolean;
  hitoId: string;
  tareasDesvinculadas: number;
}

/**
 * Elimina un paquete de trabajo (Hito WBS) de forma atómica y segura:
 * 1. Resuelve las tareas asignadas a este hito y las desvincula (limpiando hito_id / hito_codigo)
 *    para evitar registros huérfanos.
 * 2. Registra la lápida (tombstone) del hito en IndexedDB para propagar el DELETE a Supabase.
 * 3. Elimina el hito de db.hitos_wbs dentro de una transacción Dexie.
 * 4. Dispara la sincronización inmediata con Supabase.
 */
export async function eliminarHitoWBS(hitoId: string): Promise<ResultadoEliminacionHitoWBS> {
  const hitoActual = await db.hitos_wbs.get(hitoId);
  const codLegado = hitoActual?.codigo_legado;
  const hitoRefs = Array.from(new Set([hitoId, codLegado].filter(Boolean) as string[]));

  // 1. Obtener tareas vinculadas a este hito
  let tareasAsociadas: TareaRecord[] = [];
  try {
    const allTareas = await db.tareas.toArray();
    tareasAsociadas = allTareas.filter((t: TareaRecord) => {
      const hRef = t.hito_codigo || t.hito_id || t.ID_Hito || t.id_hito;
      return Boolean(hRef) && hitoRefs.includes(String(hRef));
    });
  } catch {
    tareasAsociadas = [];
  }

  // 1.1 Obtener hitos dependientes y gastos vinculados por origen al hito (REQ-PORTAFOLIO-14)
  let hitosDependientes: HitoWbsRecord[] = [];
  try {
    const allHitos = await db.hitos_wbs.toArray();
    hitosDependientes = allHitos.filter(
      (h) =>
        h.id !== hitoId &&
        Boolean(h.dependencia_hito_id) &&
        hitoRefs.includes(String(h.dependencia_hito_id))
    );
  } catch {
    hitosDependientes = [];
  }

  let gastosConOrigenHito: GastoRecord[] = [];
  try {
    if (db.gastos && typeof db.gastos.toArray === 'function') {
      const allGastos = await db.gastos.toArray();
      gastosConOrigenHito = allGastos.filter(
        (g) => Boolean(g.id_origen_vinculado) && hitoRefs.includes(String(g.id_origen_vinculado))
      );
    }
  } catch {
    gastosConOrigenHito = [];
  }

  // 2. Transacción atómica
  const tablasTransaccion: Array<Table<unknown, string>> = [
    db.hitos_wbs as unknown as Table<unknown, string>,
    db.tareas as unknown as Table<unknown, string>,
    db.tombstones as unknown as Table<unknown, string>
  ];
  if (db.sync_deletions) tablasTransaccion.push(db.sync_deletions as unknown as Table<unknown, string>);
  if (db.gastos) tablasTransaccion.push(db.gastos as unknown as Table<unknown, string>);

  const nowIso = new Date().toISOString();

  await db.transaction('rw', tablasTransaccion, async () => {
    // 2.1 Desvincular tareas asociadas para evitar referencias huérfanas
    for (const tarea of tareasAsociadas) {
      await db.tareas.update(tarea.id, {
        hito_codigo: undefined,
        hito_id: undefined,
        version: (tarea.version || 1) + 1,
        updated_at: nowIso,
        sync_status: 'pending'
      });
    }

    // 2.1b Limpiar dependencias huérfanas en otros hitos WBS
    for (const hDep of hitosDependientes) {
      await db.hitos_wbs.update(hDep.id, {
        dependencia_hito_id: undefined,
        version: (hDep.version || 1) + 1,
        updated_at: nowIso,
        sync_status: 'pending'
      });
    }

    // 2.1c Limpiar id_origen_vinculado en gastos que apuntaban a este hito
    for (const g of gastosConOrigenHito) {
      await db.gastos.update(g.id, {
        id_origen_vinculado: undefined,
        version: (g.version || 1) + 1,
        updated_at: nowIso,
        sync_status: 'pending'
      });
    }

    // 2.2 Registrar lápida (tombstone) del hito
    await registrarTombstone('hitos_wbs', hitoId);

    // 2.3 Eliminar hito de Dexie
    await db.hitos_wbs.delete(hitoId);
  });

  console.info(
    `[proyectosService] Hito WBS ${hitoId} eliminado: ` +
    `${tareasAsociadas.length} tareas desvinculadas. Lápida registrada.`
  );

  // 3. Propagar inmediatamente hacia Supabase
  syncManager.syncPendingRecords().catch((err) => {
    console.warn('[proyectosService] Error en syncPendingRecords tras eliminar hito WBS:', formatearErrorLog(err));
  });

  return {
    success: true,
    hitoId,
    tareasDesvinculadas: tareasAsociadas.length
  };
}
