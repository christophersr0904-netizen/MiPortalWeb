import React, { createContext, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/db';
import type { NotaRecord } from '../types';
import { normalizeNota } from '../utils/entityNormalizer';

export const EMPTY_NOTAS_VINCULADAS_CTX: NotaRecord[] = [];
export const EMPTY_MAPA_NOTAS_VINCULADAS: Map<string, NotaRecord[]> = new Map();

export function construirMapaNotasVinculadas(notasRaw: readonly NotaRecord[]): Map<string, NotaRecord[]> {
  if (!notasRaw || notasRaw.length === 0) return EMPTY_MAPA_NOTAS_VINCULADAS;
  const mapa = new Map<string, NotaRecord[]>();

  for (const raw of notasRaw) {
    const nota = normalizeNota(raw);
    if (Array.isArray(nota.enlaces_entidades_json) && nota.enlaces_entidades_json.length > 0) {
      for (const vinculo of nota.enlaces_entidades_json) {
        if (vinculo.codigo) {
          const key = vinculo.codigo.trim();
          const actuales = mapa.get(key) || [];
          if (!actuales.some((n) => n.id === nota.id)) {
            actuales.push(nota);
            mapa.set(key, actuales);
          }
        }
      }
    }
  }

  return mapa;
}

export const NotasVinculadasContext = createContext<Map<string, NotaRecord[]> | null>(null);

/**
 * REQ-NOTAS-11 (Fase D): Provider único global de notas vinculadas.
 * Mantiene una sola suscripción reactiva `useLiveQuery(() => db.notas.toArray())`
 * para toda la aplicación, eliminando lecturas N+1 desde Kanban, WBS y Proyectos.
 */
export const NotasVinculadasProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const notasRaw =
    useLiveQuery(() => db.notas.toArray(), [], EMPTY_NOTAS_VINCULADAS_CTX) ??
    EMPTY_NOTAS_VINCULADAS_CTX;

  const mapaNotas = useMemo(() => construirMapaNotasVinculadas(notasRaw), [notasRaw]);

  return (
    <NotasVinculadasContext.Provider value={mapaNotas}>
      {children}
    </NotasVinculadasContext.Provider>
  );
};
