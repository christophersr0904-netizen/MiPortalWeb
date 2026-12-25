import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../db/db';

export type TipoEntidadUndo =
  | 'PROYECTO'
  | 'HITO'
  | 'TAREA'
  | 'SUBTAREA'
  | 'GASTO'
  | 'INGRESO'
  | 'CUOTA'
  | 'ACTIVIDAD'
  | 'META'
  | 'NOTA'
  | 'CUADERNO'
  | 'IDEA';

export interface PendingDelete {
  key: string; // `${tabla}:${id}`
  tabla: string;
  id: string;
  etiqueta: string;
  tipo: TipoEntidadUndo;
  commit: () => Promise<void>;
  timeoutId: number;
  tiempoRestanteMs: number;
  creadoEn: number;
  pausado?: boolean;
  onDeshacer?: () => void;
  idsSecundarios?: string[];
}

export interface ProgramarEliminacionParams {
  tabla: string;
  id: string;
  etiqueta: string;
  tipo: TipoEntidadUndo;
  commit: () => Promise<void>;
  duracionMs?: number;
  onDeshacer?: () => void;
  idsSecundarios?: string[];
}

export interface UndoDeleteContextType {
  pendingList: PendingDelete[];
  hiddenIdsSet: Set<string>;
  programarEliminacion: (params: ProgramarEliminacionParams) => void;
  deshacer: (key: string) => void;
  pausar: (key: string) => void;
  reanudar: (key: string) => void;
  forzarCommit: (key: string) => Promise<void>;
  estaOculto: (id: string | undefined | null) => boolean;
  flushTodos: () => Promise<void>;
}

/**
 * Controlador de gestión del búfer temporal de eliminación diferida (4s).
 * Permite control seguro de timers, listeners reactivos y pruebas unitarias aisladas.
 */
export class UndoDeleteManager {
  private pendingMap = new Map<string, PendingDelete>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private notify() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        if (import.meta.env.DEV) console.error('[UndoDeleteManager] Error en listener:', err);
      }
    });
  }

  getPendingList(): PendingDelete[] {
    return Array.from(this.pendingMap.values());
  }

  getHiddenIdsSet(): Set<string> {
    const set = new Set<string>();
    const agregarVariantes = (rawId: string) => {
      if (!rawId) return;
      set.add(rawId);
      const trimmed = String(rawId).trim();
      if (trimmed) {
        set.add(trimmed);
        set.add(trimmed.toUpperCase());
      }
    };
    this.pendingMap.forEach((item) => {
      agregarVariantes(item.id);
      if (item.idsSecundarios) {
        item.idsSecundarios.forEach((secId) => {
          if (secId) agregarVariantes(secId);
        });
      }
    });
    return set;
  }

  estaOculto(id: string | undefined | null): boolean {
    if (!id) return false;
    const cleanId = String(id).trim().toUpperCase();
    for (const item of this.pendingMap.values()) {
      if (item.id === id || String(item.id).trim().toUpperCase() === cleanId) return true;
      if (item.idsSecundarios) {
        for (const sec of item.idsSecundarios) {
          if (sec === id || String(sec).trim().toUpperCase() === cleanId) return true;
        }
      }
    }
    return false;
  }

  programarEliminacion(params: ProgramarEliminacionParams): PendingDelete {
    const { tabla, id, etiqueta, tipo, commit, duracionMs = 4000, idsSecundarios } = params;
    const key = `${tabla}:${id}`;

    // Si ya existía un borrado pendiente para la misma clave, ejecutar inmediatamente su commit previo
    if (this.pendingMap.has(key)) {
      const previo = this.pendingMap.get(key)!;
      clearTimeout(previo.timeoutId);
      previo.commit().catch((err) => {
        if (import.meta.env.DEV) console.error(`[UndoDeleteManager] Error ejecutando commit previo para ${key}:`, err);
      });
      this.pendingMap.delete(key);
    }

    const commitConTombstone = async () => {
      try {
        if (tabla !== 'cuadernos' && typeof db !== 'undefined') {
          const nowIso = new Date().toISOString();
          const regPrincipal = {
            id,
            tabla,
            deleted_at: nowIso,
            sync_status: 'pending' as const
          };
          const esEntornoBrowser = typeof indexedDB !== 'undefined';
          if (db?.tombstones && typeof db.tombstones.put === 'function') {
            const p = Promise.resolve(db.tombstones.put(regPrincipal)).catch((err) => {
              if (import.meta.env.DEV) console.warn('[UndoDeleteManager] Error registrando lápida:', err);
            });
            if (esEntornoBrowser) await p;
          }
          if (db?.sync_deletions && typeof db.sync_deletions.put === 'function') {
            const pSync = Promise.resolve(db.sync_deletions.put(regPrincipal)).catch(() => {});
            if (esEntornoBrowser) await pSync;
          }

          if (idsSecundarios && idsSecundarios.length > 0) {
            for (const secId of idsSecundarios) {
              if (secId) {
                const regSec = {
                  id: secId,
                  tabla,
                  deleted_at: nowIso,
                  sync_status: 'pending' as const
                };
                if (db?.tombstones && typeof db.tombstones.put === 'function') {
                  const sp = Promise.resolve(db.tombstones.put(regSec)).catch(() => {});
                  if (esEntornoBrowser) await sp;
                }
                if (db?.sync_deletions && typeof db.sync_deletions.put === 'function') {
                  const spSync = Promise.resolve(db.sync_deletions.put(regSec)).catch(() => {});
                  if (esEntornoBrowser) await spSync;
                }
              }
            }
          }
        }
      } catch (err) {
        if (import.meta.env.DEV) console.warn('[UndoDeleteManager] Error registrando lápida:', err);
      }
      await commit();
    };

    const timeoutId = (setTimeout(async () => {
      this.pendingMap.delete(key);
      this.notify();

      try {
        await commitConTombstone();
      } catch (err) {
        if (import.meta.env.DEV) console.error(`[UndoDeleteManager] Error en commit diferido para ${key}:`, err);
      }
    }, duracionMs) as unknown) as number;

    const nuevoPending: PendingDelete = {
      key,
      tabla,
      id,
      etiqueta,
      tipo,
      commit: commitConTombstone,
      timeoutId,
      tiempoRestanteMs: duracionMs,
      creadoEn: Date.now(),
      pausado: false,
      onDeshacer: params.onDeshacer,
      idsSecundarios: idsSecundarios ? idsSecundarios.filter(Boolean) : []
    };

    this.pendingMap.set(key, nuevoPending);
    this.notify();
    return nuevoPending;
  }

  deshacer(key: string): boolean {
    const item = this.pendingMap.get(key);
    if (!item) return false;

    clearTimeout(item.timeoutId);
    this.pendingMap.delete(key);
    this.notify();
    item.onDeshacer?.();
    return true;
  }

  pausar(key: string): void {
    const item = this.pendingMap.get(key);
    if (!item || item.pausado) return;
    clearTimeout(item.timeoutId);
    const transcurrido = Date.now() - item.creadoEn;
    item.tiempoRestanteMs = Math.max(500, item.tiempoRestanteMs - transcurrido);
    item.pausado = true;
  }

  reanudar(key: string): void {
    const item = this.pendingMap.get(key);
    if (!item) return;
    clearTimeout(item.timeoutId);
    item.pausado = false;
    item.creadoEn = Date.now();
    item.timeoutId = (setTimeout(async () => {
      this.pendingMap.delete(key);
      this.notify();
      try {
        await item.commit();
      } catch (err) {
        if (import.meta.env.DEV) console.error(`[UndoDeleteManager] Error en commit diferido tras reanudar para ${key}:`, err);
      }
    }, item.tiempoRestanteMs) as unknown) as number;
  }

  async forzarCommit(key: string): Promise<void> {
    const item = this.pendingMap.get(key);
    if (!item) return;
    clearTimeout(item.timeoutId);
    this.pendingMap.delete(key);
    this.notify();
    try {
      await item.commit();
    } catch (err) {
      if (import.meta.env.DEV) console.error(`[UndoDeleteManager] Error en forzarCommit para ${key}:`, err);
    }
  }

  async flushTodos(): Promise<void> {
    const pendientes = Array.from(this.pendingMap.values());
    this.pendingMap.clear();
    for (const item of pendientes) {
      clearTimeout(item.timeoutId);
    }
    this.notify();

    for (const item of pendientes) {
      try {
        await item.commit();
      } catch (err) {
        if (import.meta.env.DEV) console.error(`[UndoDeleteManager] Error en flushTodos para ${item.key}:`, err);
      }
    }
  }

  destroy() {
    this.pendingMap.forEach((item) => clearTimeout(item.timeoutId));
    this.pendingMap.clear();
    this.listeners.clear();
  }
}

export const UndoDeleteContext = createContext<UndoDeleteContextType | null>(null);

export const UndoDeleteProvider: React.FC<{
  children: React.ReactNode;
  manager?: UndoDeleteManager;
}> = ({ children, manager: customManager }) => {
  const managerRef = useRef<UndoDeleteManager | null>(null);
  if (!managerRef.current) {
    managerRef.current = customManager || new UndoDeleteManager();
  }
  const manager = managerRef.current;

  // Reactividad sincronizada con el gestor
  const [tick, setTick] = useState(0);
  useEffect(() => {
    return manager.subscribe(() => {
      setTick((t) => t + 1);
    });
  }, [manager]);

  const pendingList = useMemo(() => manager.getPendingList(), [manager, tick]);
  const hiddenIdsSet = useMemo(() => manager.getHiddenIdsSet(), [manager, tick]);

  const programarEliminacion = useCallback(
    (params: ProgramarEliminacionParams) => {
      manager.programarEliminacion(params);
    },
    [manager]
  );

  const deshacer = useCallback(
    (key: string) => {
      manager.deshacer(key);
    },
    [manager]
  );

  const pausar = useCallback(
    (key: string) => {
      manager.pausar(key);
    },
    [manager]
  );

  const reanudar = useCallback(
    (key: string) => {
      manager.reanudar(key);
    },
    [manager]
  );

  const forzarCommit = useCallback(
    async (key: string) => {
      await manager.forzarCommit(key);
    },
    [manager]
  );

  const estaOculto = useCallback(
    (id: string | undefined | null) => {
      if (!id) return false;
      const trimmed = String(id).trim();
      return (
        hiddenIdsSet.has(id) ||
        hiddenIdsSet.has(trimmed) ||
        hiddenIdsSet.has(trimmed.toUpperCase())
      );
    },
    [hiddenIdsSet]
  );

  const flushTodos = useCallback(async () => {
    await manager.flushTodos();
  }, [manager]);

  // Flush automático en beforeunload para garantizar integridad de datos al cerrar o recargar la pestaña
  useEffect(() => {
    const handleBeforeUnload = () => {
      manager.flushTodos().catch((err) => {
        if (import.meta.env.DEV) console.error('[UndoDeleteProvider] Error en beforeunload flush:', err);
      });
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', handleBeforeUnload);
      return () => {
        window.removeEventListener('beforeunload', handleBeforeUnload);
        manager.destroy();
      };
    }
    return () => {
      manager.destroy();
    };
  }, [manager]);

  const contextValue = useMemo<UndoDeleteContextType>(
    () => ({
      pendingList,
      hiddenIdsSet,
      programarEliminacion,
      deshacer,
      pausar,
      reanudar,
      forzarCommit,
      estaOculto,
      flushTodos
    }),
    [
      pendingList,
      hiddenIdsSet,
      programarEliminacion,
      deshacer,
      pausar,
      reanudar,
      forzarCommit,
      estaOculto,
      flushTodos
    ]
  );

  return (
    <UndoDeleteContext.Provider value={contextValue}>
      {children}
    </UndoDeleteContext.Provider>
  );
};
