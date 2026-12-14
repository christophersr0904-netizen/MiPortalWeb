/**
 * ============================================================================
 * ARCHIVO: src/utils/ideasConversionHelpers.ts
 * SISTEMA: PMO Personal Modular & Life OS
 * REQUISITO: REQ-NOTAS-01 (Fase 1 — Conversión Segura de Ideas)
 * DESCRIPCIÓN: Helper reutilizable (0 `any`) para marcar una Idea como
 *              CONVERTIDA únicamente tras confirmar el guardado del destino.
 * ============================================================================
 */

import { db } from '../db/db';
import { syncManager } from '../services/syncManager';

export type DestinoConversionIdea = 'TAREA' | 'PROYECTO' | 'HABITO' | 'NOTA';

const ETIQUETA_DESTINO_IDEA: Record<DestinoConversionIdea, string> = {
  TAREA: 'Tarea',
  PROYECTO: 'Proyecto',
  HABITO: 'Hábito',
  NOTA: 'Nota'
};

/**
 * Marca una idea en Dexie como `CONVERTIDA` vinculando la entidad destino y su ID/código,
 * forzando `sync_status: 'pending'` y disparando `syncManager.syncPendingRecords()`.
 */
export async function marcarIdeaConvertida(
  ideaId: string,
  entidadConvertida: DestinoConversionIdea,
  idEntidadDestino: string
): Promise<void> {
  if (!ideaId) return;
  const nowIso = new Date().toISOString();
  await db.ideas.update(ideaId, {
    estado: 'CONVERTIDA',
    entidad_convertida: ETIQUETA_DESTINO_IDEA[entidadConvertida],
    id_entidad_destino: idEntidadDestino || undefined,
    updated_at: nowIso,
    sync_status: 'pending'
  });
  void syncManager.syncPendingRecords().catch(() => { });
}
