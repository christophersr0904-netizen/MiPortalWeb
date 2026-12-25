/**
 * ============================================================================
 * ARCHIVO: src/services/suenoService.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-SUENO-01 (Servicio Local-First de Sueño, Siestas y Plan)
 * DESCRIPCIÓN: Operaciones CRUD offline-first sobre db.registros_sueno y
 *              db.configuracion_usuario (SUENO_CONFIG_KEY) con disparadores
 *              no bloqueantes de sincronización y puente local Electron.
 * ============================================================================
 */

import { db, guardarConfiguracion, registrarTombstone } from '../db/db';
import type {
  EtiquetaContextoSueno,
  PlanSuenoConfig,
  RegistroSuenoRecord,
  SiestaRecord,
  TipoSiesta
} from '../types';
import { DEFAULT_USER_ID } from './syncPayloadSanitizer';
import { syncManager } from './syncManager';
import {
  normalizarPlanSuenoConfig,
  SUENO_CONFIG_KEY
} from '../utils/suenoConfigHelpers';
import { calcularDuracionEntreHorasMin } from '../utils/suenoHelpers';
import { generateSafeUUID } from '../utils/uuid';

export interface GuardarRegistroSuenoInput {
  id?: string;
  fecha_clave: string; // YYYY-MM-DD
  hora_dormir: string; // HH:mm
  hora_despertar: string; // HH:mm
  despertares_min?: number;
  calidad_1_5?: number;
  energia_despertar_1_5?: number;
  etiquetas_contexto?: EtiquetaContextoSueno[];
  siestas_json?: SiestaRecord[];
  nota?: string;
}

export interface AgregarSiestaInput {
  id?: string;
  hora_inicio: string; // HH:mm
  hora_fin: string; // HH:mm
  duracion_min?: number;
  tipo?: TipoSiesta;
  nota?: string;
}

function dispararSyncYPuenteNoBloqueante(): void {
  void syncManager.syncPendingRecords().catch(() => {});
  void syncManager.guardarSnapshotEnPuenteLocal().catch(() => {});
}

async function obtenerRegistroPorFechaClave(
  fechaClave: string
): Promise<RegistroSuenoRecord | undefined> {
  const candidatos = await db.registros_sueno
    .where('fecha_clave')
    .equals(fechaClave)
    .toArray();
  if (candidatos.length === 0) return undefined;
  return candidatos.sort((a, b) => {
    const tsA = Date.parse(a.updated_at || '') || 0;
    const tsB = Date.parse(b.updated_at || '') || 0;
    return tsB - tsA;
  })[0];
}

/**
 * Crea o actualiza un registro nocturno de sueño para una fecha_clave (YYYY-MM-DD).
 */
export async function guardarRegistroSuenoLocal(
  input: GuardarRegistroSuenoInput
): Promise<RegistroSuenoRecord> {
  const nowIso = new Date().toISOString();
  const existente = input.id
    ? await db.registros_sueno.get(input.id)
    : await obtenerRegistroPorFechaClave(input.fecha_clave);

  const despertaresRaw = Number(input.despertares_min ?? existente?.despertares_min ?? 0);
  const despertaresMin = Number.isFinite(despertaresRaw)
    ? Math.min(720, Math.max(0, Math.round(despertaresRaw)))
    : 0;
  const acotarEscala15 = (val: number | undefined): number | undefined => {
    if (val === undefined || val === null) return undefined;
    const n = Number(val);
    if (!Number.isFinite(n)) return undefined;
    return Math.min(5, Math.max(1, Math.round(n)));
  };
  const duracionRealMin =
    input.hora_dormir && input.hora_despertar
      ? calcularDuracionEntreHorasMin(input.hora_dormir, input.hora_despertar, despertaresMin)
      : 0;

  const registro: RegistroSuenoRecord = {
    id: existente?.id || input.id || generateSafeUUID(),
    user_id: existente?.user_id || DEFAULT_USER_ID,
    fecha_clave: input.fecha_clave,
    hora_dormir: input.hora_dormir,
    hora_despertar: input.hora_despertar,
    duracion_real_min: duracionRealMin,
    despertares_min: despertaresMin,
    calidad_1_5: acotarEscala15(input.calidad_1_5 ?? existente?.calidad_1_5),
    energia_despertar_1_5: acotarEscala15(input.energia_despertar_1_5 ?? existente?.energia_despertar_1_5),
    etiquetas_contexto: input.etiquetas_contexto ?? existente?.etiquetas_contexto ?? [],
    siestas_json: input.siestas_json ?? existente?.siestas_json ?? [],
    nota: input.nota !== undefined ? input.nota.trim() : (existente?.nota ?? ''),
    sync_status: 'pending',
    created_at: existente?.created_at || nowIso,
    updated_at: nowIso
  };

  await db.registros_sueno.put(registro);
  dispararSyncYPuenteNoBloqueante();
  return registro;
}

/**
 * Agrega una siesta al registro de sueño de fechaClave (crea registro contenedor
 * si aún no existe sueño nocturno cargado para esa fecha).
 */
export async function agregarSiestaLocal(
  fechaClave: string,
  siestaInput: AgregarSiestaInput
): Promise<RegistroSuenoRecord> {
  const nowIso = new Date().toISOString();
  const existente = await obtenerRegistroPorFechaClave(fechaClave);

  const duracionCalculada =
    typeof siestaInput.duracion_min === 'number' &&
    Number.isFinite(siestaInput.duracion_min) &&
    siestaInput.duracion_min > 0
      ? Math.min(720, Math.round(siestaInput.duracion_min))
      : calcularDuracionEntreHorasMin(siestaInput.hora_inicio, siestaInput.hora_fin, 0);

  const nuevaSiesta: SiestaRecord = {
    id: siestaInput.id || generateSafeUUID(),
    hora_inicio: siestaInput.hora_inicio,
    hora_fin: siestaInput.hora_fin,
    duracion_min: duracionCalculada,
    tipo: siestaInput.tipo || 'MANUAL',
    nota: siestaInput.nota ? siestaInput.nota.trim() : undefined
  };

  const siestasActualizadas: SiestaRecord[] = [
    ...(Array.isArray(existente?.siestas_json) ? existente.siestas_json : []),
    nuevaSiesta
  ];

  const registro: RegistroSuenoRecord = existente
    ? {
        ...existente,
        siestas_json: siestasActualizadas,
        sync_status: 'pending',
        updated_at: nowIso
      }
    : {
        id: generateSafeUUID(),
        user_id: DEFAULT_USER_ID,
        fecha_clave: fechaClave,
        hora_dormir: '',
        hora_despertar: '',
        duracion_real_min: 0,
        despertares_min: 0,
        etiquetas_contexto: [],
        siestas_json: siestasActualizadas,
        nota: '',
        sync_status: 'pending',
        created_at: nowIso,
        updated_at: nowIso
      };

  await db.registros_sueno.put(registro);
  dispararSyncYPuenteNoBloqueante();
  return registro;
}

/**
 * Elimina una siesta específica dentro del registro de fechaClave.
 */
export async function eliminarSiestaLocal(
  fechaClave: string,
  siestaId: string
): Promise<RegistroSuenoRecord | null> {
  const existente = await obtenerRegistroPorFechaClave(fechaClave);
  if (!existente) return null;

  const siestasPrevias = Array.isArray(existente.siestas_json) ? existente.siestas_json : [];
  const siestasFiltradas = siestasPrevias.filter((s) => s.id !== siestaId);

  const actualizado: RegistroSuenoRecord = {
    ...existente,
    siestas_json: siestasFiltradas,
    sync_status: 'pending',
    updated_at: new Date().toISOString()
  };

  await db.registros_sueno.put(actualizado);
  dispararSyncYPuenteNoBloqueante();
  return actualizado;
}

/**
 * Elimina un registro de sueño local y registra tombstone para borrado en nube.
 */
export async function eliminarRegistroSuenoLocal(id: string): Promise<void> {
  await registrarTombstone('registros_sueno', id);
  await db.registros_sueno.delete(id);
  dispararSyncYPuenteNoBloqueante();
}

/**
 * Persiste el plan de sueño (horarios L-V / S-D y preferencias) en configuracion_usuario.
 */
export async function guardarPlanSuenoConfigLocal(
  config: Partial<PlanSuenoConfig>
): Promise<PlanSuenoConfig> {
  const normalizado = normalizarPlanSuenoConfig(config);
  await guardarConfiguracion<PlanSuenoConfig>(SUENO_CONFIG_KEY, normalizado);
  dispararSyncYPuenteNoBloqueante();
  return normalizado;
}
